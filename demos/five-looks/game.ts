/**
 * One room, one hero. Open the chest, take the key to the stairs, and stay alive.
 *
 * This file knows nothing of drawing. Each look in `looks/` shows the same state and the same events in its own way.
 */
import { defineGame } from "../../runtime/sim/index.ts";
import type { EventOf, RuleContext } from "../../runtime/sim/index.ts";

export const DIRECTIONS = ["up", "right", "down", "left"] as const;
export type Direction = (typeof DIRECTIONS)[number];
export type Cell = Readonly<{ x: number; y: number }>;
export const STEP: Readonly<Record<Direction, Cell>> = { up: { x: 0, y: -1 }, right: { x: 1, y: 0 }, down: { x: 0, y: 1 }, left: { x: -1, y: 0 } };

/** The room, in tiles. There is a wall around it that is not on the map. */
export const WIDE = 7;
export const HIGH = 9;
export const MAX_HP = 6;
const POTION = 3;

/**
 * # wall, ~ water, @ hero, h hunter, s shooter, ! potion, / sword, c chest, l lamp, > stairs.
 * Nobody walks on water, but shots fly over it.
 */
export const ROOMS: readonly (readonly string[])[] = [
  [
    "c..#.>.",
    ".#..#..",
    "s......",
    "##.~~.#",
    "...~~.h",
    ".#.l...",
    ".#...#.",
    "!..#..s",
    "..@#./.",
  ],
  [
    ".>.#..c",
    "...s.#.",
    "#....#.",
    "/#.~...",
    "...~~#.",
    ".l.~~..",
    ".#...#h",
    "...#..s",
    "!#...@.",
  ],
  [
    "/.#.s.>",
    ".......",
    ".#~~#.#",
    "h.~~..!",
    "..~l...",
    "#...#..",
    "s....#.",
    ".#.#...",
    ".@.#.c.",
  ],
];

export type Foe = Readonly<Cell & {
  id: number;
  kind: "hunter" | "shooter";
  hp: number;
  /** What it does next turn if nothing stops it: a hunter strikes one tile, a shooter everything on the line that way. */
  aim: Direction | null;
}>;
export type State = Readonly<{
  room: number;
  tiles: readonly string[];
  hero: Cell & Readonly<{ hp: number; sword: boolean; key: boolean }>;
  foes: readonly Foe[];
  potion: Cell | null;
  sword: Cell | null;
  chest: Cell & Readonly<{ open: boolean }>;
  /** Out of its light, foes see no further than two tiles. */
  lamp: Cell & Readonly<{ lit: boolean }>;
  stairs: Cell;
  outcome: "playing" | "won" | "lost";
}>;

/** In events the hero is 0, and foes have their `id` from 1 on. */
export const HERO = 0;
const events = {
  moved: { id: "int", x: "int", y: "int" },
  struck: { id: "int", x: "int", y: "int", direction: DIRECTIONS },
  /** A shot flew as far as x, y. */
  shot: { id: "int", x: "int", y: "int", direction: DIRECTIONS },
  hurt: { id: "int", amount: "int" },
  died: { id: "int" },
  aimed: { id: "int", direction: DIRECTIONS },
  took: { item: ["potion", "sword", "key"] },
  lamp: { lit: "boolean" },
  won: {},
  lost: {},
} as const;
type Ctx = RuleContext<typeof events>;

const same = (a: Cell | null, b: Cell): boolean => a !== null && a.x === b.x && a.y === b.y;
const next = ({ x, y }: Cell, direction: Direction): Cell => ({ x: x + STEP[direction].x, y: y + STEP[direction].y });
const distance = (a: Cell, b: Cell): number => Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
const tileAt = ({ tiles }: State, { x, y }: Cell): string => tiles[y]?.[x] ?? "#";
/** What stands in the way of a shot, and of everybody who walks. */
const isThing = (state: State, cell: Cell): boolean =>
  tileAt(state, cell) === "#" || same(state.chest, cell) || same(state.lamp, cell) || state.foes.some((foe) => same(foe, cell));

