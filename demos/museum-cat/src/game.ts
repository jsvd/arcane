/**
 * The Museum Cat: what a player can do, what happens each tick, and what must always hold.
 *
 * Keys, gamepad, phone, tests and agents all play through `step` on this. The rules are in `cat.ts` and `guard.ts`.
 * Nothing here draws or sounds: the screen reads the state and the events.
 */
import { defineGame } from "../../../runtime/sim/index.ts";
import type { RuleContext } from "../../../runtime/sim/index.ts";
import { topAt } from "./footing.ts";
import { startJump } from "./jump.ts";
import { dropVases, lampInReach, meow, moveCat, onCushion, pat, vaseInReach, wishToWalk } from "./cat.ts";
import { NOTICE, PACES, TICK_RATE } from "./config.ts";
import type { Pace } from "./config.ts";
import { moveDogs, stirDogs } from "./dog.ts";
import { fetchCat, hear, moveGuards } from "./guard.ts";
import { LEVEL_IDS, levelOf } from "./level.ts";
import { NOISES, startOf } from "./state.ts";
import type { State } from "./state.ts";

const events = {
  /** Something that can be heard as far as `reach`. The picture shows it as a ring of that size. */
  noise: { what: NOISES, x: "number", y: "number", reach: "number" },
  heard: { guard: "string", what: NOISES },
  spotted: { guard: "string" },
  /** Where it will land, and that it has. */
  jumped: { x: "number", y: "number", z: "number" },
  landed: { x: "number", y: "number", z: "number" },
  patted: { vase: "string", x: "number", y: "number" },
  fell: { vase: "string" },
  /** A light, by the cat or by a guard. */
  switched: { light: "string", on: "boolean" },
  woke: { dog: "string" },
  broke: { vase: "string", x: "number", y: "number", z: "number" },
  dozed: {},
  won: { ticks: "int" },
  caught: { guard: "string", why: ["seen", "touched"] },
  lifted: { guard: "string" },
  restarted: { tries: "int" },
  entered: { level: "string" },
} as const;

export type Context = RuleContext<typeof events>;

/** The level after this one. Null after the last. */
export const nextLevel = ({ level }: { readonly level: string }): string | null => LEVEL_IDS[LEVEL_IDS.indexOf(level) + 1] ?? null;

const whilePlaying = ({ phase }: State): true | string => phase === "playing" || `The level is ${phase === "won" ? "won" : "lost"}`;

/** Won when all vases lie on the floor and the cat is back. It falls asleep at once, as if nothing had happened. */
function checkWon(state: State, ctx: Context): State {
  if (state.phase !== "playing" || state.vases.some(({ phase }) => phase !== "broken")) return state;
  const level = levelOf(state);
  if (!onCushion(level, state.cat)) return state;
  ctx.emit("won", { ticks: state.clock });
  return { ...state, phase: "won", after: 0, cat: { ...state.cat, ...level.cushion, pace: "still", asleep: true } };
}

