/** Notes that are pinned to a moment of a game, as plain data, and how to find the moment again after the rules changed. */
import { _candidates } from "../../runtime/sim/candidates.ts";
import { _hashWorld } from "../../runtime/sim/compare.ts";
import { assertState, createRecorder, decodeRecording, encodeRecording, replay, step } from "../../runtime/sim/index.ts";
import type { Recorder, Recording, World } from "../../runtime/sim/index.ts";
import type { AnyGame } from "../../runtime/sim/types.ts";
import { decodeSnapshot, encodeSnapshot } from "../../runtime/state/index.ts";
import type { StudioGame } from "./game.ts";

export type Who = "person" | "agent";

/** Why a thing is as it is: the last turn that changed it, and the rules that did. */
export type LastChange = Readonly<{
  tick: number;
  words: readonly string[];
  /** As in `explain`: "system:guard", and the line of the code. */
  by: readonly Readonly<{ rule: string; at: string | null; words: string }>[];
}>;

export type Answer = Readonly<{
  /** What the agent says about its change. */
  words: string;
  /** The change itself, as `git diff` writes it. */
  diff: string;
  files: readonly string[];
  /** The version of the code with the change, and the one it was made for. */
  version: string;
  base: string;
  /** The turn before the moment, if the change makes that last turn go another way. A person then plays it again. */
  from?: number;
  /** Written before anyone wrote the note. Only a page without an agent has such answers. */
  prepared?: true;
  /** What was decided, or null. `blind`: without knowing which version was the changed one. `why`: what was wrong with it. */
  decided: Readonly<{ kept: "new" | "old"; by: Who; blind: boolean; why?: string }> | null;
}>;

export type Note = Readonly<{
  format: "arcane.note";
  version: 1;
  id: number;
  by: Who;
  words: string;
  /** What was pointed at, and how it was then. Without a thing, the note is about the moment. */
  about: Readonly<{ thing: string | null; name: string; state: readonly string[]; last: LastChange | null }>;
  /** The anchor. `recording` plays to the moment, with the rules of then, and `world` is the moment itself. Both as the engine writes them. */
  moment: Readonly<{ game: string; revision: number; code: string; tick: number; hash: string; recording: string; world: string }>;
  /** A file beside the note, or null if no page was open to take it. */
  picture: string | null;
  answer: Answer | null;
  /** What earlier offers said that the person dropped, and why if they gave a reason. */
  dropped: readonly string[];
}>;

/** The actions that the rules allow, as far as they can be listed. `legalActions` refuses a game that lists only some. */
export const legalIn = (game: AnyGame, state: unknown): readonly any[] => _candidates(game, state).filter(({ legal }) => legal).map(({ action }) => action);

/** The moment for a note: the end of a recording. */
export function momentOf(recording: Recording, world: World<unknown>, code: string): Note["moment"] {
  return {
    game: recording.game, revision: recording.revision, code, tick: world.tick, hash: _hashWorld(world),
    recording: encodeRecording(recording), world: encodeSnapshot(world),
  };
}

/** Where a note points to with the rules of now. */
export type Found = Readonly<
  /** The same moves still lead to the same moment. */
  | { kind: "played"; recorder: Recorder<AnyGame>; words: string }
  /** They do not any more, but the moment was kept and these rules can go on from it. */
  | { kind: "kept"; recorder: Recorder<AnyGame>; words: string }
  /** These rules cannot use the kept moment. The words and the picture are what is left. */
  | { kind: "lost"; words: string }
>;

/** Find the moment of a note with these rules. Nothing is guessed: if the moment is not the same, it says so. */
export function findMoment({ moment, about }: Pick<Note, "moment" | "about">, { game, thing }: StudioGame): Found {
  const lost = (why: string): Found => ({ kind: "lost", words: `The moment of this note does not fit the rules of now. ${why}` });
  if (moment.game !== game.id) return lost(`It is from the game "${moment.game}"`);
  // On purpose with the revision of now: the question is whether it still plays the same
  const recording: Recording<AnyGame> = { ...decodeRecording(moment.recording), revision: game.revision ?? 1 };
  let reason: string;
  try {
    const { divergence } = replay(game, recording);
    if (!divergence) {
      const recorder = createRecorder<AnyGame>(game, recording.start, { keep: "all" });
      for (const actions of recording.ticks) recorder.record(step(game, recorder.world, actions));
      if (_hashWorld(recorder.world) === moment.hash) return { kind: "played", recorder, words: "The same moves still lead here" };
    }
    reason = divergence ? `turn ${divergence.tick} goes another way now` : "the moves end elsewhere now";
  } catch {
    reason = "the moves of then do not run any more";
  }
  try {
    const world = decodeSnapshot<World<any>>(moment.world);
    assertState(game, world.state);
    if (about.thing !== null && !thing(world.state, about.thing)) return lost(`${about.name} is not in the game any more`);
    const [action] = legalIn(game, world.state);
    if (action) step(game, world, [action]); // Rules that read a part of the state which this one lacks throw here
    return { kind: "kept", recorder: createRecorder<AnyGame>(game, { world }, { keep: "all" }), words: `The rules have changed, and ${reason}. The moment itself was kept` };
  } catch (error) {
    return lost(error instanceof Error ? error.message : String(error));
  }
}
