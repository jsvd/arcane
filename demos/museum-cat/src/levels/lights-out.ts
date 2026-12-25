import type { LevelSource } from "./types.ts";

/**
 * New idea: a lamp that the cat can switch off.
 *
 * The hall behind the shelves is bright, and there is nothing to hide behind. In the dark the guard sees only two tiles
 * far. He comes to the lamp at the lower end of the shelves to switch it on again, and the cat goes around the upper end.
 */
export const lightsOut: LevelSource = {
  id: "lights-out",
  name: "Lights Out",
  tip: "In the dark he sees only two tiles far. And you can reach the lamp.",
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
    // The shelves between the two halves, with a way around both ends.
    { id: "shelf-upper", look: "shelf", at: [6, 2], size: [0.75, 2.5] },
    { id: "shelf-lower", look: "shelf", at: [6, 4.5], size: [0.75, 2.5] },
    { id: "lamp", look: "lamp", tile: [6, 7] },
    // The bright hall.
    { id: "stand-upper", look: "stand", tile: [11, 2] },
    { id: "stand-lower", look: "stand", tile: [11, 7] },
    { id: "stand-middle", look: "stand", tile: [10, 4] },
    // The dark half.
    { id: "stone", look: "stone", at: [3.125, 2.5] },
    { id: "bench", look: "bench", at: [2.75, 6.25] },
    { id: "palm", look: "plant", tile: [1, 6] },
  ],
  vases: [{ id: "vase-upper", on: "stand-upper" }, { id: "vase-lower", on: "stand-lower" }, { id: "vase-middle", on: "stand-middle" }],
  lights: [{ id: "hall-light", at: [6, 1], size: [7, 8], on: true, lamp: "lamp" }],
  cushion: [1, 8],
  door: [1, 2],
  guards: [
    {
      id: "guard",
      round: [
        { at: [8, 3], look: ["east", "south"] },
        { at: [8, 6], look: ["east", "north"] },
      ],
    },
  ],
  pictures: [
    { at: [2, 1], wall: "north", what: "window" },
    { at: [4, 1], wall: "north", what: "cat" },
    { at: [8, 1], wall: "north", what: "dog" },
    { at: [10, 1], wall: "north", what: "fish" },
    { at: [12, 1], wall: "north", what: "mouse" },
    { at: [1, 2], wall: "west", what: "door" },
    { at: [1, 4], wall: "west", what: "window" },
    { at: [1, 7], wall: "west", what: "window" },
  ],
};
