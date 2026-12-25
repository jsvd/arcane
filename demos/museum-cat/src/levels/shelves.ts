import type { LevelSource } from "./types.ts";

/**
 * Level 2. New ideas: the high road, and calling a guard away with a noise.
 *
 * The guard loves the vase in the right corner and never takes his eyes off it. Only from the shelves can the cat get to
 * it, and there it stands in his light. So he has to go and look at something else: the crash of the other vase, or a
 * meow. While he walks to it on the floor, the cat walks over his head: stool, case, shelves.
 *
 * The third vase stands behind his back, near the way home, for whoever likes to begin with something easy.
 *
 * What makes it so is held by `levels.test.ts`: he hears every pat from wherever a glimpse of the cat can lead him.
 */
export const shelves: LevelSource = {
  id: "shelves",
  name: "The High Road",
  tip: "He never looks away from that vase. Unless he hears something.",
  map: [
    "############",
    "#..........#",
    "#..........#",
    "#..........#",
    "#..........#",
    "#..........#",
    "#..........#",
    "#..........#",
    "#..........#",
    "############",
  ],
  things: [
    // The high road along the wall at the back.
    { id: "stool", look: "stool", at: [2.3125, 2] },
    { id: "case", look: "case", at: [2, 1] },
    { id: "shelf", look: "shelf", at: [3.5, 1] },
    { id: "shelf-right", look: "shelf", at: [6, 1] },
    { id: "pillar", look: "stand", at: [8.9375, 1], size: [1.0625, 0.875], height: 72 },
    // It makes a niche of the right corner. So nobody can show himself to the guard at his post and get away again.
    { id: "shelf-niche", look: "shelf", at: [7.9375, 2.0625], size: [0.625, 1.9375] },
    // The bait, and cover on the floor.
    { id: "stand", look: "stand", at: [3.4375, 4.4375] },
    { id: "stand-front", look: "stand", tile: [8, 8] },
    { id: "shelf-middle", look: "shelf", at: [5.25, 7.375] },
    { id: "bench", look: "bench", at: [6.75, 5.75] },
    { id: "palm", look: "plant", tile: [10, 7] },
    { id: "palm-door", look: "plant", tile: [1, 6] },
  ],
  vases: [{ id: "vase", on: "stand" }, { id: "darling", on: "pillar" }, { id: "vase-front", on: "stand-front" }],
  cushion: [1, 8],
  door: [1, 5],
  guards: [{ id: "guard", round: [{ at: [9, 2], look: ["north"] }] }],
  pictures: [
    { at: [1, 1], wall: "north", what: "window" },
    { at: [9, 1], wall: "north", what: "window" },
    { at: [1, 2], wall: "west", what: "mouse" },
    { at: [1, 3], wall: "west", what: "fish" },
    { at: [1, 5], wall: "west", what: "door" },
    { at: [1, 7], wall: "west", what: "window" },
  ],
};
