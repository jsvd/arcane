import type { LevelSource } from "./types.ts";

/**
 * New idea: a dog that sleeps in the only doorway. And all that came before: the high road, a lamp, two guards.
 *
 * The dog hears only what is close to it, but there it hears every step that is not sneaked. Once awake it wants to play,
 * runs to the cat and barks, and barking calls the guards. The third vase stands beside its blanket.
 */
export const sleepingDog: LevelSource = {
  id: "sleeping-dog",
  name: "Sleeping Dog",
  tip: "Sneak past the dog. It wants to play, and that is loud.",
  map: [
    "###############",
    "#......#......#",
    "#......#......#",
    "#......#......#",
    "#.............#",
    "#.............#",
    "#......#......#",
    "#......#......#",
    "#......#......#",
    "###############",
  ],
  things: [
    // The room with the bed.
    { id: "stand-left", look: "stand", tile: [3, 1] },
    { id: "stone", look: "stone", at: [3.125, 4] },
    { id: "bench", look: "bench", at: [3.75, 8.25] },
    { id: "palm", look: "plant", tile: [6, 1] },
    // The room behind the dog. The high road goes along its wall.
    { id: "stool", look: "stool", tile: [8, 2] },
    { id: "case", look: "case", at: [8, 1] },
    { id: "shelf", look: "shelf", at: [9.25, 1] },
    { id: "pillar", look: "stand", at: [11.75, 1], size: [1.0625, 0.875], height: 72 },
    { id: "stand-dog", look: "stand", tile: [8, 6] },
    { id: "stone-right", look: "stone", at: [10.125, 4.25] },
    { id: "lamp", look: "lamp", tile: [13, 8] },
    { id: "bench-right", look: "bench", at: [10.25, 8.375] },
    { id: "palm-right", look: "plant", tile: [13, 5] },
  ],
  vases: [{ id: "vase-left", on: "stand-left" }, { id: "vase-high", on: "pillar" }, { id: "vase-dog", on: "stand-dog" }],
  lights: [{ id: "right-light", at: [8, 1], size: [6, 8], on: true, lamp: "lamp" }],
  cushion: [1, 8],
  door: [1, 1],
  dogs: [{ id: "dog", at: [7, 4] }],
  guards: [
    { id: "guard", round: [{ at: [5, 2], look: ["west"] }, { at: [5, 7], look: ["west"] }, { at: [2, 7] }, { at: [2, 3], look: ["north", "west"] }] },
    { id: "colleague", round: [{ at: [12, 3] }, { at: [12, 7], look: ["west"] }, { at: [9, 7] }, { at: [9, 3] }] },
  ],
  pictures: [
    { at: [1, 1], wall: "north", what: "door" },
    { at: [4, 1], wall: "north", what: "dog" },
    { at: [5, 1], wall: "north", what: "window" },
    { at: [13, 1], wall: "north", what: "window" },
    { at: [1, 3], wall: "west", what: "mouse" },
    { at: [1, 5], wall: "west", what: "window" },
    { at: [1, 7], wall: "west", what: "fish" },
  ],
};
