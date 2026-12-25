/**
 * What happens on the shared page. A person's clicks and an agent's tools are the same calls: `session.call(name, args, who)`.
 * It runs in the page and, for an agent without a page, in Node. It draws nothing.
 *
 * Every run of the game is a line. Going back and playing on starts a new line, and nothing is lost.
 */
import { _hashWorld } from "../../runtime/sim/compare.ts";
import { createRecorder, decodeRecording, encodeRecording, explainChange, step } from "../../runtime/sim/index.ts";
import type { Recorder, Recording, StepResult, World } from "../../runtime/sim/index.ts";
import type { AnyGame } from "../../runtime/sim/types.ts";
import { compareBranches } from "../../runtime/testing/index.ts";
import type { StudioGame, Thing } from "./game.ts";
import { findMoment, momentOf } from "./notes.ts";
import type { Answer, LastChange, Note, Who } from "./notes.ts";
import { problemWith, TOOLS } from "./tools.ts";
import type { ToolName } from "./tools.ts";

/** One version of the rules. `rules` says where each rule is written. */
export type Version = Readonly<{ id: string; rules: Readonly<Record<string, string | null>> }>;
export type Offer = Readonly<{ words: string; diff?: string; branch?: string }>;

/** The files behind a session: those of a project on this computer, or prepared ones. */
export type Project = Readonly<{
  now: Version;
  load(version: string): Promise<StudioGame>;
  notes: readonly Note[];
  /** Returns the name of the file, or null when notes stay in the page. */
  save(note: Note): Promise<string | null>;
  offer(note: Note, offer: Offer): Promise<Readonly<{ version: Version; diff: string; files: readonly string[]; prepared?: true }>>;
  /** Put a change into the code. `where`: what the person finds it with, or why there is nothing to find. */
  keep(answer: Answer): Promise<Readonly<{ version: Version; where: string }>>;
}>;

type Choice = "old" | "new";
type Line = Readonly<{
  id: number;
  version: string;
  parent: Readonly<{ line: number; tick: number }> | null;
  /** A step at a time. The recorder has the actions and the hashes. */
  recorder: Recorder<AnyGame>;
  /** From the first tick on. They share what did not change. */
  worlds: World<any>[];
}>;
type Trial = { note: number; blind: boolean; tick: number; lines: Record<Choice, number>; showing: Choice };

/** How two versions went from the same moment, with the same moves. */
export type Difference = Readonly<{
  /** The first turn that a person can tell apart, and what only happened in one of them. Null: there is none so far. */
  first: Readonly<{ tick: number; old: readonly string[]; new: readonly string[] }> | null;
  moves: number;
  /** How the game stands after these moves. */
  end: Readonly<Record<Choice, string>>;
  /** Moves that the rules of a version did not allow, so they were left out there. */
  refused: Readonly<Record<Choice, number>>;
}>;

export type LogEntry = Readonly<{ who: Who; tool: ToolName; words: string }>;
export type Call = Readonly<{ who: Who; name: ToolName; args: Args; reply: Reply }>;
type Args = Readonly<Record<string, any>>;
export type Reply = Readonly<{ ok: boolean; code?: string; error?: string; [key: string]: unknown }>;

class Refusal extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.code = code;
  }
}

export type Session = Awaited<ReturnType<typeof createSession>>;

/** The parts of a session that outlive a reload of the page. */
type Saved = Readonly<{
  now: string; mode: "playing" | "stopped"; shown: Readonly<{ line: number; tick: number }>; trial: Trial | null;
  lines: readonly Readonly<{ id: number; version: string; parent: Line["parent"]; recording: string }>[];
}>;

/** Keys of a trial as people see them: which one is A follows from the note, so a test and a reload see the same. */
const isSwapped = ({ moment: { hash }, id }: Note): boolean => (parseInt(hash.at(-1)!, 16) + id) % 2 === 1;

