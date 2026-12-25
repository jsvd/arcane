/** Wrong data gives a message that somebody can use who does not know the code. */
import { assert, describe, it } from "../../../../runtime/testing/index.ts";
import { buildLevel } from "../level.ts";
import { complete, problemsIn } from "./complete.ts";
import { sleepingDog } from "./sleeping-dog.ts";
import type { LevelSource } from "./types.ts";

const small: LevelSource = {
  id: "small",
  map: ["########", "#......#", "#......#", "#......#", "#......#", "########"],
  things: [{ id: "stand", look: "stand", tile: [5, 2] }, { id: "lamp", look: "lamp", tile: [3, 1] }],
  vases: [{ id: "vase", on: "stand" }],
  cushion: [1, 4],
  door: [1, 1],
  guards: [{ id: "otto", round: [{ at: [3, 3] }] }],
  pictures: [],
};
/** The only thing that is wrong. */
const said = (change: Partial<LevelSource>): string => {
  const problems = problemsIn({ ...small, ...change });
  assert.equal(problems.length, 1, problems.join("\n"));
  return problems[0];
};
const refused = (change: Partial<LevelSource>): string => {
  try { buildLevel(complete({ ...small, ...change })); } catch (error) { return String(error); }
  throw new Error("it was taken");
};

describe("a level that somebody wrote", () => {
  it("gets the usual sizes, and stands in the middle of its tile", () => {
    assert.deepEqual(problemsIn(small), []);
    const { things, lights, dogs } = complete(small);
    assert.deepEqual(things[0], { id: "stand", look: "stand", at: [5.1875, 2.1875], size: [0.625, 0.625], height: 44 });
    assert.deepEqual([lights, dogs], [[], []]);
    buildLevel(complete(small));
  });

  it("is told about its map", () => {
    assert.ok(said({ map: small.map.map((row, y) => (y === 2 ? "#.....#" : row)) }).includes("Row 2 of the map has 7 letters, and row 0 has 8"));
    assert.ok(said({ map: small.map.map((row, y) => (y === 2 ? "#..x...#" : row)) }).includes('"x" in column 3'));
    assert.ok(said({ map: small.map.map((row, y) => (y === 2 ? "......##" : row)) }).includes("open at column 0, row 2"));
  });

  it("is told which word was meant", () => {
    assert.ok(said({ vases: [{ id: "vase", on: "stnad" }] }).includes('Did you mean "stand"?'));
    assert.ok(said({ things: [...small.things, { id: "box", look: "shelv" as "shelf", tile: [2, 2] }] }).includes('Did you mean "shelf"?'));
    assert.ok(said({ lights: [{ id: "light", at: [1, 1], size: [3, 3], on: true, lamp: "lmap" }] }).includes('Did you mean "lamp"?'));
    assert.ok(said({ guards: [{ id: "otto", round: [{ at: [3, 3], look: ["nort" as "north"] }] }] }).includes('Did you mean "north"?'));
  });

  it("is told which places are free", () => {
    const text = said({ guards: [{ id: "otto", round: [{ at: [3, 3] }, { at: [5, 2] }] }] });
    assert.ok(text.includes('Stop 2 of the guard "otto" is at column 5, row 2, but "stand" stands there') && text.includes("[4, 2]"), text);
    assert.ok(said({ dogs: [{ id: "dog", at: [0, 3] }] }).includes("there is a wall"));
    assert.ok(said({ cushion: [1.5, 4] }).includes("whole tile"));
  });

  it("is told what stands in what, what hangs in the air, and what is there twice", () => {
    assert.ok(said({ things: [...small.things, { id: "case", look: "case", at: [4.5, 2] }] }).includes('"case" and "stand" stand in each other'));
    assert.ok(said({ things: [...small.things, { id: "case", look: "case", at: [6.5, 3] }] }).includes('"case" stands in the wall at column 7, row 3'));
    assert.ok(said({ pictures: [{ at: [3, 3], wall: "north", what: "dog" }] }).includes("hangs in the air"));
    assert.ok(said({ vases: [{ id: "stand", on: "stand" }] }).includes("there twice"));
    assert.ok(said({ vases: [{ id: "vase", on: "lamp" }] }).includes("not flat"));
  });

  it("is refused with all of it at once, and with the name of the file", () => {
    const text = refused({ vases: [{ id: "vase", on: "nothing" }], cushion: [0, 0] });
    assert.ok(text.includes("src/levels/small.ts") && text.split("\n- ").length === 3, text);
  });

  it("is refused if a vase is too high for the cat, or a guard cannot get to a stop", () => {
    assert.ok(refused({ things: [{ id: "stand", look: "case", tile: [4, 2], size: [1, 0.75] }] }).includes("put a stool or a case beside it"));
    const wall = ["########", "#...#..#", "#...#..#", "#...#..#", "#...#..#", "########"];
    assert.ok(refused({ map: wall, guards: [{ id: "otto", round: [{ at: [3, 3] }, { at: [6, 4] }] }] }).includes("A guard is 0.625 tiles wide"));
  });

  it("has nothing wrong with it if it is one of ours", () => assert.deepEqual(problemsIn(sleepingDog), []));
});
