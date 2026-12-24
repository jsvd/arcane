import { describe, it, assert } from "../../runtime/testing/harness.ts";
import { bodyAt, findSpacePath, legalSteps, spotProblem, stepProblem, tileArea } from "../../runtime/spatial/index.ts";
import type { Connection, Mover, Space, Spot, Volume } from "../../runtime/spatial/index.ts";
import { ruin } from "./ruin.ts";

// Costs are counted by hand on the map in ruin.ts. A body as wide as a tile cannot be on the two tiles of the low wall.
const person: Mover = { height: 96, uses: ["stairs"] };
const bat: Mover = { height: 48, flies: true };
const on = (surface: string) => (gx: number, gy: number): Spot => ({ surface, gx, gy });
const [ground, upper] = [on("ground"), on("upper")];
const stairs = [on("stairs.1")(4, 3), on("stairs.2")(4, 2), on("stairs.3")(4, 1)];
const costOf = (space: Space, mover: Mover, from: Spot, to: Spot, obstacles: Volume[] = []) => {
  const { found, cost } = findSpacePath(space, mover, from, to, { obstacles });
  return found ? cost : null;
};
const without = (space: Space, gx: number, gy: number): Space => ({
  ...space,
  solids: space.solids.map((solid) =>
    solid.id === "upper" ? { ...solid, holes: [...solid.holes ?? [], tileArea(gx, gy)] } : solid),
});
/** The steps of a path that are no longer legal. */
const broken = (space: Space, mover: Mover, path: readonly Spot[], obstacles: Volume[] = []) =>
  path.slice(1).flatMap((to, i) => stepProblem(space, mover, path[i], to, obstacles) ?? []);

