// The physics of a game as plain data, which lives in its state. See docs/rfcs/0002-physics-in-the-world.md
export type Point = readonly [x: number, y: number];

/** A box never turns. Use `createBox()` for one that does. */
export type Shape =
  | Readonly<{ type: "circle"; radius: number }>
  | Readonly<{ type: "box"; halfW: number; halfH: number }>
  | Readonly<{ type: "polygon"; points: readonly Point[] }>;

/** What a body is made of. It is shared between ticks, because it does not change when the body moves. */
export type Kind = Readonly<{
  /** `fixed` never moves, `moved` only by its velocity, and `free` by everything. */
  type: "fixed" | "moved" | "free";
  shape: Shape;
  mass: number;
  bounce: number;
  friction: number;
  /** Two bodies collide if each one's `layer` has a bit in common with the other one's `mask`. */
  layer: number;
  mask: number;
}>;

export type Body = Readonly<{
  id: string;
  kind: Kind;
  x: number;
  y: number;
  angle: number;
  vx: number;
  vy: number;
  spin: number;
  /** Seconds for which it has hardly moved. */
  still: number;
  asleep: boolean;
}>;

/** `length` keeps two centers apart. A pin keeps one spot of each body together, given from its center before it turns. */
export type Joint = Readonly<{
  id: string;
  a: string;
  b: string;
  hold: Readonly<{ length: number }> | Readonly<{ pinA: Point; pinB: Point }>;
  /** Without this it is rigid. */
  spring?: Readonly<{ frequency: number; damping: number }>;
}>;

/** Two bodies that pushed each other, from a to b, and a spot where they met. */
export type Contact = Readonly<{
  a: string;
  b: string;
  nx: number;
  ny: number;
  at: Point;
  /** How hard, over the whole tick, as mass times change of speed. Small for a body that rests. */
  push: number;
}>;

/** Pulls or turns a body during a whole tick, whatever its mass. A push downwards is a `y` above 0. */
export type Force = Readonly<{ x?: number; y?: number; turn?: number }>;

/** From its top left corner. */
export type Area = Readonly<{ x: number; y: number; w: number; h: number }>;

/** Where a line met a body, and the direction that its side faces there. */
export type RayHit = Readonly<{ id: string; x: number; y: number; nx: number; ny: number; distance: number }>;

export type Physics = Readonly<{
  gravity: Readonly<{ x: number; y: number }>;
  /** Their order decides who is solved first, so it is part of the state. */
  bodies: readonly Body[];
  joints: readonly Joint[];
  /**
   * How hard each pair pushed at the end of the last tick: `[a, b, corner, push, rub, …]`. `a` and `b` are places in `bodies`.
   * The next tick begins with it, which keeps piles still.
   */
  pushes: readonly number[];
}>;