export async function createSession(project: Project, { saved }: { saved?: string } = {}) {
  const games = new Map<string, StudioGame>();
  const versions = new Map<string, Version>([[project.now.id, project.now]]);
  const notes = new Map<number, Note>(project.notes.map((note) => [note.id, note]));
  const lines = new Map<number, Line>();
  const log: LogEntry[] = [];
  const listeners = new Set<(call: Call) => void>();
  let now = project.now.id;
  let mode: "playing" | "stopped" = "playing";
  let shown = { line: 1, tick: 0 };
  let pointed: string | null = null;
  let openNote: number | null = null;
  let trial: Trial | null = null;
  /** The person is dragging or writing, so nobody else moves the page. */
  let isHeld = false;
  let takePicture: () => Promise<string | null> = async () => null;

  async function load(version: string): Promise<StudioGame> {
    if (!games.has(version)) games.set(version, await project.load(version));
    return games.get(version)!;
  }
  await load(now);

  const lineOf = (id: number): Line => lines.get(id)!;
  const gameOf = (line: Line): StudioGame => games.get(line.version)!;
  const firstOf = ({ worlds }: Line): number => worlds[0].tick;
  const lastOf = ({ worlds }: Line): number => worlds.at(-1)!.tick;
  const worldAt = (line: Line, tick: number): World<any> => line.worlds[tick - firstOf(line)];
  const current = () => {
    const line = lineOf(shown.line);
    const studio = gameOf(line);
    const world = worldAt(line, shown.tick);
    return { line, studio, world, state: world.state };
  };

  function addLine(version: string, parent: Line["parent"], recorder: Recorder<AnyGame>, id = Math.max(0, ...lines.keys()) + 1): Line {
    const { start, ticks } = recorder.recording();
    // The recorder is at its end, so the worlds before are played again
    const replayed = createRecorder<AnyGame>(games.get(version)!.game, start, { keep: "all" });
    const line: Line = { id, version, parent, recorder: replayed, worlds: [replayed.world] };
    for (const actions of ticks) advance(line, step(games.get(version)!.game, replayed.world, actions));
    lines.set(id, line);
    return line;
  }
  function advance(line: Line, result: StepResult<AnyGame>): void {
    if (result.world === line.recorder.world) return;
    line.recorder.record(result);
    line.worlds.push(result.world);
  }

  /** The recording of a line up to a tick. */
  function recordingTo(line: Line, tick: number): Recording<AnyGame> {
    const recording = line.recorder.recording();
    const count = tick - firstOf(line);
    return { ...recording, ticks: recording.ticks.slice(0, count), hashes: recording.hashes!.slice(0, count + 1) };
  }

  /** What happened in a turn, in words: its events, and with `all` what changed about each thing. */
  function wordsOf(studio: StudioGame, before: World<any>, after: World<any>, actions: readonly any[], all: boolean): string[] {
    const { events } = step(studio.game, before, actions);
    const changes = !all ? [] : studio.things(after.state).flatMap((id) => changesOf(studio, id, before.state, after.state)
      .map((words) => `${studio.thing(after.state, id)!.name} ${words}`));
    return [...events.map((event: any) => studio.say.event(event)), ...changes];
  }

  const valueAt = (state: unknown, field: string): unknown =>
    field.split(".").slice(1).reduce((at: any, key) => at?.[key], state);
  const changedFields = (thing: Thing, before: unknown, after: unknown): string[] =>
    thing.fields.filter((field) => JSON.stringify(valueAt(before, field)) !== JSON.stringify(valueAt(after, field)));
  const changesOf = (studio: StudioGame, id: string, before: unknown, after: unknown): string[] => {
    const thing = studio.thing(after, id);
    return thing ? changedFields(thing, before, after).map((field) => studio.say.change(field, valueAt(before, field), valueAt(after, field))) : [];
  };

  /** The last turn that changed a thing, over the forks that led here. */
  function lastChange(line: Line, tick: number, id: string): LastChange | null {
    const studio = gameOf(line);
    for (let at = tick; at > firstOf(line); at--) {
      const [before, after] = [worldAt(line, at - 1).state, worldAt(line, at).state];
      const thing = studio.thing(after, id);
      const fields = thing ? changedFields(thing, before, after) : [];
      if (fields.length === 0) continue;
      const by = new Map<string, LastChange["by"][number]>();
      for (const field of fields) {
        for (const { causes } of explainChange(studio.game, line.recorder.recording(), field, at).writes) {
          const [cause] = causes;
          if (!cause || by.has(cause.by)) continue;
          const words = cause.action ? studio.say.action(cause.action) : `Rule "${cause.by.split(":")[1]}"`;
          by.set(cause.by, { rule: cause.by, at: versions.get(line.version)?.rules[cause.by] ?? null, words });
        }
      }
      return { tick: at, words: changesOf(studio, id, before, after), by: [...by.values()] };
    }
    return line.parent && lines.has(line.parent.line) ? lastChange(lineOf(line.parent.line), line.parent.tick, id) : null;
  }

  function describe(id: string) {
    const { line, studio, state } = current();
    const thing = studio.thing(state, id);
    return thing && { thing: id, name: thing.name, state: thing.words, last: lastChange(line, shown.tick, id) };
  }

  /** The actions that led from a tick of the first line of a version to its end, over later forks. */
  function movesFrom(line: Line, tick: number): readonly (readonly any[])[] {
    const { ticks } = line.recorder.recording();
    if (tick >= firstOf(line)) return ticks.slice(tick - firstOf(line));
    return [...movesFrom(lineOf(line.parent!.line), tick).slice(0, line.parent!.tick - tick), ...ticks];
  }

  /** Play the moves of the longer try in both versions. The rules are then the only difference. */
  function difference(): Difference | null {
    if (!trial) return null;
    const { lines: { old, new: changed }, tick } = trial;
    const tries = [movesFrom(lineOf(old), tick), movesFrom(lineOf(changed), tick)];
    const moves = tries[0].length >= tries[1].length ? tries[0] : tries[1];
    if (moves.length === 0) return null;
    const note = notes.get(trial.note)!;
    const [a, b] = [gameOf(lineOf(old)), gameOf(lineOf(changed))];
    const start = createRecorder<AnyGame>(a.game, { world: momentWorld(note, a) });
    const { branches, first } = compareBranches<AnyGame>(a.game, start.recording(), {
      tick, branches: [{ name: "old", game: a.game }, { name: "new", game: b.game }], play: { inputs: moves, refused: "skip" },
    });
    const played = branches.map(({ recording }, i) => {
      const studio = [a, b][i];
      const recorder = createRecorder<AnyGame>(studio.game, recording.start, { keep: "all" });
      const worlds = [recorder.world as World<any>];
      for (const actions of recording.ticks) {
        recorder.record(step(studio.game, recorder.world, actions));
        worlds.push(recorder.world);
      }
      return { studio, worlds, recording };
    });
    /** What happened in the turn `i` of a version. Null: it has ended before. */
    const wordsAt = (which: 0 | 1, i: number, all: boolean): readonly string[] | null => {
      const { studio, worlds, recording } = played[which];
      return worlds[i] ? wordsOf(studio, worlds[i - 1], worlds[i], recording.ticks[i - 1], all) : null;
    };
    // A person sees events, such as a hit. Only without any, what differs inside, such as whom a guard has seen, is worth telling
    let parted: Difference["first"] = null;
    for (const all of [false, true]) {
      for (let i = first ? first.tick - tick : Infinity; !parted && i <= moves.length; i++) {
        const [one, other] = [wordsAt(0, i, all) ?? [], wordsAt(1, i, all) ?? []];
        const only = { old: one.filter((text) => !other.includes(text)), new: other.filter((text) => !one.includes(text)) };
        if (only.old.length + only.new.length > 0) parted = { tick: tick + i, ...only };
      }
    }
    const end = played.map(({ studio, worlds }) => studio.say.state(worlds.at(-1)!.state));
    return {
      first: parted, moves: moves.length,
      end: { old: end[0], new: end[1] }, refused: { old: branches[0].refused.length, new: branches[1].refused.length },
    };
  }

  function momentWorld(note: Note, studio: StudioGame): World<any> {
    const found = findMoment(note, studio);
    if (found.kind === "lost") throw new Refusal("lost", found.words);
    return found.recorder.world;
  }

  const noteOf = (id: number | undefined): Note => {
    const note = notes.get(id ?? openNote ?? trial?.note ?? NaN);
    if (!note) throw new Refusal("not-found", id === undefined ? "No note is open" : `There is no note ${id}`);
    return note;
  };
  async function change(note: Note): Promise<string | null> {
    notes.set(note.id, note);
    return project.save(note);
  }

  /** A and B hide which is which. `old` and `new` tell. */
  function choiceOf(name: string): Choice {
    if (name === "old" || name === "new") return name;
    const swapped = isSwapped(notes.get(trial!.note)!);
    return (name === "A") === swapped ? "new" : "old";
  }
  const nameOf = (choice: Choice): string => !trial?.blind ? choice : (choice === "new") === isSwapped(notes.get(trial.note)!) ? "A" : "B";
  const spoken = (choice: Choice): string => trial?.blind ? `version ${nameOf(choice)}` : choice === "new" ? "the changed version" : "the version as it is";

  function show(line: Line, tick = lastOf(line)): void {
    shown = { line: line.id, tick };
    pointed = null;
  }

  /** What a call did, for the log. */
  type Done = { words: string; reply?: Record<string, unknown> };

  const tools: Record<ToolName, (args: Args, who: Who) => Done | Promise<Done>> = {
    observe: () => ({ words: "", reply: observe() }),
    list_actions: () => {
      const { studio, state } = current();
      const walkable = new Map<string, any>();
      for (const id of studio.things(state)) {
        const action = studio.tap(state, id);
        if (action) walkable.set(id, { words: studio.say.action(action), ...split(action) });
      }
      return { words: "", reply: { tick: shown.tick, actions: studio.buttons(state).map((action) => ({ words: studio.say.action(action), ...split(action) })), towards: Object.fromEntries(walkable) } };
    },
    execute_action: ({ name, args = {}, tick }) => {
      if (mode !== "playing") throw new Refusal("stopped", "The game is stopped. Call resume first");
      if (tick !== undefined && tick !== shown.tick) throw new Refusal("stale", `This was meant for turn ${tick}, but the page shows turn ${shown.tick}`);
      const { line, studio, world } = current();
      const action = { ...args, type: name };
      if (!Object.hasOwn(studio.game.actions, name)) throw new Refusal("unknown-action", `There is no action "${name}"`);
      const result = step(studio.game, world, [action]);
      if (result.rejected.length > 0) throw new Refusal("unavailable", result.rejected[0].reason);
      let target = line;
      if (shown.tick < lastOf(line)) {
        target = addLine(line.version, { line: line.id, tick: shown.tick }, createRecorder<AnyGame>(studio.game, { world }));
        if (trial) for (const choice of ["old", "new"] as const) if (trial.lines[choice] === line.id) trial.lines[choice] = target.id;
      }
      advance(target, target === line ? result : step(studio.game, target.recorder.world, [action]));
      shown = { line: target.id, tick: lastOf(target) };
      return { words: studio.say.action(action), reply: { events: result.events.map((event: any) => studio.say.event(event)) } };
    },
    pause: () => {
      mode = "stopped";
      return { words: "Stop" };
    },
    resume: () => {
      mode = "playing";
      pointed = openNote = null;
      return { words: `Play on from turn ${shown.tick}` };
    },
    go_to: ({ tick, line: id = shown.line }) => {
      const line = lines.get(id);
      if (!line) throw new Refusal("not-found", `There is no line ${id}`);
      if (tick < firstOf(line) || tick > lastOf(line)) throw new Refusal("outside", `Line ${id} has the turns ${firstOf(line)} to ${lastOf(line)}`);
      mode = "stopped";
      const thing = pointed;
      show(line, tick);
      if (trial) for (const choice of ["old", "new"] as const) if (trial.lines[choice] === line.id) trial.showing = choice;
      if (thing !== null && current().studio.thing(current().state, thing)) pointed = thing; // Go on looking at it
      return { words: `Go to turn ${tick}` };
    },
    point: ({ thing: id }) => {
      if (id === null) {
        pointed = null;
        return { words: "Point at nothing" };
      }
      const { studio, state } = current();
      if (!studio.thing(state, id)) throw new Refusal("not-found", `There is no "${id}" here. Try ${studio.things(state).join(", ")}`);
      mode = "stopped";
      pointed = id;
      openNote = null;
      return { words: `Point at ${lower(studio.thing(state, id)!.name)}`, reply: describe(id)! };
    },
    write_note: async ({ words }, who) => {
      const { line, world } = current();
      const about = pointed === null ? { thing: null, name: "This moment", state: [current().studio.say.state(world.state)], last: null } : describe(pointed)!;
      const note: Note = {
        format: "arcane.note", version: 1, id: Math.max(0, ...notes.keys()) + 1, by: who, words, about,
        moment: momentOf(recordingTo(line, shown.tick), world, line.version), picture: await takePicture(), answer: null,
      };
      const file = await change(note);
      mode = "stopped";
      pointed = null;
      openNote = note.id;
      return { words: `Write a note on ${lower(about.name)}: “${words}”`, reply: { note: note.id, file } };
    },
    capture_frame: async () => {
      const picture = await takePicture();
      if (!picture) throw new Refusal("unsupported", "There is no picture without a page");
      return { words: "", reply: { picture } };
    },
    read_notes: () => ({ words: "", reply: { notes: [...notes.values()].map(brief) } }),
    open_note: ({ note: id }) => {
      const note = noteOf(id);
      const found = findMoment(note, games.get(now)!);
      const same = [...lines.values()].find((line) => note.moment.tick >= firstOf(line) && note.moment.tick <= lastOf(line) && _hashWorld(worldAt(line, note.moment.tick)) === note.moment.hash);
      if (found.kind !== "lost") show(same ?? addLine(now, null, found.recorder), note.moment.tick);
      mode = "stopped";
      openNote = note.id;
      pointed = null;
      return { words: `Open note ${id}`, reply: { ...brief(note), anchor: { kind: found.kind, words: found.words } } };
    },
    offer_change: async ({ note: id, ...offer }) => {
      const note = noteOf(id);
      if (note.answer?.decided?.kept === "new") throw new Refusal("decided", `The change for note ${id} was kept already. Write a new note`);
      const { version, ...made } = await project.offer(note, offer as Offer);
      versions.set(version.id, version);
      momentWorld(note, await load(version.id));
      await change({ ...note, answer: { words: offer.words, ...made, version: version.id, base: now, decided: null } });
      if (trial?.note === id) trial = null;
      openNote ??= id;
      return { words: `Offer a change for note ${id}: “${offer.words}”`, reply: { version: version.id, files: made.files } };
    },
    try_change: async ({ note: id, version = "new", blind = trial?.blind ?? false, again = false }) => {
      let note = noteOf(id);
      if (!note.answer) throw new Refusal("not-found", `Note ${note.id} has no answer yet`);
      if (!trial && note.answer.decided?.kept === "new") throw new Refusal("decided", "This change is in the code already");
      if (trial?.note !== note.id || trial.blind !== blind) {
        const { answer } = note;
        if (answer!.base !== now) { // Other changes were kept since, so make it again on top of them
          const { version: fresh, ...made } = await project.offer(note, answer!);
          versions.set(fresh.id, fresh);
          note = { ...note, answer: { ...answer!, ...made, version: fresh.id, base: now } };
          await change(note);
        }
        const from = { line: shown.line, tick: note.moment.tick };
        const parent = [...lines.values()].find((line) => from.tick >= firstOf(line) && from.tick <= lastOf(line) && _hashWorld(worldAt(line, from.tick)) === note.moment.hash);
        const start = async (code: string) => {
          const studio = await load(code);
          return addLine(code, parent ? { line: parent.id, tick: from.tick } : null, createRecorder<AnyGame>(studio.game, { world: momentWorld(note, studio) })).id;
        };
        trial = { note: note.id, blind, tick: note.moment.tick, lines: { old: await start(now), new: await start(note.answer!.version) }, showing: "old" };
      }
      const tick = lineOf(trial.lines[trial.showing]).id === shown.line ? shown.tick : null;
      const choice = trial.showing = choiceOf(version);
      if (again) {
        const line = lineOf(trial.lines[choice]);
        const { studio, start } = { studio: gameOf(line), start: momentWorld(note, gameOf(line)) };
        addLine(line.version, line.parent && firstOf(line) === trial.tick ? line.parent : null, createRecorder<AnyGame>(studio.game, { world: start }), line.id);
      }
      const line = lineOf(trial.lines[choice]);
      openNote = null;
      const looking = mode === "stopped" && tick !== null && tick > trial.tick && !again;
      show(line, looking ? Math.min(tick, lastOf(line)) : lastOf(line));
      if (!looking) mode = "playing";
      return { words: `Try ${spoken(choice)} from turn ${trial.tick}${again ? " again" : ""}`, reply: { version: nameOf(choice), tick: shown.tick } };
    },
    keep_version: async ({ version }, who) => {
      if (!trial) throw new Refusal("not-found", "Nothing is being tried. Call try_change first");
      const note = notes.get(trial.note)!;
      const choice = choiceOf(version);
      const { blind } = trial;
      const words = spoken(choice);
      let where = "Your code is as it was";
      const answer: Answer = { ...note.answer!, decided: { kept: choice, by: who, blind } };
      if (choice === "new") {
        const kept = await project.keep(note.answer!);
        ({ where } = kept);
        versions.set(kept.version.id, kept.version);
        await load(kept.version.id);
        now = kept.version.id;
      }
      await change({ ...note, answer });
      show(lineOf(trial.lines[choice]), Math.min(shown.tick, lastOf(lineOf(trial.lines[choice]))));
      trial = null;
      openNote = note.id;
      mode = "stopped";
      const outcome = choice === "new" ? "Keep the change" : "Drop the change";
      if (blind) {
        const told = `It was ${choice === "new" ? "the change" : "the game as it is"}`;
        return { words: `Take ${words}. ${told}`, reply: { kept: choice, where: `You took ${words}. ${told}. ${where}` } };
      }
      return { words: outcome, reply: { kept: choice, where } };
    },
  };

  const lower = (name: string): string => name[0].toLowerCase() + name.slice(1);
  const split = ({ type, ...args }: { type: string }) => ({ name: type, args });
  const status = ({ answer }: Note): "open" | "answered" | "kept" | "dropped" =>
    !answer ? "open" : !answer.decided ? "answered" : answer.decided.kept === "new" ? "kept" : "dropped";
  function brief({ id, by, words, about, moment, picture, answer, ...rest }: Note) {
    return {
      note: id, by, words, status: status({ id, by, words, about, moment, picture, answer, ...rest }),
      about: { thing: about.thing, name: about.name, state: about.state, last: about.last }, tick: moment.tick, revision: moment.revision,
      ...(answer ? { answer: { words: answer.words, files: answer.files, diff: answer.diff } } : {}),
    };
  }

  /** The words of the turn that is shown. */
  function lastWords(): string[] {
    const { line, studio } = current();
    if (shown.tick === firstOf(line)) return [];
    const actions = line.recorder.recording().ticks[shown.tick - firstOf(line) - 1];
    return wordsOf(studio, worldAt(line, shown.tick - 1), worldAt(line, shown.tick), actions, false);
  }

  /** All that the page shows. */
  function observe() {
    const { line, studio, state } = current();
    const names = trial && { old: nameOf("old"), new: nameOf("new") };
    return {
      mode, line: line.id, tick: shown.tick, last: lastOf(line), revision: studio.game.revision, state: studio.say.state(state), events: lastWords(),
      things: Object.fromEntries(studio.things(state).map((id) => [id, studio.thing(state, id)!.words])),
      pointed: pointed === null ? null : describe(pointed),
      open: openNote,
      trial: trial && names && { note: trial.note, blind: trial.blind, from: trial.tick, showing: nameOf(trial.showing), difference: renamed(difference(), names) },
      notes: [...notes.values()].map((note) => ({ note: note.id, name: note.about.name, tick: note.moment.tick, status: status(note) })),
      lines: [...lines.values()].map(({ id, version, parent, worlds }) => ({
        line: id, from: worlds[0].tick, to: worlds.at(-1)!.tick, parent, code: version === now ? "now" : [...notes.values()].some(({ answer }) => answer?.version === version) ? "offered" : "before",
        ...(trial?.lines.old === id ? { name: nameOf("old") } : trial?.lines.new === id ? { name: nameOf("new") } : {}),
      })).map((entry) => trial?.blind && entry.name ? { ...entry, code: "hidden" } : entry),
      log: log.slice(-12),
    };
  }
  const renamed = (found: Difference | null, names: Record<Choice, string>) => {
    if (!found) return null;
    const { first, end, refused, moves } = found;
    const pair = <T,>(values: Readonly<Record<Choice, T>>) => Object.fromEntries((["old", "new"] as const).map((choice): [string, T] => [names[choice], values[choice]]).sort(([a], [b]) => names.old === "old" ? 0 : a < b ? -1 : 1));
    return { moves, first: first && { tick: first.tick, words: pair(first) }, end: pair(end), refused: pair(refused) };
  };

  function save(): string {
    const plain: Saved = {
      now, mode, shown, trial, lines: [...lines.values()].map(({ id, version, parent, recorder }) => ({ id, version, parent, recording: encodeRecording(recorder.recording()) })),
    };
    return JSON.stringify(plain);
  }
  async function restore(text: string): Promise<void> {
    const plain: Saved = JSON.parse(text);
    if (plain.now !== now) return; // The code was edited meanwhile, so the lines may play differently
    for (const { id, version, parent, recording } of plain.lines) {
      const { game } = await load(version);
      const { start, ticks } = decodeRecording<AnyGame>(recording);
      const recorder = createRecorder<AnyGame>(game, start, { keep: "all" });
      for (const actions of ticks) recorder.record(step(game, recorder.world, actions));
      addLine(version, parent, recorder, id);
    }
    ({ mode, shown, trial } = plain);
  }
  if (saved) await restore(saved).catch(() => lines.clear());
  if (!lines.has(shown.line)) {
    ({ mode, shown, trial } = { mode: "playing", shown: { line: 1, tick: 0 }, trial: null });
    lines.clear();
    addLine(now, null, createRecorder<AnyGame>(games.get(now)!.game, { seed: 1 }), 1);
  }

  /** Tools that move what the person sees. */
  const MOVING: readonly string[] = TOOLS.filter(({ moves }) => moves).map(({ name }) => name);
  let queue: Promise<unknown> = Promise.resolve();

  async function run(name: string, args: Args, who: Who): Promise<Reply> {
    let reply: Reply;
    try {
      const problem = problemWith(name, args);
      if (problem) throw new Refusal("bad-request", problem);
      if (who === "agent" && isHeld && MOVING.includes(name)) throw new Refusal("busy", "The person is using the page. Try again in a moment");
      const { words, reply: more } = await tools[name as ToolName](args, who);
      // A drag over the timeline is one thing that someone did
      if (name === "go_to" && log.at(-1)?.tool === "go_to" && log.at(-1)!.who === who) log.pop();
      if (words) log.push({ who, tool: name as ToolName, words });
      reply = { ok: true, ...(words ? { did: words } : {}), ...(words && name !== "point" ? { tick: shown.tick, line: shown.line, mode } : {}), ...more };
    } catch (error) {
      reply = { ok: false, code: error instanceof Refusal ? error.code : "error", error: error instanceof Error ? error.message : String(error) };
    }
    for (const listener of listeners) listener({ who, name: name as ToolName, args, reply });
    return reply;
  }

  return {
    /** Use a tool. Calls run one after the other. */
    call(name: string, args: Args = {}, who: Who = "person"): Promise<Reply> {
      const next = queue.then(() => run(name, args, who));
      queue = next;
      return next;
    },
    observe,
    save,
    onCall: (listener: (call: Call) => void): void => void listeners.add(listener),
    hold(held: boolean): void {
      isHeld = held;
    },
    pictureWith(take: typeof takePicture): void {
      takePicture = take;
    },
    /** What to draw. */
    get shown() {
      return { ...current(), pointed, mode };
    },
    note: (id: number): Note | undefined => notes.get(id),
    code: () => versions.get(now)!,
  };
}
