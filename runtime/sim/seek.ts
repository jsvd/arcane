import { _hashWorld } from "./compare.ts";
import { _checkRules, _coverage, replay } from "./recording.ts";
import type { Lineage, Recording } from "./recording.ts";
import { _physicsWorld } from "./rule-scope.ts";
import type { AnyGame, StateOf, World } from "./types.ts";

/**
 * The world at a tick of a recording, played from the nearest checkpoint before it. Nothing else happens:
 * no events are returned, and the recording and its recorder stay as they are. The world is compared with
 * the hash that the recording has for it.
 *
 * To go on from there, `fork`. To see what the next step did, play `recording.ticks` from there with `step`.
 *
 * @throws Error if the recording is from other rules or does not play the same any more, if it does not
 *   have the tick, or if a native physics world exists, because its bodies would stay where they are.
 *
 * @example
 * const recording = recorder.recording();       // made with { checkpointEvery: 60 }
 * const before = seek(encounter, recording, 2);
 */
export function seek<G extends AnyGame>(game: G, recording: Recording<G>, tick: number): World<StateOf<G>> {
  _checkRules(game, recording);
  if (_physicsWorld.exists) {
    throw new Error(`Cannot go to tick ${tick}: native physics is running, and its bodies are not in the world, ` +
      "so they cannot be put back. Call destroyPhysicsWorld() first, or keep positions in the state");
  }
  const { start, ticks, hashes, missing: _, checkpoints = [], ...rest } = recording;
  const first = "world" in start ? start.world.tick : 0;
  if (!(Number.isInteger(tick) && tick >= first && tick <= first + ticks.length)) {
    throw new Error(`Cannot go to tick ${tick}. ${_coverage(recording)}`);
  }
  let near: World<StateOf<G>> | undefined;
  for (const checkpoint of checkpoints) {
    if (checkpoint.tick <= tick && checkpoint.tick >= (near?.tick ?? first)) near = checkpoint;
  }
  const from = near?.tick ?? first;
  const part: Recording<G> = { ...rest, start: near ? { world: near } : start, ticks: ticks.slice(from - first, tick - first) };
  const { world, divergence } = replay(game, part);
  // Hashing every tick can cost more than playing it. So compare the last one, and look for the first that
  // differs only when there is one.
  if (divergence || (hashes && hashes[tick - first] !== _hashWorld(world))) {
    const found = hashes ? replay(game, { ...part, hashes: hashes.slice(from - first, tick - first + 1) }).divergence : divergence;
    throw new Error(`Cannot go to tick ${tick}: these rules no longer play the recording the same. ` +
      (found?.message ?? "They do not play it the same twice, so a rule depends on something outside the world"));
  }
  return world;
}

/**
 * Start a branch at a tick of a recording. Give the result to `createRecorder` or `createTASSession`, and
 * play on with that. The recording does not change, so its run can go on too.
 *
 * A recording of the branch starts with its own copy of the world, so it needs neither the parent nor its file.
 *
 * @throws Error in the same cases as `seek`, before anything is created.
 *
 * @example
 * const recording = recorder.recording();
 * const wait = createRecorder(encounter, fork(encounter, recording, 2, "wait"));
 * const flee = createRecorder(encounter, fork(encounter, recording, 2, "flee"));
 * wait.recording().start; // { world, lineage: [{ name: "wait", tick: 2, world: "0a…" }] }
 */
export function fork<G extends AnyGame>(
  game: G, recording: Recording<G>, tick: number, name: string,
): Readonly<{ world: World<StateOf<G>>; lineage: Lineage }> {
  if (!name) throw new Error("A branch needs a name");
  const world = seek(game, recording, tick);
  const { start } = recording;
  const parents = "world" in start ? start.lineage ?? [] : [];
  const entry = Object.freeze({ name, tick, world: _hashWorld(world) });
  return { world, lineage: Object.freeze([...parents, entry]) };
}
