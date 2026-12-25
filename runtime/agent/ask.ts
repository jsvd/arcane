// Answers questions about a game that runs on `step`: `understand`, `explain` and `impact`. The answers come
// from its manifest, its recording and the frames that ended. Nothing here steps the live world or commits.
import { onFrameEnd } from "../host/frame.ts";
import { _finishFrame } from "../rendering/loop.ts";
import { _hashWorld, _worldDifference } from "../sim/compare.ts";
import { describeGame } from "../sim/manifest.ts";
import type { GameManifest, ManifestOptions } from "../sim/manifest.ts";
import { _startWorld } from "../sim/recording.ts";
import type { Recording, StartOf } from "../sim/recording.ts";
import { _asRule, _outsideRules } from "../sim/rule-scope.ts";
import { seek } from "../sim/seek.ts";
import { createTracer, explainChange, _parsePath } from "../sim/trace.ts";
import type { Explanation } from "../sim/trace.ts";
import { _writtenAs } from "../sim/source.ts";
import { _errorMessage } from "../sim/values.ts";
import { step } from "../sim/step.ts";
import type { AnyGame, StateOf, World } from "../sim/types.ts";
import { sampleGame } from "../testing/sample.ts";
import { _hasField, _hintAtList, _impact, _isField, _targetsOf, _toField, _understand, _writers } from "./queries.ts";
import type { QueryOptions } from "./queries.ts";
import { _explanationText, _impactText, _overviewText, _writersText } from "./query-text.ts";
import type { AnySimGame, SimAgentConfig } from "./types.ts";

/** Entries per list, unless the question says otherwise. */
const LIMIT = 20;
/** Worlds that the frame log keeps. They share what did not change. */
const MAX_SHOWN = 600;

/** The parameters of a question, already checked for their types. */
export type Question = Readonly<{
  field?: string; target?: string; tick?: number; run?: string; writers?: boolean;
  paths?: readonly string[]; limit?: number; text?: boolean;
}>;
export type Reply = Readonly<{ status: number; body: unknown }>;

/** The frames that ended with a world, one after the other. */
export type ShownFrames = Readonly<{
  first: number;
  last: number;
  /** They were all played by an agent and hidden, so there is no picture of them. */
  hidden?: true;
}>;

/** An explanation as tools get it. */
export type ExplainedChange = Omit<Explanation, "writes"> & Readonly<{
  format: "arcane.explanation";
  version: 1;
  /** The recording that it was played from, or null for the live game. */
  run: string | null;
  writes: readonly (Explanation["writes"][number] & Readonly<{ more?: Readonly<{ reads: number }> }>)[];
  /** The frames that ended with this tick, as `observe` counts them. Null: see `unknown`. */
  frames: ShownFrames | null;
  more?: Readonly<{ writes: number }>;
}>;

