import { describe, it, assert } from "../testing/harness.ts";
import { createRng } from "../state/rng.ts";
import { findPlacePath } from "./place.ts";
import type { PlaceStep } from "./place.ts";

/** Where a cat is on a row of things, and how it got there. */
type Perch = { x: number; by: "start" | "walk" | "jump" };

/** Walks to a neighbour of the same height for 1, and jumps up or down by one for 3. */
function climb(heights: readonly number[], goal: number) {
  return findPlacePath<Perch>({ x: 0, by: "start" }, {
    key: ({ x }) => x,
    isGoal: ({ x }) => x === goal,
    steps: ({ x }) => [x - 1, x + 1].flatMap((next): PlaceStep<Perch>[] => {
      const rise = Math.abs(heights[next] - heights[x]);
      return rise === 0 ? [{ to: { x: next, by: "walk" }, cost: 1 }] : rise === 1 ? [{ to: { x: next, by: "jump" }, cost: 3 }] : [];
    }),
  });
}

describe("findPlacePath", () => {
  it("finds the way of a body that jumps from the floor over a stool onto a shelf", () => {
    const { found, path, cost } = climb([0, 0, 1, 2], 3);
    assert.deepEqual([found, cost], [true, 7]);
    assert.deepEqual(path, [{ x: 0, by: "start" }, { x: 1, by: "walk" }, { x: 2, by: "jump" }, { x: 3, by: "jump" }]);
  });

  it("says that there is no way without the stool", () => {
    assert.deepEqual(climb([0, 0, 0, 2], 3), { found: false, truncated: false, path: [], cost: 0, explored: 3 });
  });

  it("keeps what a place says about the cheapest way to it, not about the first one seen", () => {
    // The direct way to c is seen first and costs 9. The one over b costs 4, and only then is the door still open.
    type Visit = { at: string; time: number };
    const roads: Record<string, readonly [string, number][]> = { a: [["c", 9], ["b", 2]], b: [["c", 2]], c: [["door", 1]] };
    const { path, cost } = findPlacePath<Visit>({ at: "a", time: 0 }, {
      key: ({ at }) => at,
      isGoal: ({ at }) => at === "door",
      steps: ({ at, time }) => roads[at].filter(([to]) => to !== "door" || time < 5).map(([to, cost]) => ({ to: { at: to, time: time + cost }, cost })),
    });
    assert.deepEqual([path, cost], [[{ at: "a", time: 0 }, { at: "b", time: 2 }, { at: "c", time: 4 }, { at: "door", time: 5 }], 5]);
  });

  it("goes to the nearest of several goals, and stays if the start is one", () => {
    const line = (start: number) => findPlacePath(start, {
      key: (x) => x, isGoal: (x) => x === -4 || x === 3, steps: (x) => [{ to: x - 1, cost: 1 }, { to: x + 1, cost: 1 }],
    });
    assert.deepEqual(line(0).path, [0, 1, 2, 3]);
    assert.deepEqual([line(3).path, line(3).cost], [[3], 0]);
  });

  it("gives up after `maxIterations` places, because there may be no end of them", () => {
    const endless = findPlacePath(0, { key: (x) => x, isGoal: () => false, steps: (x) => [{ to: x + 1, cost: 1 }], maxIterations: 50 });
    assert.deepEqual(endless, { found: false, truncated: true, path: [], cost: 0, explored: 50 });
  });

  it("never takes a step that costs Infinity, and refuses a cost that is no cost", () => {
    const cross = (cost: number) => findPlacePath("here", { key: (at) => at, isGoal: (at) => at === "there", steps: () => [{ to: "there", cost }] });
    assert.equal(cross(Infinity).found, false);
    assert.equal(cross(0).found, true);
    for (const cost of [-1, NaN]) assert.throws(() => cross(cost), /The step to "there" costs (-1|NaN)\. A cost is 0 or more/);
  });

  it("returns a cheapest path in 200 random mazes of one-way roads", () => {
    const rng = createRng(1);
    let found = 0;
    for (let maze = 0; maze < 200; maze++) {
      const roads = Array.from({ length: 24 }, () => ({ from: rng.int(0, 11), to: rng.int(0, 11), cost: rng.int(0, 9) }));
      const best = Array<number>(12).fill(Infinity);
      best[0] = 0;
      for (let round = 0; round < 12; round++) for (const { from, to, cost } of roads) best[to] = Math.min(best[to], best[from] + cost);
      const result = findPlacePath(0, { key: (x) => x, isGoal: (x) => x === 11, steps: (x) => roads.filter(({ from }) => from === x) });
      assert.deepEqual([result.found, result.cost], best[11] < Infinity ? [true, best[11]] : [false, 0], `maze ${maze}`);
      if (result.found) found++;
    }
    assert.ok(found > 40 && found < 180, `${found} of 200 mazes have a path`);
  });
});
