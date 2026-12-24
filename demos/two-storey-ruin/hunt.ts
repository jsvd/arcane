/**
 * The hunt: a small headless game on the ruin. The hero wants the relic on the upper floor. A ghoul hunts the hero.
 *
 * Three actors move by one set of rules and differ only in what they can do. The hero walks and dares to drop
 * through a hole. The ghoul needs the stairs. The raven flies, and whoever meets it has to go around.
 */
import {
  bodyAt, findSpacePath, legalSteps, spotProblem, stepProblem, supports, surfaceBelow, tileArea, TILE_UNITS as T,
} from "../../runtime/spatial/index.ts";
import type { Mover, Space, Spot, Volume } from "../../runtime/spatial/index.ts";
import { defineGame } from "../../runtime/sim/index.ts";
import { ruin } from "./ruin.ts";

export const MOVERS = {
  hero: { height: 96, uses: ["stairs"], drop: 3 * T },
  ghoul: { height: 112, uses: ["stairs"] },
  raven: { height: 32, width: 32, flies: true },
} satisfies Record<string, Mover>;
type Actor = keyof typeof MOVERS;

export type Hunt = Readonly<Record<Actor, Spot> & { space: Space; phase: "playing" | "escaped" | "caught" }>;

export const RELIC: Spot = { surface: "upper", gx: 0, gy: 0 };

const same = (a: Spot, b: Spot) => a.surface === b.surface && a.gx === b.gx && a.gy === b.gy;
const playing = ({ phase }: Hunt) => phase === "playing" || "The hunt is over";
const spotArgs = { surface: "string", gx: "int", gy: "int" } as const;

/** Everyone else, as obstacles. */
const others = (state: Hunt, ...except: Actor[]): Volume[] => (Object.keys(MOVERS) as Actor[])
  .filter((id) => !except.includes(id))
  .map((id) => ({ id, ...bodyAt(state.space, MOVERS[id], state[id]) }));

/** Why an actor cannot go somewhere, or true. */
const canMove = (state: Hunt, who: Actor, to: Spot): true | string => {
  if (playing(state) !== true) return playing(state);
  return stepProblem(state.space, MOVERS[who], state[who], to, others(state, who)) ?? true;
};

/** The state after a tile of the upper floor broke. A walker on it falls to the floor below. */
function breakTile(state: Hunt, gx: number, gy: number): Hunt {
  const area = tileArea(gx, gy);
  const solids = state.space.solids.map((solid) =>
    solid.id === "upper" ? { ...solid, holes: [...solid.holes ?? [], area] } : solid);
  const next = { ...state, space: { ...state.space, solids } };
  if (!same(state.ghoul, { surface: "upper", gx, gy })) return next;
  const floor = surfaceBelow(solids, area.x0 + T / 2, area.y0 + T / 2, 3 * T)!;
  return { ...next, ghoul: { surface: floor.id, gx, gy } };
}

export const hunt = defineGame({
  id: "ruin-hunt",
  revision: 1,
  turnBased: true,
  events: { fell: { gx: "int", gy: "int" }, caught: {}, escaped: {} },
  setup: (): Hunt => ({
    space: ruin,
    hero: { surface: "ground", gx: 0, gy: 4 },
    ghoul: { surface: "upper", gx: 0, gy: 1 },
    raven: { surface: "ground", gx: 1, gy: 4 },
    phase: "playing",
  }),

  actions: {
    walk: {
      description: "Walk to a tile beside the hero, over stairs or down through a hole",
      args: spotArgs,
      choices: (state) => legalSteps(state.space, MOVERS.hero, state.hero),
      available: (state, to) => canMove(state, "hero", to),
      run: (state, { surface, gx, gy }): Hunt => ({ ...state, hero: { surface, gx, gy } }),
    },
    fly: {
      description: "Send the raven to a tile beside it, or straight up or down",
      args: spotArgs,
      choices: (state) => legalSteps(state.space, MOVERS.raven, state.raven),
      available: (state, to) => canMove(state, "raven", to),
      run: (state, { surface, gx, gy }): Hunt => ({ ...state, raven: { surface, gx, gy } }),
    },
    smash: {
      description: "Break a tile of the upper floor beside the hero",
      args: { gx: "int", gy: "int" },
      choices: ({ hero }) => [[1, 0], [0, 1], [-1, 0], [0, -1]].map(([dx, dy]) => ({ gx: hero.gx + dx, gy: hero.gy + dy })),
      available(state, { gx, gy }) {
        if (playing(state) !== true) return playing(state);
        if (state.hero.surface !== "upper") return "The hero is not on the upper floor";
        if (Math.abs(gx - state.hero.gx) + Math.abs(gy - state.hero.gy) !== 1) return "That tile is out of reach";
        if (gx === RELIC.gx && gy === RELIC.gy) return "The relic lies there";
        const upper = state.space.solids.find(({ id }) => id === "upper")!;
        if (!supports(upper, tileArea(gx, gy))) return "There is no floor left";
        const next = breakTile(state, gx, gy);
        return spotProblem(next.space, MOVERS.ghoul, next.ghoul, others(next, "ghoul")) ?? true;
      },
      run(state, { gx, gy }, ctx): Hunt {
        const next = breakTile(state, gx, gy);
        if (next.ghoul !== state.ghoul) ctx.emit("fell", { gx, gy });
        return next;
      },
    },
    wait: { description: "Let a turn pass", available: playing, run: (state): Hunt => ({ ...state }) },
  },

  systems: [
    {
      id: "relic",
      run(state, ctx): Hunt {
        if (state.phase !== "playing" || !same(state.hero, RELIC)) return state;
        ctx.emit("escaped");
        return { ...state, phase: "escaped" };
      },
    },
    {
      id: "ghoul",
      after: ["relic"],
      run(state, ctx): Hunt {
        if (state.phase !== "playing") return state;
        // The path is worked out anew each turn, so nothing can be out of date.
        const { path } = findSpacePath(state.space, MOVERS.ghoul, state.ghoul, state.hero, { obstacles: others(state, "ghoul", "hero") });
        const ghoul = path[1] ?? state.ghoul;
        if (!same(ghoul, state.hero)) return { ...state, ghoul };
        ctx.emit("caught");
        return { ...state, ghoul, phase: "caught" };
      },
    },
  ],

  invariants: [
    {
      id: "hunt.everyone-fits", revision: 1, description: "Each actor is where its own rules allow it to be",
      when: ({ phase }) => phase !== "caught",
      state(state) {
        for (const id of Object.keys(MOVERS) as Actor[]) {
          const problem = spotProblem(state.space, MOVERS[id], state[id], others(state, id));
          if (problem) return `${id}: ${problem}`;
        }
        return true;
      },
    },
  ],
});
