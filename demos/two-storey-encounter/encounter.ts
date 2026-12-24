/**
 * The gatehouse: a small game on two floors. The gate is locked, and the guard upstairs has the key.
 *
 * There are two ways out. Fight the guard for the key, or break the floor under it and take the key while it is dazed.
 * README.md lists what each revision of these rules changed.
 */
import {
  bodyAt, checkLine, findSpacePath, legalSteps, spotProblem, stepProblem, supports, surfaceBelow, tileArea, TILE_UNITS as T,
} from "../../runtime/spatial/index.ts";
import type { LineCheck, Mover, Point3, Space, Spot, Volume } from "../../runtime/spatial/index.ts";
import { defineGame } from "../../runtime/sim/index.ts";
import type { RuleContext } from "../../runtime/sim/index.ts";
import { gatehouse } from "./level.ts";

/** Both walk. Only the hero dares to drop through a hole. */
export const MOVERS = {
  hero: { height: 96, uses: ["stairs"], drop: 3 * T },
  guard: { height: 112, uses: ["stairs"] },
} satisfies Record<string, Mover>;
export type Actor = keyof typeof MOVERS;

export const HERO_HP = 6;
export const GUARD_HP = 6;
const GUARD_DAMAGE = 2;
/** Turns that the guard needs to get up after a fall. */
const DAZED = 8;

const { space, places } = gatehouse;

/** Where each thing is worn. The sword and the shield do not get in each other's way. */
const SLOTS = { sword: "hand", shield: "arm" } as const;
export type Item = keyof typeof SLOTS;

export type Encounter = Readonly<{
  /** The building as it is now. A broken tile is a hole in it. */
  space: Space;
  hero: Readonly<{ at: Spot; hp: number; equipment: Readonly<{ hand: "sword" | null; arm: "shield" | null }> }>;
  /** `seen` is where the guard last saw the hero. It goes there, and then back to its post. */
  guard: Readonly<{ at: Spot; hp: number; dazed: number; seen: Spot | null }>;
  /** There is one key. Someone has it, or it lies somewhere. */
  key: "hero" | "guard" | Spot;
  phase: "playing" | "escaped" | "dead";
}>;

const events = {
  struck: { target: ["hero", "guard"], damage: "int" },
  fell: { gx: "int", gy: "int" },
  died: { who: ["hero", "guard"] },
  took: { who: ["hero", "guard"] },
  escaped: {},
} as const;
type Context = RuleContext<typeof events>;

export const same = (a: Spot, b: Spot): boolean => a.surface === b.surface && a.gx === b.gx && a.gy === b.gy;
const playing = ({ phase }: Encounter): true | string => phase === "playing" || "The game is over";

/** What a hit of the hero does. */
export const attackOf = ({ hero }: Encounter): number => hero.equipment.hand === "sword" ? 2 : 1;
/** What the hero's equipment takes off a hit. */
export const blockOf = ({ hero }: Encounter): number => hero.equipment.arm === "shield" ? 1 : 0;

/** Everyone else who stands in the way. The dead do not. */
export const others = (state: Encounter, ...except: Actor[]): Volume[] => (Object.keys(MOVERS) as Actor[])
  .filter((who) => !except.includes(who) && state[who].hp > 0)
  .map((who) => ({ id: who, ...bodyAt(state.space, MOVERS[who], state[who].at) }));

/** Whether two spots are one step of the guard apart, so nobody hits through walls or over a ledge. */
const beside = (state: Encounter): boolean => stepProblem(state.space, MOVERS.guard, state.guard.at, state.hero.at) === null;

/** What is between the guard's eyes and the hero's chest. */
export function sightOf(state: Encounter): LineCheck {
  const at = (spot: Spot, up: number): Point3 => ({
    x: spot.gx * T + T / 2, y: spot.gy * T + T / 2, z: state.space.solids.find(({ id }) => id === spot.surface)!.top + up,
  });
  return checkLine(state.space.solids, at(state.guard.at, 96), at(state.hero.at, 64), "sight");
}

