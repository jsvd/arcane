import { describe, it, assert } from "../testing/harness.ts";
import { bodyAt, findSpacePath, inReach, legalSteps, spotProblem, stepProblem, tileArea } from "./index.ts";
import type { Area, Mover, Space, Spot, Volume } from "./index.ts";

// The ruin's navigation.test.ts has the main rules on a whole level. These are the edges.
const spot = (surface: string, gx: number, gy: number): Spot => ({ surface, gx, gy });
const slab = (id: string, area: Area, top: number): Volume => ({ id, area, bottom: top - 16, top });
const level = (...solids: Volume[]): Space => ({ solids, connections: [] });
const cat: Mover = { height: 20 };

describe("movement between surfaces", () => {
  it("joins floors that touch at the same height, and no others", () => {
    const yard = level(
      slab("a", tileArea(0, 0), 0), slab("b", tileArea(1, 0), 0), slab("c", tileArea(2, 0), 1), slab("d", tileArea(4, 0), 1));
    assert.deepEqual(legalSteps(yard, cat, spot("b", 1, 0)), [spot("a", 0, 0)]);
    assert.deepEqual(legalSteps(yard, { ...cat, step: 1 }, spot("b", 1, 0)), [spot("c", 2, 0), spot("a", 0, 0)]);
    assert.deepEqual(legalSteps(yard, { ...cat, drop: 1 }, spot("c", 2, 0)), [spot("b", 1, 0)]);
    assert.equal(stepProblem(yard, cat, spot("c", 2, 0), spot("d", 4, 0)), "(4, 0) is not beside (2, 0)");
    assert.equal(stepProblem(yard, cat, spot("a", 0, 0), spot("a", 0, 0)), "That is the same place");
  });

  it("needs one floor under the whole tile", () => {
    const half = { x0: 64, y0: 0, x1: 96, y1: 64 };
    const yard = level(slab("a", tileArea(0, 0), 0), slab("b", half, 0), slab("c", { ...half, x0: 96, x1: 128 }, 0));
    assert.equal(stepProblem(yard, { ...cat, width: 8 }, spot("a", 0, 0), spot("b", 1, 0)), '"b" does not carry the whole tile (1, 0)');
  });

  it("treats two names for one place as one place, and answers with the smaller ID", () => {
    const yard = level(slab("grass", tileArea(0, 0, 3, 1), 0), slab("carpet", tileArea(1, 0, 2, 1), 0));
    const path = [spot("grass", 0, 0), spot("carpet", 1, 0), spot("carpet", 2, 0)];
    for (const goal of ["grass", "carpet"]) assert.deepEqual(findSpacePath(yard, cat, path[0], spot(goal, 2, 0)).path, path);
    assert.deepEqual(findSpacePath(yard, cat, spot("grass", 1, 0), spot("carpet", 1, 0)),
      { found: true, truncated: false, path: [path[1]], cost: 0, explored: 1 });
  });

  it("takes only the name of a surface under the tile, although another one is as high", () => {
    const yard = level(slab("floor", tileArea(0, 0, 2, 1), 0), slab("far", tileArea(3, 0), 0));
    const wrong = '"far" does not carry the whole tile (1, 0)';
    assert.equal(spotProblem(yard, cat, spot("far", 1, 0)), wrong);
    assert.equal(stepProblem(yard, cat, spot("floor", 0, 0), spot("far", 1, 0)), wrong);
    assert.equal(stepProblem(yard, cat, spot("far", 1, 0), spot("floor", 0, 0)), wrong);
    assert.deepEqual(legalSteps(yard, cat, spot("far", 1, 0)), []);
    assert.equal(findSpacePath(yard, cat, spot("floor", 0, 0), spot("far", 1, 0)).found, false);
    // In the air a surface only gives the height.
    assert.equal(stepProblem(yard, { ...cat, flies: true }, spot("floor", 1, 0), spot("floor", 2, 0)), null);
    assert.equal(stepProblem(yard, { ...cat, flies: true }, spot("floor", 1, 0), spot("far", 2, 0)), null);
  });

  it("joins wide stairs lane by lane", () => {
    const stairs: Space = {
      ...level(slab("low", tileArea(0, 0, 2, 3), 0), slab("high", tileArea(2, 0, 2, 3), 32)),
      connections: [{
        id: "stairs", kind: "stairs",
        path: [{ surface: "low", area: tileArea(1, 0, 1, 2) }, { surface: "high", area: tileArea(2, 0, 1, 2) }],
      }],
    };
    const climbs = (gy: number) => stepProblem(stairs, { ...cat, uses: ["stairs"] }, spot("low", 1, gy), spot("high", 2, gy)) === null;
    assert.deepEqual([0, 1, 2].map(climbs), [true, true, false]);
  });

  it("lets a flier cross a bottomless pit, and names the height it keeps", () => {
    const pit = level(slab("ledge", tileArea(0, 0), 0), slab("shelf", tileArea(3, 0), 0), slab("roof", tileArea(1, 0), 64));
    const { path } = findSpacePath(pit, { ...cat, flies: true }, spot("ledge", 0, 0), spot("shelf", 3, 0));
    assert.deepEqual(path, [spot("ledge", 0, 0), spot("ledge", 1, 0), spot("ledge", 2, 0), spot("shelf", 3, 0)]);
    assert.equal(findSpacePath(pit, cat, spot("ledge", 0, 0), spot("shelf", 3, 0)).found, false);
    assert.equal(stepProblem(pit, { ...cat, flies: true }, spot("ledge", 0, 0), spot("roof", 1, 0)),
      "A flier changes its height before or after it moves on");
  });

  it("does not let anyone out who is stuck", () => {
    const yard = level(slab("floor", tileArea(0, 0, 2, 1), 0));
    const boulder: Volume = { id: "boulder", area: tileArea(0, 0), bottom: 10, top: 80 };
    assert.equal(spotProblem(yard, cat, spot("floor", 0, 0), [boulder]), '"boulder" is in the way');
    assert.deepEqual(legalSteps(yard, cat, spot("floor", 0, 0), [boulder]), []);
  });

  it("lets a body be reached where it is in the way of a step, not only where a step ends", () => {
    // Under the roof, which has a hole at (1, 0), stands someone 100 tall whose head is above the roof at 64.
    const house = level(slab("floor", tileArea(0, 0, 3, 1), 0), { ...slab("roof", tileArea(0, 0, 3, 1), 64), holes: [tileArea(1, 0)] });
    const tall = { area: tileArea(1, 0), bottom: 0, top: 100 };
    const bat: Mover = { height: 20, width: 32, flies: true };
    const from = [spot("floor", 0, 0), spot("roof", 0, 0)];
    assert.deepEqual(from.map((at) => inReach(house, bat, at, tall)), [true, true]);
    assert.deepEqual(from.map((at) => inReach(house, bat, at, { ...tall, top: 50 })), [true, false]);
    // A walker does not step into the hole, so it reaches nobody there.
    assert.deepEqual(from.map((at) => inReach(house, cat, at, tall)), [true, false]);
  });

  it("reaches nobody through a wall, a floor or a tile between", () => {
    const wall: Volume = { id: "wall", area: { x0: 64, y0: 0, x1: 72, y1: 64 }, bottom: 0, top: 30 };
    const yard = level(slab("floor", tileArea(0, 0, 3, 1), 0), slab("roof", tileArea(0, 0, 3, 1), 64));
    const bat: Mover = { height: 20, flies: true };
    const body = (gx: number, bottom: number) => ({ area: tileArea(gx, 0), bottom, top: bottom + 20 });
    for (const mover of [cat, bat]) {
      const reaches = (gx: number, z: number, space = yard) => inReach(space, mover, spot("floor", 0, 0), body(gx, z));
      assert.deepEqual([reaches(1, 0), reaches(2, 0), reaches(1, 64), reaches(0, 64)], [true, false, false, false]);
      assert.equal(reaches(1, 0, level(...yard.solids, wall)), false);
    }
  });

  it("says what is wrong with a spot or a mover", () => {
    const yard = level(slab("floor", tileArea(0, 0, 2, 1), 0));
    assert.equal(spotProblem(yard, cat, spot("attic", 0, 0)), 'There is no surface "attic"');
    assert.equal(stepProblem(yard, cat, spot("floor", 0, 0), spot("attic", 1, 0)), 'There is no surface "attic"');
    assert.deepEqual(legalSteps(yard, cat, spot("attic", 0, 0)), []);
    assert.throws(() => bodyAt(yard, cat, spot("attic", 0, 0)), /no surface "attic"/);
    assert.throws(() => spotProblem(yard, { height: 20, width: 65 }, spot("floor", 0, 0)), /1 to 64, not 65/);
    assert.deepEqual(bodyAt(yard, { height: 20, width: 32 }, spot("floor", 1, 0)),
      { area: { x0: 80, y0: 16, x1: 112, y1: 48 }, bottom: 0, top: 20 });
  });
});
