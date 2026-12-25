import type { LevelSource } from "./types.ts";

/**
 * Level 1. New idea: push a vase, and be back in bed before anyone comes.
 *
 * One vase stands near the bed, behind two palms, and one in the far corner. One guard walks around the stone in the
 * middle and past the far vase. The stones and the palms give cover on both ways: at the back, or in front.
 */
export const firstVase: LevelSource = {
  id: "first-vase",
  name: "First Night",
  tip: "Push both vases down. Then go back to bed.",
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
    { id: "stand", look: "stand", tile: [8, 3] },
    { id: "stand-front", look: "stand", tile: [7, 8] },
    { id: "stone", look: "stone", at: [6.125, 4] },
    { id: "stone-back", look: "stone", at: [2.5, 2.125], size: [2, 0.75] },
    { id: "bench", look: "bench", at: [2.25, 5.25] },
    { id: "bench-front", look: "bench", at: [8.25, 7.25] },
    // Nobody sees from the lane into the corner with the bed.
    { id: "palm-bed", look: "plant", tile: [3, 7] },
    { id: "palm", look: "plant", tile: [5, 8] },
    { id: "palm-corner", look: "plant", tile: [10, 1] },
  ],
  vases: [{ id: "vase", on: "stand" }, { id: "vase-front", on: "stand-front" }],
  cushion: [1, 8],
  door: [1, 1],
  guards: [
    {
      id: "guard",
      round: [
        { at: [7, 6], look: ["west"] },
        { at: [5, 6] },
        { at: [5, 2], look: ["west"] },
        { at: [9, 2], look: ["south", "west"] },
        { at: [9, 6], look: ["south"] },
      ],
    },
  ],
  pictures: [
    { at: [1, 1], wall: "north", what: "door" },
    { at: [3, 1], wall: "north", what: "dog" },
    { at: [5, 1], wall: "north", what: "window" },
    { at: [7, 1], wall: "north", what: "cat" },
    { at: [9, 1], wall: "north", what: "mouse" },
    { at: [1, 3], wall: "west", what: "window" },
    { at: [1, 5], wall: "west", what: "fish" },
    { at: [1, 7], wall: "west", what: "window" },
  ],
};
