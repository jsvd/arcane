import type { LevelSource } from "./types.ts";

/**
 * New idea: two guards on one round, each behind the back of the other.
 *
 * Whoever follows one of them has the other behind him. The island in the middle is the place to breathe: from its top
 * the cat sees both, and neither sees the cat. A crash calls the nearer one, and the other walks on.
 */
export const twoGuards: LevelSource = {
  id: "two-guards",
  name: "Two Guards",
  tip: "Follow one, and the other is behind you. But nobody looks up.",
  map: [
    "##############",
    "#............#",
    "#............#",
    "#............#",
    "#............#",
    "#............#",
    "#............#",
    "#............#",
    "#............#",
    "##############",
  ],
  things: [
    // The island, with steps on both sides.
    { id: "stool", look: "stool", at: [3.75, 4.5625] },
    { id: "case", look: "case", at: [4.5, 4.5] },
    { id: "shelf", look: "shelf", at: [5.75, 4.5] },
    { id: "case-right", look: "case", at: [8.25, 4.5] },
    { id: "stool-right", look: "stool", at: [9.625, 4.5625] },
    // The vases, and what stands beside them.
    { id: "stand-upper", look: "stand", tile: [5, 1] },
    { id: "stand-lower", look: "stand", tile: [9, 8] },
    { id: "palm-middle", look: "plant", tile: [8, 1] },
    { id: "palm-right", look: "plant", tile: [12, 1] },
    { id: "bench", look: "bench", at: [5.25, 8.25] },
    { id: "palm-corner", look: "plant", tile: [12, 8] },
  ],
  vases: [{ id: "vase-upper", on: "stand-upper" }, { id: "vase-lower", on: "stand-lower" }],
  cushion: [1, 8],
  door: [1, 1],
  guards: [
    { id: "guard", round: [{ at: [2, 2] }, { at: [11, 2] }, { at: [11, 7] }, { at: [2, 7] }] },
    { id: "colleague", round: [{ at: [11, 7] }, { at: [2, 7] }, { at: [2, 2] }, { at: [11, 2] }] },
  ],
  pictures: [
    { at: [1, 1], wall: "north", what: "door" },
    { at: [3, 1], wall: "north", what: "window" },
    { at: [6, 1], wall: "north", what: "dog" },
    { at: [9, 1], wall: "north", what: "mouse" },
    { at: [11, 1], wall: "north", what: "window" },
    { at: [1, 3], wall: "west", what: "fish" },
    { at: [1, 5], wall: "west", what: "window" },
    { at: [1, 7], wall: "west", what: "cat" },
  ],
};
