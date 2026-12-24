import { describe, it, assert } from "../../runtime/testing/harness.ts";
import { createWorld, defineGame, step } from "../../runtime/sim/index.ts";
import {
  clearance, occupants, pickSurfaces, spaceProblems, spaceToPixels, supports, surfaceBelow, tileArea,
} from "../../runtime/spatial/index.ts";
import type { Space, Volume } from "../../runtime/spatial/index.ts";
import { decodeSnapshot, encodeSnapshot } from "../../runtime/state/index.ts";
import { ruin, RUIN_VIEW } from "./ruin.ts";

// Expected values are written out. A tile is 64 units. The upper floor is at 192 and 16 thick.
const { solids } = ruin;
const ids = (volumes: readonly Volume[]) => volumes.map(({ id }) => id);
const actor = (id: string, gx: number, gy: number, feet: number, height: number): Volume =>
  ({ id, area: tileArea(gx, gy), bottom: feet, top: feet + height });
/** The pixel at the middle of a tile, as drawn at height z. */
const pixel = (gx: number, gy: number, z: number) => spaceToPixels(gx * 64 + 32, gy * 64 + 32, z, RUIN_VIEW);
const picked = (gx: number, gy: number, z: number, space: Space = ruin) => {
  const { x, y } = pixel(gx, gy, z);
  return pickSurfaces(space.solids, x, y, RUIN_VIEW).map((hit) => [hit.surface.id, hit.x >> 6, hit.y >> 6]);
};

describe("two-storey ruin", () => {
  it("is valid, and its stairs lead up along the east wall", () => {
    assert.deepEqual(spaceProblems(ruin), []);
    const [stairs] = ruin.connections;
    const tops = stairs.path.map(({ surface }) => solids.find(({ id }) => id === surface)!.top);
    assert.deepEqual(tops, [0, 48, 96, 144, 192]);
    assert.ok(stairs.path.every(({ area }) => area.x1 === 320), "the wall starts at x = 320");
  });

  it("keeps its IDs and its answers through a save", () => {
    const loaded = decodeSnapshot<Space>(encodeSnapshot(ruin));
    assert.deepEqual(loaded, ruin);
    assert.deepEqual(ids(loaded.solids),
      ["ground", "upper", "stairs.1", "stairs.2", "stairs.3", "east-wall", "low-wall"]);
    assert.equal(surfaceBelow(loaded.solids, 32, 32, 200)?.id, "upper");
  });

  it("tells a missing floor from a floor at height zero", () => {
    const ground = surfaceBelow(solids, 32, 32, 0);
    assert.equal(ground?.id, "ground");
    assert.equal(ground?.top, 0);
    assert.equal(surfaceBelow(solids, 32, 32, -1), null);
    assert.equal(surfaceBelow(solids, -1, 32, 500), null);
    // Below the hole there is still the ground.
    assert.equal(surfaceBelow(solids, 3 * 64 + 32, 3 * 64 + 32, 192)?.id, "ground");
    const upper = solids.find(({ id }) => id === "upper")!;
    assert.equal(supports(upper, tileArea(3, 3)), false);
    assert.equal(supports(upper, tileArea(2, 3)), true);
  });

  it("holds two actors at the same XY on different floors", () => {
    const below = actor("below", 1, 1, 0, 96);
    const above = actor("above", 1, 1, 192, 96);
    assert.deepEqual(occupants([...solids, above], below), []);
    assert.deepEqual(occupants([...solids, below], above), []);
    assert.equal(surfaceBelow(solids, 96, 96, below.bottom)?.id, "ground");
    assert.equal(surfaceBelow(solids, 96, 96, above.bottom)?.id, "upper");
    assert.deepEqual(ids(occupants([below, above], { area: tileArea(0, 0, 5, 5), bottom: 0, top: 64 })), ["below"]);
  });

  it("blocks a tall actor under the upper floor, and lets one through that just fits", () => {
    const room = clearance(solids, tileArea(1, 1), 0);
    assert.equal(room?.height, 176);
    assert.equal(room?.blocker.id, "upper");
    assert.deepEqual(ids(occupants(solids, actor("giant", 1, 1, 0, 177))), ["upper"]);
    assert.deepEqual(occupants(solids, actor("exact fit", 1, 1, 0, 176)), []);
    // Under the hole the giant can stand up. One unit to the side it cannot.
    assert.equal(clearance(solids, tileArea(3, 3), 0), null);
    assert.deepEqual(occupants(solids, actor("giant", 3, 3, 0, 400)), []);
    const aside = { area: { x0: 191, y0: 192, x1: 255, y1: 256 }, bottom: 0, top: 400 };
    assert.deepEqual(ids(occupants(solids, aside)), ["upper"]);
  });

  it("has room for a person on every step", () => {
    const rooms = ruin.connections[0].path.map(({ surface, area }) => {
      const { top } = solids.find(({ id }) => id === surface)!;
      return clearance(solids, area, top)?.height ?? "open";
    });
    // Half on one step and half on the next, at the height of the higher one.
    const climber = { area: { x0: 256, y0: 160, x1: 320, y1: 224 }, bottom: 96, top: 192 };
    assert.deepEqual(occupants(solids, climber), []);
    assert.deepEqual(rooms, [176, "open", "open", "open", "open"]);
  });

  it("picks the ground through the hole and the upper floor elsewhere", () => {
    // The middle of the hole is drawn over the middle of ground tile (0, 0).
    assert.deepEqual(pixel(3, 3, 192), { x: 0, y: 0 });
    assert.deepEqual(picked(3, 3, 192), [["ground", 0, 0]]);
    // The solid part is nearer. The ground behind it comes second, for a deliberate choice of floor.
    assert.deepEqual(picked(4, 4, 192), [["upper", 4, 4], ["ground", 1, 1]]);
  });

  it("answers from inside rules, and a broken tile drops who stood on it", () => {
    const game = defineGame({
      id: "ruin-rules", revision: 1, turnBased: true,
      setup: () => ({ space: ruin, hero: actor("hero", 1, 1, 192, 96) }),
      actions: {
        smash: {
          description: "Break the tile under the hero",
          available: ({ space, hero }) =>
            surfaceBelow(space.solids, hero.area.x0, hero.area.y0, hero.bottom)?.id === "upper" || "The ground holds",
          run({ space, hero }) {
            const broken = space.solids.map((solid) =>
              solid.id === "upper" ? { ...solid, holes: [...solid.holes ?? [], hero.area] } : solid);
            const floor = surfaceBelow(broken, hero.area.x0, hero.area.y0, hero.bottom)!;
            return { space: { ...space, solids: broken }, hero: { ...hero, bottom: floor.top, top: floor.top + 96 } };
          },
        },
      },
    });
    const { world, rejected } = step(game, createWorld(game, { seed: 1 }), [{ type: "smash" }, { type: "smash" }]);
    assert.equal(world.state.hero.bottom, 0);
    assert.deepEqual(rejected.map(({ reason }) => reason), ["The ground holds"]);
    assert.deepEqual(decodeSnapshot(encodeSnapshot(world)), world);
    assert.equal(ruin.solids[1].holes?.length, 2);
  });
});