/** The state after the cracked tile broke. Whoever and whatever is on it falls to the floor below. */
function breakTile(state: Encounter): Encounter {
  const { gx, gy } = places.crack;
  const area = tileArea(gx, gy);
  const solids = state.space.solids.map((solid) =>
    solid.id === "upper" ? { ...solid, holes: [...solid.holes ?? [], area] } : solid);
  const below: Spot = { surface: surfaceBelow(solids, area.x0 + T / 2, area.y0 + T / 2, 3 * T)!.id, gx, gy };
  const next = { ...state, space: { ...state.space, solids } };
  const key = typeof state.key === "object" && same(state.key, places.crack) ? below : state.key;
  if (!same(state.guard.at, places.crack)) return { ...next, key };
  return { ...next, key, guard: { ...state.guard, at: below, dazed: DAZED, seen: null } };
}

function strikeGuard(state: Encounter, ctx: Context): Encounter {
  const damage = Math.min(attackOf(state), state.guard.hp);
  const guard = { ...state.guard, hp: state.guard.hp - damage };
  ctx.emit("struck", { target: "guard", damage });
  if (guard.hp > 0) return { ...state, guard };
  ctx.emit("died", { who: "guard" });
  return { ...state, guard: { ...guard, dazed: 0, seen: null }, key: state.key === "guard" ? guard.at : state.key };
}

function strikeHero(state: Encounter, ctx: Context, strength: number): Encounter {
  const damage = Math.min(Math.max(0, strength - blockOf(state)), state.hero.hp);
  const hero = { ...state.hero, hp: state.hero.hp - damage };
  ctx.emit("struck", { target: "hero", damage });
  if (hero.hp > 0) return { ...state, hero };
  ctx.emit("died", { who: "hero" });
  return { ...state, hero, phase: "dead" };
}