/** A question that has no answer. */
class Refusal extends Error {
  readonly status: number;
  readonly code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

const firstOf = ({ start }: Recording): number => "world" in start ? start.world.tick : 0;

/** Remembers with which world each frame ended. The worlds are kept because a tick alone can come twice, after an undo. */
function logFrames(world: () => World<unknown>) {
  const shown: { world: World<unknown>; first: number; last: number; hidden: boolean }[] = [];
  let dropped = false;

  onFrameEnd((frame, hidden) => {
    const now = world();
    const latest = shown.at(-1);
    if (latest?.world === now) {
      latest.last = frame;
      latest.hidden &&= hidden;
      return;
    }
    shown.push({ world: now, first: frame, last: frame, hidden });
    if (shown.length > MAX_SHOWN) {
      shown.shift();
      dropped = true;
    }
  });

  /** The first frames that ended with a world, or why there are none. */
  return (wanted: World<unknown>): ShownFrames | string => {
    const { tick } = wanted;
    const found = shown.find((entry) => entry.world.tick === tick && !_worldDifference(wanted, entry.world));
    if (found) return { first: found.first, last: found.last, ...(found.hidden ? { hidden: true } : {}) };
    if (dropped) return `None of the last ${MAX_SHOWN} worlds that frames ended with is the one of tick ${tick}. Older ones are not kept`;
    if (shown.length === 0 || shown.every((entry) => entry.world.tick < tick)) return `No frame has ended with tick ${tick} yet`;
    return `No frame since the agent was registered ended with this world of tick ${tick}. One frame can take several ticks`;
  };
}

/** Two more seeds, for games whose start is random. */
const startsOf = (start: StartOf<AnyGame>): StartOf<AnyGame>[] =>
  "world" in start ? [start] : [start, ...[1, 2].map((more) => ({ ...start, seed: start.seed + more }))];

/** A view that calls code for drawing. Between two frames nothing else is waiting to be shown. */
const thrownAway = <S>(draw: (state: S) => void) => _writtenAs((state: S): void => _outsideRules(() => {
  try {
    draw(state);
  } finally {
    _finishFrame(true);
  }
}), draw);

// Make the part of an agent that answers questions about its game.
export function _createAsker<G extends AnySimGame>({ game, world, recording, evidence, draw }: SimAgentConfig<G>): (method: string, question: Question) => Reply {
  const framesOf = logFrames(world);
  type Runs = NonNullable<ManifestOptions<G>["runs"]>;
  let known: { runs: Runs; manifest: GameManifest } | null = null;

  /** What the rules were seen to do. The rules do not change while this module is loaded, so once is enough. */
  function learn(): NonNullable<typeof known> {
    // As a rule, so that a view or a run that draws, plays a sound or reads the clock is refused
    return known ??= _asRule(() => {
      const { runs: given = {}, views } = evidence?.() ?? {};
      const sample = Object.keys(given).length === 0 ? sampleGame(game, startsOf(recording?.().start ?? { world: world() })) : null;
      const runs = (sample?.runs ?? given) as Runs;
      const { unknown, ...manifest } = describeGame<G>(game, { runs, views: { ...views, ...(draw && { screen: thrownAway(draw) }) } });
      const about = `game:${game.id}`;
      return { runs, manifest: { ...manifest, unknown: [
        ...(sample ? [
          { about, reason: `The rules were only seen in ${sample.steps} steps of random games. They may read, write and emit more. One that did not run is unknown, and not unused` },
          ...unknown.filter((entry) => entry.about !== about),
        ] : unknown),
        ...(sample?.gaps ?? []).map((reason) => ({ about, reason })),
        ...(draw || views ? [] : [{ about, reason: "What the screen shows is unknown. Give registerAgent a draw(state)" }]),
      ] } };
    });
  }

  /** Check and convert the paths of a question. Mistakes in them are the asker's. */
  function toField(path: string, state: unknown = world().state): string {
    try {
      return _toField(path, state);
    } catch (error) {
      throw new Refusal(400, "bad-request", _errorMessage(error));
    }
  }

  function source(run: string | undefined): Recording<G> {
    if (run === undefined && recording) return recording();
    const names = Object.keys(learn().runs);
    const runs = names.length > 0 ? `Name one of its runs with "run": ${names.join(", ")}` : "It has no recorded runs either";
    if (run === undefined) {
      throw new Refusal(501, "unsupported", `This game gives no recording of the live game, so its past is unknown. ` +
        `Give registerAgent a "recording". ${runs}`);
    }
    if (!names.includes(run)) throw new Refusal(400, "bad-request", `Unknown run ${JSON.stringify(run)}. ${runs}`);
    return learn().runs[run].recording as Recording<G>;
  }

  /** The latest tick that changed a field, or an explanation that says why there is none. */
  function latestChange(from: Recording<G>, field: string): number | Explanation {
    const tracer = createTracer(game, { fields: [field], keep: "all" });
    let at = _startWorld(game, from.start);
    for (const actions of from.ticks) at = tracer.step(at, actions).world;
    const found = tracer.explain(field);
    return found.writes.length > 0 && found.tick !== null ? found.tick : found;
  }

  /** The worlds before and after a tick. Only the first is looked for, because every search may play the recording again. */
  function around(from: Recording<G>, tick: number): World<StateOf<G>>[] {
    const before = seek(game, from, tick - 1);
    return [before, step(game, before, from.ticks[tick - firstOf(from) - 1]).world];
  }

  const endOf = (from: Recording<G>, run: string | undefined): StateOf<G> =>
    run === undefined ? world().state : seek(game, from, firstOf(from) + from.ticks.length).state;

  /** An empty answer would read as "nobody writes it" or "it never changed". */
  function mustExist(field: string, state: unknown): void {
    const { manifest } = learn();
    if (_isField(manifest, field, state)) return;
    throw new Refusal(422, "not-found", `The game has no field ${JSON.stringify(field)}, now or in its runs. Use understand to list them${_hintAtList(manifest, field)}`);
  }

  /** Look an ID up where the question is about: in the tick, or else at the end. An entry may be gone after its last tick. */
  function findField(asked: string, from: Recording<G>, tick: number | undefined, run: string | undefined): string {
    const first = firstOf(from);
    const last = first + from.ticks.length;
    const states = tick !== undefined && tick > first && tick <= last ? around(from, tick).reverse().map(({ state }) => state)
      : [endOf(from, run)];
    const fields = states.map((state) => toField(asked, state));
    return fields.find((field, i) => _hasField(states[i], _parsePath(field))) ?? fields[0];
  }

  function explain({ field: asked, tick, run }: Question, { paths, limit }: QueryOptions): ExplainedChange {
    const from = source(run);
    const field = findField(asked!, from, tick, run);
    if (_parsePath(field).includes(null)) {
      throw new Refusal(400, "bad-request", `${asked} is many fields. Name one entry, by its index or ID, or ask for the writers`);
    }
    const at = tick ?? latestChange(from, field);
    if (typeof at !== "number") mustExist(field, endOf(from, run));
    const { writes, ...about } = typeof at === "number" ? explainChange(game, from, field, at) : at;
    const unknown = [...about.unknown];
    let frames: ShownFrames | null = null;
    // Without a value from before and after, the tick is not in the recording.
    if (about.tick !== null && (about.attribution !== "unknown" || writes.length > 0)) {
      const [before, after] = around(from, about.tick);
      if ([before, after].some(({ state }) => _toField(asked!, state) !== field)) {
        unknown.push(`${asked} did not have the same place in its list before and after this tick. This is about ${field}, whatever was there`);
      }
      const found = run === undefined ? framesOf(after) : `Run "${run}" is a recording, and frames are only known for the live game`;
      if (typeof found === "string") unknown.push(found);
      else frames = found;
    }
    if (run === undefined && from.ticks.length === 0) {
      unknown.push(`The live game has not been played yet. Recorded runs: ${Object.keys(learn().runs).join(", ") || "none"}`);
    }
    const hash = from.hashes?.at(-1);
    if (run === undefined && hash !== undefined && hash !== _hashWorld(world())) {
      unknown.push("The live world is not the end of its recording, so something changed it that was not recorded");
    }
    const wanted = paths?.map((path) => path.replace(/\[\d+\]/g, "[*]"));
    return {
      format: "arcane.explanation", version: 1, run: run ?? null, ...about,
      writes: writes.slice(0, limit).map(({ reads, ...write }) => {
        if (!reads) return write;
        const chosen = wanted ? reads.filter(({ path }) => wanted.some((owner) =>
          path === owner || path.startsWith(`${owner}.`) || path.startsWith(`${owner}[`))) : reads;
        return { ...write, reads: chosen.slice(0, limit), ...(chosen.length > limit ? { more: { reads: chosen.length - limit } } : {}) };
      }),
      frames,
      unknown,
      ...(writes.length > limit ? { more: { writes: writes.length - limit } } : {}),
    };
  }

  function impact(target: string, options: QueryOptions) {
    const { manifest } = learn();
    let found: ReturnType<typeof _targetsOf>;
    try {
      found = _targetsOf(manifest, target, world().state);
    } catch (error) {
      throw new Refusal(400, "bad-request", _errorMessage(error));
    }
    if (found.length === 0) {
      throw new Refusal(422, "not-found", `The game has no field, rule or event ${JSON.stringify(target)}. Use understand to list them${_hintAtList(manifest, toField(target))}`);
    }
    if (found.length > 1) {
      const names = found.map((one) => "field" in one ? one.field : one.ref);
      throw new Refusal(422, "ambiguous", `${JSON.stringify(target)} can be ${names.join(" or ")}. Use one of these`);
    }
    return _impact(manifest, found[0], options);
  }

  function answer(method: string, question: Question): [body: unknown, text: string] {
    const { paths, limit = LIMIT } = question;
    const options = { limit, ...(paths ? { paths: paths.map(toField) } : {}) };
    if (method === "understand") {
      const found = _understand(learn().manifest, options);
      return [found, _overviewText(found)];
    }
    if (method === "impact") {
      const found = impact(question.target!, options);
      return [found, _impactText(found)];
    }
    if (question.writers) {
      const { manifest } = learn();
      const field = toField(question.field!);
      mustExist(field, world().state);
      const found = _writers(manifest, field, options);
      return [found, _writersText(found)];
    }
    const found = explain(question, options);
    return [found, _explanationText(found)];
  }

  return (method, question) => {
    try {
      const [body, text] = answer(method, question);
      return { status: 200, body: question.text ? { text } : body };
    } catch (error) {
      if (error instanceof Refusal) return { status: error.status, body: { code: error.code, error: error.message } };
      // Mostly a recording that these rules play differently. A guess would be worse than no answer.
      return { status: 500, body: { code: "error", error: _errorMessage(error) } };
    }
  };
}