export const game = defineGame({
  id: "museum-cat",
  revision: 3,
  tickRate: TICK_RATE,
  events,
  setup: (_rng, options?: { level?: string }): State => startOf(options?.level),

  actions: {
    walk: {
      description: "Walk for one tick, x and y from -100 to 100 along the grid. Sneaking is slow and silent",
      args: { x: "int", y: "int", pace: Object.keys(PACES) as Pace[] },
      choices: () => [-1, 0, 1].flatMap((x) => [-1, 0, 1].flatMap((y) =>
        x === 0 && y === 0 ? [] : (Object.keys(PACES) as Pace[]).map((pace) => ({ x, y, pace })))),
      available: whilePlaying,
      run: (state, { x, y, pace }): State => wishToWalk(state, x, y, pace),
    },
    paw: {
      description: "Pat the vase in reach, and a few pats push it from its stand. Or the lamp in reach, and it goes off or on",
      available: (state) => {
        if (state.phase !== "playing") return whilePlaying(state);
        if (state.cat.paw > 0) return "The paw is still out";
        return vaseInReach(state) !== null || lampInReach(state) >= 0 || "No vase and no lamp is in reach";
      },
      run: (state, _args, ctx): State => pat(state, ctx),
    },
    jump: {
      description: "Jump to the place that the cat looks at: up, down or over a gap. Without such a place it only hops",
      available: (state) => state.phase !== "playing" ? whilePlaying(state) : state.cat.jump === null || "It is in the air",
      run: (state, _args, ctx): State => startJump(state, ctx),
    },
    meow: {
      description: "Meow, so that guards who hear it come to look",
      available: (state) => state.phase !== "playing" ? whilePlaying(state) : state.cat.voice === 0 || "It has just meowed",
      run: (state, _args, ctx): State => meow(state, ctx),
    },
    again: {
      description: "Start the level again when it is over",
      available: ({ phase }) => phase !== "playing" || "The level is not over",
      run: ({ level, phase, tries }): State => startOf(level, phase === "caught" ? tries + 1 : 0),
    },
    enter: {
      description: "Go to a level and start it, whatever is going on in this one",
      args: { level: [...LEVEL_IDS] },
      // A player goes on after a win. Tools and a list of levels may go anywhere.
      choices: (state) => { const level = nextLevel(state); return state.phase === "won" && level ? [{ level }] : []; },
      run: (_state, { level }, ctx): State => { ctx.emit("entered", { level }); return startOf(level); },
    },
  },

  systems: [
    { id: "cat", run: (state, ctx): State => moveCat(state, ctx) },
    { id: "vases", after: ["cat"], run: (state, ctx): State => dropVases(state, ctx) },
    { id: "won", after: ["vases"], run: (state, ctx): State => checkWon(state, ctx) },
    { id: "guards", after: ["won"], run: (state, ctx): State => moveGuards(state, ctx) },
    { id: "dogs", after: ["guards"], run: (state, ctx): State => moveDogs(state, ctx) },
    { id: "fetch", after: ["dogs"], run: (state, ctx): State => fetchCat(state, ctx) },
    {
      id: "clock",
      after: ["fetch"],
      run: (state, ctx): State => {
        if (state.phase === "playing") return { ...state, clock: state.clock + 1 };
        if (state.phase === "won") return { ...state, after: state.after + 1 };
        if (!state.guards.some(({ doing, wait }) => doing === "carry" && wait <= 0)) return { ...state, after: state.after + 1 };
        ctx.emit("restarted", { tries: state.tries + 1 });
        return startOf(state.level, state.tries + 1);
      },
    },
  ],

  reactions: [
    { id: "dog-ears", on: "noise", run: (state, { what, x, y, reach }): State => stirDogs(state, { what, x, y, reach }) },
    { id: "ears", on: "noise", run: (state, { what, x, y, reach }, ctx): State => hear(state, { what, x, y, reach }, ctx) },
  ],

  invariants: [
    {
      id: "notice-in-range",
      revision: 1,
      description: "What a guard has noticed is between nothing and everything",
      state: ({ guards }) => guards.every(({ notice }) => notice >= 0 && notice <= NOTICE.full) || guards.map(({ notice }) => notice).join(", "),
    },
    {
      id: "nobody-in-a-wall",
      revision: 1,
      description: "The cat, the guards and the dogs are over the floor and not inside of anything",
      state: (state) => {
        const { boxes } = levelOf(state);
        const inside = [{ id: "cat", ...state.cat }, ...[...state.guards, ...state.dogs].map((one) => ({ ...one, z: 0 }))].flatMap(({ id, x, y, z }) =>
          boxes.filter(({ area, bottom, top }) => x > area.x0 && x < area.x1 && y > area.y0 && y < area.y1 && z >= bottom && z < top).map(({ id: solid }) => `${id} is in ${solid}`));
        return inside.length === 0 || inside.join(", ");
      },
    },
    {
      id: "cat-on-something",
      revision: 1,
      description: "The cat is in the air only while it jumps",
      state: (state) => {
        const { x, y, z, jump } = state.cat;
        const top = topAt(levelOf(state), x, y, z);
        return jump !== null || z === top || `it is at ${z} over ${top}`;
      },
    },
    {
      id: "asleep-only-on-cushion",
      revision: 1,
      description: "The cat sleeps only on its cushion",
      state: (state) => !state.cat.asleep || state.phase === "caught" || onCushion(levelOf(state), state.cat) || "it sleeps on the floor",
    },
    {
      id: "warned-before-caught",
      revision: 1,
      description: "Nobody is caught by sight before the guard has stared at the cat for a while",
      when: ({ events }) => events.some((event) => event.type === "caught" && event.why === "seen"),
      step: ({ before }) => before.guards.some(({ notice }) => notice >= NOTICE.sure) || "no guard was sure in the tick before",
    },
  ],
});
