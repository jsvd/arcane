/**
 * A blind comparison for one person. Two versions of the rules are called A and B, both start from the same point,
 * and nothing says which one is the original before `reveal`. This part has no picture, so that tests can play it.
 */
import { createRecorder, fork, step } from "../../../../runtime/sim/index.ts";
import type { Recorder, Recording, StepResult } from "../../../../runtime/sim/index.ts";
import type { Direction, EnemyRules, Level } from "../../roguelike.ts";
import { steps } from "../trial.ts";
import { inContact, pursuitWith } from "./pursuit.ts";
import type { Pursuit, Room } from "./pursuit.ts";

export type Letter = "A" | "B";
/** What happened to the hero in all tries with one letter. */
export type Tally = { tries: number; met: number; away: number; lostHp: number; deaths: number };

export type PlaytestOptions = Readonly<{
  /** The part of the brief that a game needs. */
  experiment: Room & Readonly<{ preferences: Readonly<{ primary: Readonly<{ gapTiles: number }> }> }>;
  original: EnemyRules;
  proposed: EnemyRules;
  /** Start seeds, one for each room. */
  rooms: readonly number[];
  /** Whether A is the proposed version. Decide it by chance, and do not show it. */
  swapped: boolean;
}>;

export function createPlaytest({ experiment, original, proposed, rooms, swapped }: PlaytestOptions) {
  const { gapTiles } = experiment.preferences.primary;
  const games = { original: pursuitWith(experiment, original), proposed: pursuitWith(experiment, proposed) };
  const versionOf = (letter: Letter) => (letter === "A") === swapped ? "proposed" as const : "original" as const;
  const gameOf = (letter: Letter): Pursuit => games[versionOf(letter)];
  const emptyTally = (): Tally => ({ tries: 0, met: 0, away: 0, lostHp: 0, deaths: 0 });

  let letter: Letter = "A";
  let room = 0;
  let revealed = false;
  const tally: Record<Letter, Tally> = { A: emptyTally(), B: emptyTally() };
  /** Where both versions start: a tick of a recording, and whether the hero had met the skeleton by then. */
  let point: { by: Letter; recording: Recording<Pursuit>; tick: number; met: boolean };
  let recorder: Recorder<Pursuit>;
  /** Of the try that is played now. */
  let now = { met: false, away: false, moved: false };

  function begin(next: Letter): void {
    letter = next;
    // The point belongs to the rules that led to it. A fork takes its world to the other ones
    recorder = createRecorder(gameOf(letter), fork(gameOf(point.by), point.recording, point.tick, letter), { keep: "all" });
    now = { met: point.met, away: false, moved: false };
  }
  function enter(index: number): void {
    room = index;
    const start = createRecorder(gameOf(letter), { seed: rooms[room] });
    point = { by: letter, recording: start.recording(), tick: 0, met: false };
    begin(letter);
  }
  enter(0);

  /** Take the result of a step into the live game and its tally. Keys, buttons and agents all come here. */
  function commit(result: StepResult<Pursuit>): void {
    const before = recorder.world.state;
    if (result.world === recorder.world) return;
    recorder.record(result);
    const { state } = result.world;
    const mine = tally[letter];
    if (!now.moved) {
      now.moved = true;
      mine.tries++;
      if (now.met) mine.met++; // before the point where this try starts
    }
    mine.lostHp += before.player.hp - state.player.hp;
    if (state.phase === "dead") mine.deaths++;
    if (!now.met && inContact(state)) {
      now.met = true;
      mine.met++;
    }
    const [skeleton] = state.entities;
    if (now.met && !now.away && skeleton.hp > 0 && state.phase === "playing" && steps(state.player.pos, skeleton.pos) >= gapTiles) {
      now.away = true;
      mine.away++;
    }
  }

  return {
    commit,
    act: (direction: Direction): void => commit(step(gameOf(letter), recorder.world, [{ type: "move", direction }])),
    /** The same point again, with the same letter. */
    retry: () => begin(letter),
    /** The same point with the other letter. */
    other: () => begin(letter === "A" ? "B" : "A"),
    /** From now on both versions start at this turn. */
    startHere(): void {
      if (recorder.world.state.phase !== "playing") return;
      point = { by: letter, recording: recorder.recording(), tick: recorder.world.tick, met: now.met };
      begin(letter);
    },
    nextRoom: () => enter((room + 1) % rooms.length),
    /** Whether both letters were played, so that there is something to compare. */
    get ready() { return tally.A.tries > 0 && tally.B.tries > 0; },
    reveal(): void { revealed = true; },
    /** Null until it is revealed. */
    get answer() { return revealed ? { A: versionOf("A"), B: versionOf("B") } : null; },
    get game() { return gameOf(letter); },
    get recorder() { return recorder; },
    get level(): Level { return recorder.world.state; },
    get view() { return { letter, room, from: point.tick, met: now.met, away: now.away, tally }; },
  };
}
