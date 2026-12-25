/** Whole games as letters, for tests and pictures: u, r, d and l for the four directions, and a dot to wait. */
import type { ActionOf } from "../../runtime/sim/index.ts";
import { DIRECTIONS } from "./game.ts";
import type { State, game } from "./game.ts";

export const WAYS: readonly Readonly<{ room: number; moves: string; outcome: State["outcome"] }>[] = [
  { room: 0, moves: "ul.ruudrlrrudruuuuulrdul.lrlrd...rdrruu", outcome: "won" },
  { room: 0, moves: "uuruurddu.rldur", outcome: "lost" },
  { room: 1, moves: "urrruuuuuuuuuuddllulluul", outcome: "won" },
  { room: 1, moves: "lrlrlrur.rdlll.ullduuur.r.ruud.", outcome: "lost" },
  { room: 2, moves: "ruurrdduuuurl..rl.rdrdu.uulu.urluuur", outcome: "won" },
];

export function actionsOf(moves: string): ActionOf<typeof game>[] {
  return [...moves].map((letter) => {
    const direction = DIRECTIONS.find((each) => each[0] === letter);
    return direction ? { type: "go", direction } : { type: "wait" };
  });
}
