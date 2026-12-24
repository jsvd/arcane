/** Whole games as lists of actions. The tests, the agent's evidence and scripts/check-two-storey.mjs play the same ones. */
import type { ActionOf } from "../../runtime/sim/index.ts";
import type { encounter } from "./encounter.ts";

export type Action = ActionOf<typeof encounter>;

const walk = (surface: string, ...tiles: [gx: number, gy: number][]): Action[] => tiles.map(([gx, gy]) => ({ type: "walk", surface, gx, gy }));
const attack: Action = { type: "attack", target: "guard" };

/** Up the stairs. The guard sees the hero from the third step on, and stands on the cracked tile at the end. */
const upstairs = [
  ...walk("ground", [1, 4], [2, 4], [3, 4], [4, 4]),
  ...walk("stairs.1", [4, 3]), ...walk("stairs.2", [4, 2]), ...walk("stairs.3", [4, 1]), ...walk("upper", [4, 0], [3, 0]),
];

export const routes = {
  /** Kill the guard, take the key from the floor and drop through the hole to the gate. */
  fight: [...upstairs, attack, attack, attack, ...walk("upper", [3, 1], [3, 2]), ...walk("ground", [3, 3], [3, 4], [2, 4]), { type: "leave" }],
  /** The same fight behind the shield: safer, and with bare hands longer. */
  shield: [
    { type: "equip", item: "shield" }, ...upstairs, ...Array<Action>(6).fill(attack),
    ...walk("upper", [3, 1], [3, 2]), ...walk("ground", [3, 3], [3, 4], [2, 4]), { type: "leave" },
  ],
  /** Break the floor under the guard, run down and take the key while it is dazed. Nobody is hurt. */
  trick: [
    ...upstairs, { type: "smash" },
    ...walk("upper", [4, 0]), ...walk("stairs.3", [4, 1]), ...walk("stairs.2", [4, 2]), ...walk("stairs.1", [4, 3]), ...walk("ground", [3, 3], [3, 2]),
    { type: "steal" }, ...walk("ground", [3, 3], [3, 4], [2, 4]), { type: "leave" },
  ],
  /** Meet the guard and do nothing. */
  defeat: [...upstairs, { type: "wait" }, { type: "wait" }, { type: "wait" }],
} satisfies Record<string, Action[]>;
export type Route = keyof typeof routes;

const ARROWS: Record<string, string> = { "1,0": "ArrowRight", "0,1": "ArrowDown", "-1,0": "ArrowLeft", "0,-1": "ArrowUp" };

/** The key that makes a player do an action, for checks that play like one. */
export function keyFor(action: Action, hero: Readonly<{ gx: number; gy: number }>): string {
  switch (action.type) {
    case "walk": return ARROWS[`${action.gx - hero.gx},${action.gy - hero.gy}`];
    case "equip": return action.item === "sword" ? "1" : "2";
    case "attack": return "a";
    case "steal": return "e";
    case "smash": return "x";
    case "leave": return "g";
    case "wait": return "Space";
  }
}
