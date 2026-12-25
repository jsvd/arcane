/**
 * The Museum Cat: every number to tune, and the words that rules, drawing and tools share.
 *
 * Lengths are units of space: 64 to a tile, along x, y and z alike. x runs to the lower right of the screen, y to the
 * lower left, z up. Times are ticks, 60 to a second. This file imports nothing, so that the tools can read it in Node.
 */

/** Units in one tile. The same as TILE_UNITS of the engine. */
export const T = 64;
export const TICK_RATE = 60;
/** How space is drawn: pixels at zoom 1. tileZ fits an eye 30 degrees above the floor, as the pictures in assets are made. */
export const VIEW = { tileW: 64, tileH: 32, tileZ: 40 };

// --- The cat ---

/** How the cat gets about, and how far its paws are heard. Another pace is another line here. */
export const PACES = {
  sneak: { speed: 92, heard: 0 },
  walk: { speed: 156, heard: 1.9 * T },
} as const;
export type Pace = keyof typeof PACES;

export const CAT = {
  /** Half the width of its body, and its height. */
  half: 12,
  height: 30,
  /** This near to a corner, it slips around it. */
  slip: 11,
  /** The point that a guard has to see. */
  middle: 16,
  /** Distance between two steps that make a noise. */
  stride: 58,
  /** On the cushion, it falls asleep after standing still for so long. */
  dozeOff: 26,
};

export const JUMP = {
  /** The highest step up that it jumps, and the furthest jump, from its middle to where it lands. Down it jumps from any height. */
  climb: 52,
  reach: 88,
  /** On top of a thing its middle stays so far from the edge. It never falls by accident. */
  edge: 6,
  /** Ticks for the shortest jump, and more for each unit of the way. */
  ticks: 14,
  slower: 0.13,
  /** The arc is at least so high, and a jump that leads nowhere is only this hop. */
  lift: 10,
  /** Who jumps deeper than this in one go is heard so far away. A step on the way down makes it silent. */
  loud: 60,
  heard: 2.75 * T,
};

export const PAW = {
  /** From the middle of the cat to the edge of the stand. If it is on top beside the vase: to the vase. */
  reach: 30,
  /** The highest thing it gets its paw on, above its feet, and how far below them. */
  height: 56,
  down: 8,
  /** How far one pat moves a vase, and the time between two pats. */
  push: 4.4,
  rest: 24,
  /** A vase that scrapes over its stand. */
  heard: 2 * T,
};

export const MEOW = { heard: 6 * T, rest: 50 };

export const VASE = {
  /** Half its width, and its height: the cat does not walk through it. */
  half: 9,
  height: 34,
  /** Time from the stand to the floor, how far from the edge it lands, and how far the crash is heard. */
  fall: 30,
  lands: 24,
  heard: 12 * T,
};

/** A light that can be switched off, and its lamp. */
export const LIGHT = {
  /** In a room without light a guard sees only so far: what his lantern shows. */
  sight: 2 * T,
  /** The click of the switch, and the time until the cat can pat the lamp again. */
  heard: 6.5 * T,
  rest: 50,
};

/** The cat is on its cushion when it is this near to its middle. */
export const CUSHION_REACH = 24;

// --- The guards ---

export const GUARD = {
  /** What it needs to walk, and the height of its eyes. */
  height: 104,
  width: 40,
  eyes: 92,
  /** Speeds in units a second: on the round, going to look, and coming for the cat. */
  stroll: 52,
  hurry: 86,
  dash: 250,
  /** Degrees a second. */
  turn: 230,
  /** How far the lamp reaches, and the angle from the middle of its light to the edge, in degrees. */
  sight: 3.7 * T,
  cone: 26,
  /** He does not look up much: for each unit that the cat is above the floor, his sight is so many units shorter. */
  sightUp: 1.4,
  /** Two guards on the same round: one waits at his stop until the other is so far away. */
  apart: 6.5 * T,
  /** Closer than this he falls over the cat, unless it is higher than his knees. */
  touch: 28,
  knees: 40,
  /** He stops and listens for so long before he goes to look. */
  listen: 44,
  /** How long he looks in one direction. */
  gaze: 46,
  /** Time from picking up the cat until the level starts again, and how long of it he first holds it up to the player. */
  carry: 180,
  show: 75,
};

// --- The dog ---

export const DOG = {
  /** What it needs to walk. */
  height: 40,
  width: 30,
  /** In its sleep it hears only what is so near, and that however quiet it is. The circle is drawn on the floor. */
  ears: 2.4 * T,
  /** How much each noise in that circle wakes it, from 0 to `full`, and what a silent tick takes away again. */
  full: 1000,
  stirs: { steps: 340, scrape: 340, click: 340, meow: 1000, crash: 1000, bark: 1000 },
  calm: 5,
  /** Who walks into it wakes it. */
  touch: 24,
  /** It stretches first, and then it wants to play: it runs to the cat and barks. After so many barks it is tired. */
  stretch: 50,
  run: 186,
  stroll: 88,
  turn: 420,
  near: 1.1 * T,
  barks: 4,
  pause: 76,
  heard: 7 * T,
};

/** How much a guard has noticed, from 0 to `full`. Then he has the cat. */
export const NOTICE = {
  full: 1000,
  /** From here on he does not only stare, he comes. */
  sure: 480,
  /** He forgets a shorter glimpse and goes on. */
  glimpse: 160,
  /** What a tick in his light adds, right in front of him and at the end of the light, and what a tick without takes. */
  near: 13,
  far: 4,
  fade: 8,
};
