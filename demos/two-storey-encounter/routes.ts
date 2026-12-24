/** Whole games as lists of actions. The tests, the agent's evidence and scripts/check-two-storey.mjs play the same ones. */
import type { ActionOf } from "../../runtime/sim/index.ts";
import type { encounter } from "./encounter.ts";

export type Action = ActionOf<typeof encounter>;

const walk = (surface: string, ...tiles: [gx: number, gy: number][]): Action[] => tiles.map(([gx, gy]) => ({ type: "walk", surface, gx, gy }));
const attack: Action = { type: "attack", target: "guard" };
const swat: Action = { type: "attack", target: "bat" };

/** Up the stairs at the north wall, where the guard waits at the end. */
const climb = [...walk("stairs.1", [1, 0]), ...walk("stairs.2", [2, 0]), ...walk("stairs.3", [3, 0]), ...walk("upper", [4, 0])];
const upstairs = [...walk("ground", [0, 3], [0, 2], [0, 1], [0, 0]), ...climb];
/** Over the broken terrace to the gate. The bat has come over the dead guard and is in the way. */
const out: Action[] = [swat, ...walk("upper", [4, 1], [4, 2]), ...walk("ground", [4, 3], [4, 4], [3, 4], [2, 4]), { type: "leave" }];

export const routes = {
  /** Kill the guard, take the key from the floor and drop through the hole to the gate. */
  fight: [...upstairs, attack, attack, attack, ...out],
  /** The same fight with the shield on the arm as well. */
  shield: [{ type: "equip", item: "shield" }, ...upstairs, attack, attack, attack, ...out],
  /** Lure the guard down and up again, break the floor under it and take the key while it is dazed. The shield is for the bat. Nobody is hurt. */
  trick: [
    ...upstairs.slice(0, -1), { type: "equip", item: "shield" }, { type: "wait" }, ...walk("stairs.2", [2, 0]), ...walk("stairs.1", [1, 0]),
    ...walk("ground", [1, 1], [1, 2], [1, 3], [1, 2], [0, 2], [0, 1], [0, 0]), ...climb,
    ...walk("upper", [4, 1], [3, 1], [2, 1]), { type: "smash" },
    ...walk("upper", [2, 2], [3, 2]), { type: "wait" }, ...walk("ground", [3, 3], [3, 2]),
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
    case "attack": return action.target === "guard" ? "a" : "b";
    case "steal": return "e";
    case "smash": return "x";
    case "leave": return "g";
    case "wait": return "Space";
  }
}
