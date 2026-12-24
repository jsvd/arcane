/**
 * Two rooms, a locked door and a locked chest, and one key on the floor. Each lock uses up a key.
 *
 * With gold in the chest, opening it takes the only key and the hero is shut in for good. The game
 * goes on as if nothing happened, so only a search over every state shows it. With a spare key in
 * the chest there is a way out from everywhere. The tests show both.
 */

import { defineGame } from "../../runtime/sim/index.ts";
import type { Vec2 } from "../../runtime/state/index.ts";

/** `@` hero, `k` key, `c` chest, `D` door, `E` exit. */
const MAP = [
  "#########",
  "#k..#...#",
  "#@..D..E#",
  "#..c#...#",
  "#########",
];

type Lock = "door" | "chest";

export type Puzzle = Readonly<{
  hero: Vec2;
  /** Keys in the hero's hand. */
  keys: number;
  /** The key on the floor has been picked up. */
  found: boolean;
  door: "locked" | "open";
  chest: "locked" | "open";
  chestHolds: "gold" | "key";
  escaped: boolean;
}>;

const STEPS = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] } as const;

function find(sign: string): Vec2 {
  const y = MAP.findIndex((row) => row.includes(sign));
  return { x: MAP[y].indexOf(sign), y };
}
const PLACES = { key: find("k"), exit: find("E"), door: find("D"), chest: find("c") };

const same = (a: Vec2, b: Vec2): boolean => a.x === b.x && a.y === b.y;
const isNextTo = (a: Vec2, b: Vec2): boolean => Math.abs(a.x - b.x) + Math.abs(a.y - b.y) === 1;

function ahead({ hero }: Puzzle, direction: keyof typeof STEPS): Vec2 {
  const [dx, dy] = STEPS[direction];
  return { x: hero.x + dx, y: hero.y + dy };
}

function isSolid({ door }: Puzzle, at: Vec2): boolean {
  return MAP[at.y][at.x] === "#" || same(at, PLACES.chest) || (door === "locked" && same(at, PLACES.door));
}

export const puzzle = defineGame({
  id: "key-puzzle",
  revision: 1,
  turnBased: true,

  setup: (_rng, { chest }: { chest: Puzzle["chestHolds"] }): Puzzle => ({
    hero: find("@"), keys: 0, found: false, door: "locked", chest: "locked", chestHolds: chest, escaped: false,
  }),

  actions: {
    move: {
      description: "Walk one tile. The hero picks up a key there",
      args: { direction: ["up", "down", "left", "right"] },
      available(state, { direction }) {
        if (state.escaped) return "The hero is out";
        return !isSolid(state, ahead(state, direction)) || "Something is in the way";
      },
      run(state, { direction }): Puzzle {
        const hero = ahead(state, direction);
        const picksUp = !state.found && same(hero, PLACES.key);
        return {
          ...state, hero,
          keys: state.keys + (picksUp ? 1 : 0),
          found: state.found || picksUp,
          escaped: same(hero, PLACES.exit),
        };
      },
    },
    open: {
      description: "Use up a key to open the lock next to the hero",
      args: { lock: ["door", "chest"] },
      available(state, { lock }) {
        if (state[lock] === "open") return `The ${lock} is open`;
        if (!isNextTo(state.hero, PLACES[lock])) return `The ${lock} is too far away`;
        return state.keys > 0 || "The hero has no key";
      },
      run(state, { lock }): Puzzle {
        const spare = lock === "chest" && state.chestHolds === "key" ? 1 : 0;
        return { ...state, [lock satisfies Lock]: "open", keys: state.keys - 1 + spare };
      },
    },
  },

  invariants: [
    {
      id: "one-key-per-lock",
      revision: 1,
      description: "Every open lock used up one of the keys that were found",
      state({ keys, found, door, chest, chestHolds }) {
        const opened = [door, chest].filter((lock) => lock === "open").length;
        const gained = (found ? 1 : 0) + (chest === "open" && chestHolds === "key" ? 1 : 0);
        return keys === gained - opened || `${keys} keys left of ${gained}, with ${opened} locks open`;
      },
    },
  ],
});