export const encounter = defineGame({
  id: "two-storey-encounter",
  revision: 3,
  turnBased: true,
  events,
  setup: (): Encounter => ({
    space,
    hero: { at: places.hero, hp: HERO_HP, equipment: { hand: "sword", arm: null } },
    guard: { at: places.guard, hp: GUARD_HP, dazed: 0, seen: null },
    key: "guard",
    phase: "playing",
  }),

  actions: {
    walk: {
      description: "Walk to a tile beside the hero, over stairs or down through a hole. A key that lies there is picked up",
      args: { surface: "string", gx: "int", gy: "int" },
      choices: (state) => legalSteps(state.space, MOVERS.hero, state.hero.at),
      available(state, to) {
        if (playing(state) !== true) return playing(state);
        const problem = stepProblem(state.space, MOVERS.hero, state.hero.at, to, others(state, "hero"));
        if (problem) return problem;
        // `stepProblem` takes the name of any surface of the same height. Two names for one spot would not be `same`
        const floor = state.space.solids.find(({ id }) => id === to.surface)!;
        return supports(floor, tileArea(to.gx, to.gy)) || `"${to.surface}" is not at (${to.gx}, ${to.gy})`;
      },
      run: (state, { surface, gx, gy }): Encounter => ({ ...state, hero: { ...state.hero, at: { surface, gx, gy } } }),
    },
    equip: {
      description: "Take the sword in hand or the shield on the arm. What is worn already stays",
      args: { item: ["sword", "shield"] },
      available(state, { item }) {
        if (playing(state) !== true) return playing(state);
        return state.hero.equipment[SLOTS[item]] !== item || `The hero wears the ${item} already`;
      },
      run: (state, { item }): Encounter => ({
        ...state, hero: { ...state.hero, equipment: { ...state.hero.equipment, [SLOTS[item]]: item } },
      }),
    },
    attack: {
      description: "Hit an enemy beside the hero",
      args: { target: ["guard"] },
      available(state) {
        if (playing(state) !== true) return playing(state);
        if (state.guard.hp === 0) return "The guard is dead";
        return beside(state) || "The guard is out of reach";
      },
      run: (state, _, ctx) => strikeGuard(state, ctx),
    },
    steal: {
      description: "Take the key from the dazed guard beside the hero",
      available(state) {
        if (playing(state) !== true) return playing(state);
        if (state.key !== "guard") return "The guard does not have the key";
        if (state.guard.dazed === 0) return "The guard is on its feet";
        return beside(state) || "The guard is out of reach";
      },
      run(state, _, ctx): Encounter {
        ctx.emit("took", { who: "hero" });
        return { ...state, key: "hero" };
      },
    },
    smash: {
      description: "Break the cracked tile of the upper floor, from a tile beside it",
      available(state) {
        if (playing(state) !== true) return playing(state);
        const { surface, gx, gy } = state.hero.at;
        if (!supports(state.space.solids.find(({ id }) => id === "upper")!, tileArea(places.crack.gx, places.crack.gy))) {
          return "The cracked tile is broken already";
        }
        if (surface !== "upper" || Math.abs(gx - places.crack.gx) + Math.abs(gy - places.crack.gy) !== 1) return "The cracked tile is out of reach";
        return true;
      },
      run(state, _, ctx): Encounter {
        const next = breakTile(state);
        if (next.guard !== state.guard && next.guard.hp > 0) ctx.emit("fell", { gx: places.crack.gx, gy: places.crack.gy });
        return next;
      },
    },
    leave: {
      description: "Unlock the gate and go",
      available(state) {
        if (playing(state) !== true) return playing(state);
        if (!same(state.hero.at, places.gate)) return "The gate is somewhere else";
        return state.key === "hero" || "The gate is locked, and the hero does not have the key";
      },
      run(state, _, ctx): Encounter {
        ctx.emit("escaped");
        return { ...state, phase: "escaped" };
      },
    },
    wait: { description: "Let a turn pass", available: playing, run: (state): Encounter => ({ ...state }) },
  },

  systems: [
    {
      id: "guard",
      run(state, ctx): Encounter {
        const { guard, hero } = state;
        if (state.phase !== "playing" || guard.hp === 0) return state;
        if (guard.dazed > 0) return { ...state, guard: { ...guard, dazed: guard.dazed - 1 } };
        if (beside(state)) return strikeHero({ ...state, guard: { ...guard, seen: hero.at } }, ctx, GUARD_DAMAGE);
        const seen = sightOf(state).blocker === null ? hero.at : guard.seen;
        const goal = seen ?? places.guard;
        // The path is worked out anew each turn, so nothing can be out of date. Without a way the guard stays.
        const { path } = findSpacePath(state.space, MOVERS.guard, guard.at, goal);
        const at = path[1] && !same(path[1], hero.at) ? path[1] : guard.at;
        return { ...state, guard: { ...guard, at, seen: seen && same(at, seen) ? null : seen } };
      },
    },
    {
      id: "key",
      after: ["guard"],
      run(state, ctx): Encounter {
        const { key } = state;
        if (state.phase !== "playing" || typeof key === "string") return state;
        const who = (["hero", "guard"] as const).find((one) => state[one].hp > 0 && same(state[one].at, key));
        if (!who) return state;
        ctx.emit("took", { who });
        return { ...state, key: who };
      },
    },
  ],

  invariants: [
    {
      id: "encounter.everyone-fits", revision: 1, description: "Everyone alive is where the rules of movement allow it",
      state(state) {
        for (const who of Object.keys(MOVERS) as Actor[]) {
          const problem = state[who].hp > 0 && spotProblem(state.space, MOVERS[who], state[who].at, others(state, who));
          if (problem) return `${who}: ${problem}`;
        }
        return true;
      },
    },
    {
      id: "encounter.key-is-somewhere", revision: 1, description: "The key is with someone alive or lies on a floor",
      when: ({ phase }) => phase !== "dead",
      state({ key, space, ...state }) {
        if (typeof key === "string") return state[key].hp > 0 || `The key is with the dead ${key}`;
        const floor = space.solids.find(({ id }) => id === key.surface);
        return (floor !== undefined && supports(floor, tileArea(key.gx, key.gy))) || "The key lies in the air";
      },
    },
    {
      id: "encounter.gate-needs-key", revision: 1, description: "Nobody leaves without the key, or from anywhere but the gate",
      when: ({ before, after }) => before.phase === "playing" && after.phase === "escaped",
      step: ({ before }) => (before.key === "hero" && same(before.hero.at, places.gate)) || "The hero left without the key",
    },
    {
      id: "encounter.hp-in-bounds", revision: 1, description: "HP stay between 0 and the start, and the hero is dead at 0",
      state({ hero, guard, phase }) {
        if (hero.hp < 0 || hero.hp > HERO_HP || guard.hp < 0 || guard.hp > GUARD_HP) return `Hero ${hero.hp}, guard ${guard.hp}`;
        return (hero.hp === 0) === (phase === "dead") || `The hero has ${hero.hp} HP and the phase is ${phase}`;
      },
    },
  ],
});
