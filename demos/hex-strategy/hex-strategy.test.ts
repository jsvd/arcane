import { describe, it, assert } from "../../runtime/testing/harness.ts";
import { createWorld, step } from "../../runtime/sim/index.ts";
import { hexStrategy } from "./rules.ts";

const start = createWorld(hexStrategy, { seed: 1 });
const move = (unit: number, q: number, r: number) => ({ type: "move", unit, q, r }) as const;

describe("hex strategy", () => {
  it("ends the turn when both units have moved", () => {
    const one = step(hexStrategy, start, [move(0, 1, 1)]).world;
    assert.deepEqual([one.state.turn, one.state.units[0]], [1, { q: 1, r: 1, movement: 3, team: "player", moved: true }]);
    assert.deepEqual(step(hexStrategy, one, [move(0, 0, 0)]).rejected.map(({ reason }) => reason), ["Unit 0 cannot move now"]);
    const two = step(hexStrategy, one, [move(1, 0, 0)]).world;
    assert.equal(two.state.turn, 2);
    assert.deepEqual(two.state.units.map(({ moved }) => moved), [false, false, false, false]);
  });

  it("refuses enemies, taken cells, cells too far away and staying", () => {
    const { world, rejected } = step(hexStrategy, start, [move(2, -2, 1), move(0, 2, -1), move(0, 0, 4), move(0, 0, 0)]);
    assert.equal(world, start);
    assert.deepEqual(rejected.map(({ reason }) => reason),
      ["Unit 2 cannot move now", "Unit 0 cannot reach 2, -1", "Unit 0 cannot reach 0, 4", "It is already there"]);
  });
});
