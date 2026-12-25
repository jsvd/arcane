/** Everything that changes while a level is played. Plain data: a save or a recording of it is complete. */
import { CAT } from "./config.ts";
import type { Pace } from "./config.ts";
import { LEVEL_IDS, levelOf, middleOf } from "./level.ts";
import type { Direction, Point } from "./level.ts";
import type { Tile } from "./levels/types.ts";

/** What a noise was, or what a guard goes to look at. `cat` is what he saw himself. */
export const NOISES = ["crash", "scrape", "meow", "steps", "click", "bark"] as const;
export type Noise = (typeof NOISES)[number];
export type Clue = Readonly<{ x: number; y: number; what: Noise | "cat" }>;

export type Spot = Readonly<{ x: number; y: number; z: number }>;
/** A jump is decided when it starts: `lift` is the height of its arc, `ticks` how long it takes, `tick` how much of that is over. */
export type Jump = Readonly<{ from: Spot; to: Spot; lift: number; ticks: number; tick: number }>;

export type Cat = Readonly<{
  x: number;
  y: number;
  /** Height of its paws: the top of what it stands on, or anything in the middle of a jump. */
  z: number;
  dx: number;
  dy: number;
  /** What the player asked for in this tick. The rule that moves the cat uses it up. */
  wish: Readonly<{ dx: number; dy: number; pace: Pace }> | null;
  pace: Pace | "still";
  /** While it is in the air, and it cannot turn back. */
  jump: Jump | null;
  /** Ticks since it last moved or did something. */
  idle: number;
  /** Distance since the last step that made a noise. */
  stride: number;
  /** Ticks until it can use its paw, or its voice, again. */
  paw: number;
  voice: number;
  /** On its cushion with closed eyes. Nobody suspects a sleeping cat. */
  asleep: boolean;
}>;

/**
 * - `round`: walks from stop to stop and looks around there
 * - `listen`: heard something, and turns to it
 * - `nod`: heard something too, but a colleague is nearer and goes. He turns his head, and goes on with his round
 * - `stare`: saw something, and is not sure yet
 * - `search`: goes to where the clue was, and looks around
 * - `fetch`, `carry`: has seen the cat for long enough, comes for it, and takes it to the door
 */
export type Doing = "round" | "listen" | "nod" | "stare" | "search" | "fetch" | "carry";

export type Guard = Readonly<{
  id: string;
  x: number;
  y: number;
  dx: number;
  dy: number;
  doing: Doing;
  /** The next stop of his round. */
  stop: number;
  /** Tiles that he still has to cross to where he is going. */
  path: readonly Tile[];
  /** Directions that he still wants to look in before he goes on, and the ticks left for the first of them. */
  gaze: readonly Direction[];
  wait: number;
  /** How much he has noticed of the cat, from 0 to NOTICE.full. */
  notice: number;
  clue: Clue | null;
}>;

/**
 * - `sleeps`: on its blanket. `stir` says how much it has heard
 * - `wakes`: gets up and stretches
 * - `plays`: runs to the cat and barks
 * - `home`: is tired, or was sent to bed, and trots back to its blanket
 */
export type Dog = Readonly<{
  id: string;
  x: number;
  y: number;
  dx: number;
  dy: number;
  doing: "sleeps" | "wakes" | "plays" | "home";
  stir: number;
  /** Ticks until it is up, or until it barks again. */
  wait: number;
  /** Barks until it is tired. */
  barks: number;
  path: readonly Tile[];
}>;

/** After the fall, x and y are where it lies. */
export type Vase = Readonly<{
  id: string;
  x: number;
  y: number;
  z: number;
  phase: "stands" | "falls" | "broken";
  /** Ticks since it left the stand. */
  fall: number;
  /** The way that it was pushed. */
  dx: number;
  dy: number;
}>;

export type State = Readonly<{
  level: string;
  phase: "playing" | "caught" | "won";
  /** Ticks since the level started, or started again. */
  clock: number;
  /** How often the cat was carried out of this level. */
  tries: number;
  /** Ticks since the level was won or lost. */
  after: number;
  cat: Cat;
  guards: readonly Guard[];
  vases: readonly Vase[];
  /** Whether each light of the level is on, in its order. */
  lights: readonly boolean[];
  dogs: readonly Dog[];
}>;

export function startOf(id: string = LEVEL_IDS[0], tries = 0): State {
  const level = levelOf({ level: id });
  return {
    level: id,
    phase: "playing",
    clock: 0,
    tries,
    after: 0,
    cat: {
      ...level.cushion, z: 0, dx: 1, dy: 0, wish: null, pace: "still", jump: null, idle: CAT.dozeOff, stride: 0, paw: 0, voice: 0, asleep: true,
    },
    guards: level.data.guards.map(({ id, round }): Guard => ({
      id, ...middleOf(round[0].at), ...(level.rounds[id][0].look[0] ?? { dx: 0, dy: 1 }), doing: "round", stop: 0, path: [], gaze: [], wait: 0, notice: 0, clue: null,
    })),
    vases: level.data.vases.map(({ id, on }): Vase => {
      const { area, top } = level.things[on].solid;
      return { id, x: (area.x0 + area.x1) / 2, y: (area.y0 + area.y1) / 2, z: top, phase: "stands", fall: 0, dx: 0, dy: 0 };
    }),
    lights: level.data.lights.map(({ on }) => on),
    dogs: level.data.dogs.map(({ id, at }): Dog => ({ id, ...middleOf(at), dx: Math.SQRT1_2, dy: Math.SQRT1_2, doing: "sleeps", stir: 0, wait: 0, barks: 0, path: [] })),
  };
}

export const distance = (a: Point, b: Point): number => Math.sqrt((a.x - b.x) ** 2 + (a.y - b.y) ** 2);
/** From one point to another with length 1, or `otherwise` if they are the same. */
export function towards(from: Point, to: Point, otherwise: Direction): Direction {
  const far = distance(from, to);
  return far < 1e-6 ? { dx: otherwise.dx, dy: otherwise.dy } : { dx: (to.x - from.x) / far, dy: (to.y - from.y) / far };
}