function setup(room: number): State {
  const map = ROOMS[room];
  const all = (sign: string): Cell[] => map.flatMap((row, y) => [...row].flatMap((char, x) => (char === sign ? [{ x, y }] : [])));
  const foes = [...all("h").map((cell) => ({ ...cell, kind: "hunter" as const, hp: 3 })), ...all("s").map((cell) => ({ ...cell, kind: "shooter" as const, hp: 2 }))];
  return {
    room,
    tiles: map.map((row) => row.replace(/[^#~]/g, ".")),
    hero: { ...all("@")[0], hp: MAX_HP, sword: false, key: false },
    foes: foes.map((foe, i) => ({ ...foe, id: i + 1, aim: null })),
    potion: all("!")[0], sword: all("/")[0],
    chest: { ...all("c")[0], open: false },
    lamp: { ...all("l")[0], lit: true },
    stairs: all(">")[0],
    outcome: "playing",
  };
}

/** Why the hero cannot go or act that way, or true. */
function canGo(state: State, direction: Direction): true | string {
  if (state.outcome !== "playing") return "The game is over";
  const cell = next(state.hero, direction);
  if (tileAt(state, cell) === "#") return "A wall is in the way";
  if (tileAt(state, cell) === "~") return "The water is too deep";
  if (same(state.chest, cell) && state.chest.open) return "The chest is empty";
  if (same(state.stairs, cell) && !state.hero.key) return "The stairs are locked. The key is in the chest";
  return true;
}

function act(state: State, direction: Direction, ctx: Ctx): State {
  const { hero } = state;
  const cell = next(hero, direction);
  const foe = state.foes.find((each) => same(each, cell));
  if (foe) {
    const amount = hero.sword ? 2 : 1;
    ctx.emit("struck", { id: HERO, ...cell, direction });
    ctx.emit("hurt", { id: foe.id, amount });
    if (foe.hp <= amount) ctx.emit("died", { id: foe.id });
    return { ...state, foes: state.foes.map((each) => (each === foe ? { ...foe, hp: foe.hp - amount } : each)).filter(({ hp }) => hp > 0) };
  }
  if (same(state.chest, cell)) {
    ctx.emit("struck", { id: HERO, ...cell, direction });
    ctx.emit("took", { item: "key" });
    return { ...state, chest: { ...state.chest, open: true }, hero: { ...hero, key: true } };
  }
  if (same(state.lamp, cell)) {
    ctx.emit("struck", { id: HERO, ...cell, direction });
    ctx.emit("lamp", { lit: !state.lamp.lit });
    return { ...state, lamp: { ...state.lamp, lit: !state.lamp.lit } };
  }
  ctx.emit("moved", { id: HERO, ...cell });
  if (same(state.stairs, cell)) {
    ctx.emit("won");
    return { ...state, hero: { ...hero, ...cell }, outcome: "won" };
  }
  if (same(state.sword, cell)) {
    ctx.emit("took", { item: "sword" });
    return { ...state, sword: null, hero: { ...hero, ...cell, sword: true } };
  }
  if (same(state.potion, cell) && hero.hp < MAX_HP) {
    ctx.emit("took", { item: "potion" });
    return { ...state, potion: null, hero: { ...hero, ...cell, hp: Math.min(MAX_HP, hero.hp + POTION) } };
  }
  return { ...state, hero: { ...hero, ...cell } };
}

function hurtHero(state: State, amount: number, ctx: Ctx): State {
  const hp = Math.max(0, state.hero.hp - amount);
  ctx.emit("hurt", { id: HERO, amount });
  if (hp === 0) {
    ctx.emit("died", { id: HERO });
    ctx.emit("lost");
  }
  return { ...state, hero: { ...state.hero, hp }, outcome: hp === 0 ? "lost" : state.outcome };
}

const withFoe = (state: State, foe: Foe): State => ({ ...state, foes: state.foes.map((each) => (each.id === foe.id ? foe : each)) });
/** How far a foe notices the hero. */
export const sightOf = ({ lamp }: State): number => (lamp.lit ? 6 : 2);

/** Every tile that a shot flies over, up to the first thing in its way. The hero stops it too. */
export function lineOf(state: State, from: Cell, direction: Direction): Cell[] {
  const line: Cell[] = [];
  for (let cell = next(from, direction); !isThing(state, cell); cell = next(cell, direction)) {
    line.push(cell);
    if (same(state.hero, cell)) break;
  }
  return line;
}

/** The first step of a shortest way to the hero, or null. */
function wayTo(state: State, foe: Foe): Direction | null {
  const seen = new Set([`${foe.x},${foe.y}`]);
  let edge: { cell: Cell; first: Direction | null }[] = [{ cell: foe, first: null }];
  while (edge.length) {
    const further: typeof edge = [];
    for (const { cell, first } of edge) {
      for (const direction of DIRECTIONS) {
        const to = next(cell, direction);
        if (same(state.hero, to)) return first ?? direction;
        if (seen.has(`${to.x},${to.y}`) || isThing(state, to) || tileAt(state, to) === "~" || same(state.stairs, to)) continue;
        seen.add(`${to.x},${to.y}`);
        further.push({ cell: to, first: first ?? direction });
      }
    }
    edge = further;
  }
  return null;
}

function foeActs(state: State, foe: Foe, ctx: Ctx): State {
  const { hero } = state;
  if (foe.aim) {
    const direction = foe.aim;
    const rested = withFoe(state, { ...foe, aim: null });
    if (foe.kind === "hunter") {
      const cell = next(foe, direction);
      ctx.emit("struck", { id: foe.id, ...cell, direction });
      return same(hero, cell) ? hurtHero(rested, 2, ctx) : rested;
    }
    const end = lineOf(state, foe, direction).at(-1) ?? foe;
    ctx.emit("shot", { id: foe.id, x: end.x, y: end.y, direction });
    return same(hero, end) ? hurtHero(rested, 1, ctx) : rested;
  }
  const far = distance(foe, hero);
  if (far > sightOf(state)) return state;
  const isAimedAt = (direction: Direction): boolean => (foe.kind === "hunter" ? same(hero, next(foe, direction)) : lineOf(state, foe, direction).some((cell) => same(hero, cell)));
  const direction = DIRECTIONS.find(isAimedAt);
  if (direction) {
    ctx.emit("aimed", { id: foe.id, direction });
    return withFoe(state, { ...foe, aim: direction });
  }
  const way = foe.kind === "hunter" ? wayTo(state, foe) : null;
  if (!way) return state;
  const cell = next(foe, way);
  ctx.emit("moved", { id: foe.id, ...cell });
  return withFoe(state, { ...foe, ...cell });
}

export const game = defineGame({
  id: "five-looks",
  revision: 1,
  turnBased: true,
  events,
  setup: (_rng, { room }: { room: number }): State => setup(((room % ROOMS.length) + ROOMS.length) % ROOMS.length),
  actions: {
    go: {
      description: "Walk one tile, or do something with what is there: hit a foe, open the chest, put the lamp out or light it",
      args: { direction: DIRECTIONS },
      available: (state: State, { direction }) => canGo(state, direction),
      run: (state: State, { direction }, ctx): State => act(state, direction, ctx),
    },
    wait: {
      description: "Stay where you are for a turn",
      available: (state: State) => state.outcome === "playing" || "The game is over",
      run: (state: State): State => state,
    },
  },
  systems: [{
    id: "foes",
    run(state: State, ctx): State {
      let after = state;
      for (const { id } of state.foes) if (after.outcome === "playing") after = foeActs(after, after.foes.find((foe) => foe.id === id)!, ctx);
      return after;
    },
  }],
  invariants: [
    {
      id: "nobody-in-a-wall", revision: 1, description: "Everybody stands on a floor of their own",
      state: (state: State) => {
        const all = [state.hero, ...state.foes, state.lamp, state.chest];
        const taken = new Set(all.map(({ x, y }) => `${x},${y}`));
        return (taken.size === all.length && all.every((cell) => tileAt(state, cell) === ".")) || "Two on one tile, or somebody in a wall";
      },
    },
    { id: "lost-without-hp", revision: 1, description: "The game is lost when HP is 0, and only then", state: ({ hero, outcome }: State) => (hero.hp === 0) === (outcome === "lost") || `${hero.hp} HP and ${outcome}` },
  ],
});
export type Happened = EventOf<typeof game>;