describe("getting around the ruin", () => {
  it("takes a walker from beneath the upper floor to its top over the stairs only", () => {
    const { found, truncated, path, cost } = findSpacePath(ruin, person, ground(0, 0), upper(0, 0));
    assert.equal(found, true);
    assert.equal(truncated, false);
    // 8 steps to (4, 4), 4 over the stairs to (4, 0), 4 along the edge.
    assert.equal(cost, 16);
    assert.equal(path.length, 17);
    assert.deepEqual(path.slice(8, 13), [ground(4, 4), ...stairs, upper(4, 0)]);
    assert.deepEqual(broken(ruin, person, path), []);
    // Without the right to use stairs there is no way, although both spots are on the same tile.
    assert.equal(costOf(ruin, { height: 96 }, ground(0, 0), upper(0, 0)), null);
    assert.equal(costOf({ ...ruin, connections: [] }, person, ground(0, 0), upper(0, 0)), null);
  });

  it("takes a flier through the opening, if it fits", () => {
    // 6 steps to the hole at (3, 3), one up, 6 back.
    const { path, cost } = findSpacePath(ruin, bat, ground(0, 0), upper(0, 0));
    assert.equal(cost, 13);
    assert.deepEqual(path.slice(6, 8), [ground(3, 3), upper(3, 3)]);
    // A beam 40 units over the hole. The bat goes over the stairs, which costs one more step up.
    const beam: Volume = { id: "beam", area: tileArea(3, 3), bottom: 192 + 40, top: 192 + 56 };
    const barred = { ...ruin, solids: [...ruin.solids, beam] };
    assert.equal(stepProblem(barred, bat, ground(3, 3), upper(3, 3)), '"beam" is in the way');
    assert.equal(costOf(barred, bat, ground(0, 0), upper(0, 0)), 14);
    assert.equal(costOf(barred, { ...bat, height: 40 }, ground(0, 0), upper(0, 0)), 13);
  });

  it("lets a flier cross the hole on the level, where a walker goes around", () => {
    assert.deepEqual(findSpacePath(ruin, bat, upper(3, 2), upper(3, 4)).path, [upper(3, 2), upper(3, 3), upper(3, 4)]);
    assert.equal(costOf(ruin, person, upper(3, 2), upper(3, 4)), 4);
    // Over the hole it is in the air. It has landed where a walker could stand.
    const landed = (spot: Spot) => spotProblem(ruin, { ...bat, flies: false }, spot);
    assert.equal(landed(upper(3, 4)), null);
    assert.equal(landed(upper(3, 3)), '"upper" does not carry the whole tile (3, 3)');
    // It stays over the level.
    assert.equal(stepProblem(ruin, bat, upper(0, 0), upper(-1, 0)), "(-1, 0) is outside the level");
  });

  it("never goes through a floor between two cells at the same XY", () => {
    for (const [from, to] of [[ground(1, 1), upper(1, 1)], [upper(1, 1), ground(1, 1)]]) {
      assert.equal(stepProblem(ruin, { ...person, step: 999, drop: 999 }, from, to), `"${to.surface}" is straight above or below`);
      assert.equal(stepProblem(ruin, bat, from, to), '"upper" is in the way');
    }
    // A ladder does not lead through the floor either, only through the hole beside its end.
    const ladder = (gx: number): Connection =>
      ({ id: "ladder", kind: "ladder", path: [{ surface: "ground", area: tileArea(gx, 3) }, { surface: "upper", area: tileArea(2, 3) }] });
    const climb = (gx: number) => stepProblem({ ...ruin, connections: [ladder(gx)] }, { height: 96, uses: ["ladder"] }, ground(gx, 3), upper(2, 3));
    assert.equal(climb(1), '"upper" is in the way');
    assert.equal(climb(3), null);
  });

  it("lets a walker drop as deep as it dares, and never up", () => {
    const down = (drop: number) => costOf(ruin, { ...person, drop }, upper(0, 0), ground(0, 0));
    assert.equal(down(47), 16);
    assert.equal(down(48), 14); // Off the side of the lowest step.
    assert.equal(down(191), 14);
    assert.equal(down(192), 12); // Through the hole: 5 steps to its edge, the fall, 6 back.
    assert.equal(costOf(ruin, { height: 96, drop: 192 }, ground(0, 0), upper(0, 0)), null);
  });

  it("lets a walker with long legs use the steps without a connection", () => {
    assert.equal(costOf(ruin, { height: 96, step: 47 }, ground(0, 0), upper(0, 0)), null);
    assert.equal(costOf(ruin, { height: 96, step: 48 }, ground(0, 0), upper(0, 0)), 14); // From the side at (3, 3).
  });

  it("uses a one-way connection only along its path", () => {
    const oneWay = { ...ruin, connections: ruin.connections.map((way) => ({ ...way, oneWay: true })) };
    assert.equal(costOf(oneWay, person, ground(0, 0), upper(0, 0)), 16);
    assert.equal(costOf(oneWay, person, upper(0, 0), ground(0, 0)), null);
    assert.equal(stepProblem(oneWay, person, stairs[1], stairs[0]),
      '"stairs.1" at (4, 3) is 48 units lower, and no usable connection leads there');
  });

  it("needs headroom", () => {
    assert.equal(spotProblem(ruin, { height: 176 }, ground(1, 1)), null);
    assert.equal(spotProblem(ruin, { height: 177 }, ground(1, 1)), '"upper" is in the way');
    // The step up to a stair lifts the head by 48 over (4, 4) before the actor is clear of the floor above.
    assert.equal(stepProblem(ruin, { ...person, height: 128 }, ground(4, 4), stairs[0]), null);
    assert.equal(stepProblem(ruin, { ...person, height: 129 }, ground(4, 4), stairs[0]), '"upper" is in the way');
    assert.equal(costOf(ruin, { ...person, height: 129 }, ground(0, 0), upper(0, 0)), null);
  });

  it("stops a slim actor at a wall between two tiles", () => {
    const slim = { ...person, width: 32 };
    assert.equal(spotProblem(ruin, person, ground(2, 1)), '"low-wall" is in the way');
    assert.equal(spotProblem(ruin, slim, ground(2, 1)), null);
    assert.equal(stepProblem(ruin, slim, ground(3, 1), ground(2, 1)), null);
    assert.equal(stepProblem(ruin, slim, ground(1, 1), ground(2, 1)), '"low-wall" is in the way');
    // A bat crosses it at the height of its top, which is also that of the first step.
    assert.equal(stepProblem(ruin, { ...bat, width: 32 }, on("low-wall")(1, 1), on("low-wall")(2, 1)), null);
  });

  it("notices blocked stairs, and says which step of an old path is affected", () => {
    const { path } = findSpacePath(ruin, person, ground(0, 0), upper(0, 0));
    const guard: Volume = { id: "guard", ...bodyAt(ruin, person, stairs[1]) };
    assert.deepEqual(broken(ruin, person, path, [guard]), ['"guard" is in the way', '"guard" is in the way']);
    assert.equal(costOf(ruin, person, ground(0, 0), upper(0, 0), [guard]), null);
    assert.equal(costOf(ruin, person, ground(0, 0), upper(0, 0), []), 16);
    // Nobody walks on the head of a guard, even where it is as high as a floor.
    const giant: Volume = { id: "giant", area: tileArea(3, 3), bottom: 0, top: 192 };
    assert.equal(costOf(ruin, person, upper(3, 2), upper(3, 4), [giant]), 4);
    // A crate is part of the level, so it carries.
    assert.equal(costOf({ ...ruin, solids: [...ruin.solids, giant] }, person, upper(3, 2), upper(3, 4)), 2);
  });

  it("notices a broken floor tile and goes around it", () => {
    const { path } = findSpacePath(ruin, person, ground(0, 0), upper(0, 0));
    const once = without(ruin, 1, 0);
    assert.deepEqual(broken(once, person, path), Array(2).fill('"upper" does not carry the whole tile (1, 0)'));
    const again = findSpacePath(once, person, ground(0, 0), upper(0, 0));
    assert.equal(again.cost, 18);
    assert.deepEqual(broken(once, person, again.path), []);
    assert.deepEqual(findSpacePath(once, person, ground(0, 0), upper(0, 0)), again);
    // The way below is not affected.
    const below = findSpacePath(ruin, person, ground(0, 0), ground(4, 4)).path;
    assert.deepEqual(broken(once, person, below), []);
    // The last tile between the stairs and the goal.
    const cut = without(once, 0, 1);
    assert.equal(costOf(cut, person, ground(0, 0), upper(0, 0)), null);
    assert.equal(costOf(cut, bat, ground(0, 0), upper(0, 0)), 3); // Up through the new hole at (1, 0).
    // Whoever stood there no longer stands.
    assert.equal(spotProblem(once, person, upper(1, 0)), '"upper" does not carry the whole tile (1, 0)');
    assert.deepEqual(legalSteps(once, person, upper(1, 0)), []);
  });

  it("gives the same path for any order of the data, and says when it stopped early", () => {
    const { path } = findSpacePath(ruin, person, ground(0, 0), upper(2, 2));
    const turned = { ...ruin, solids: [...ruin.solids].reverse() };
    assert.deepEqual(findSpacePath(turned, person, ground(0, 0), upper(2, 2)).path, path);
    const stopped = findSpacePath(ruin, person, ground(0, 0), upper(0, 0), { maxIterations: 5 });
    assert.deepEqual(stopped, { found: false, truncated: true, path: [], cost: 0, explored: 5 });
    assert.equal(findSpacePath(ruin, person, ground(0, 0), on("attic")(0, 0)).truncated, false);
  });

  it("weighs spots, so an enemy can avoid the stairs", () => {
    const wary = (spot: Spot) => spot.surface.startsWith("stairs") ? 5 : 1;
    const { path, cost } = findSpacePath(ruin, { ...person, drop: 192 }, upper(4, 0), ground(4, 4), { cost: wary });
    // Over the stairs it is 3 * 5 + 1. Through the hole it is 3 steps, the fall and 2 more.
    assert.equal(cost, 6);
    assert.ok(path.every(({ surface }) => !surface.startsWith("stairs")));
  });
});
