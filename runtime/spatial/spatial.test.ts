import { describe, it, assert } from "../testing/harness.ts";
import {
  createIsoTilemap, drawIsoTilemap, screenToIso, setIsoTile, setIsoTileTexture, worldToGrid,
} from "../rendering/index.ts";
import { createWorld, defineGame } from "../sim/index.ts";
import { clearDrawCalls, disableDrawCallCapture, enableDrawCallCapture, findDrawCalls } from "../testing/visual.ts";
import type { SpriteDrawCall } from "../testing/visual.ts";
import {
  clearance, occupants, pickSurfaces, pixelsToSpace, spaceProblems, spaceToPixels, supports, surfaceBelow, tileArea,
} from "./index.ts";
import type { Box, Space, Volume } from "./index.ts";

const box = (x0: number, y0: number, x1: number, y1: number, bottom: number, top: number): Box =>
  ({ area: { x0, y0, x1, y1 }, bottom, top });
const ids = (volumes: readonly Volume[]) => volumes.map(({ id }) => id);

describe("boundaries", () => {
  const crate: Volume = { id: "crate", ...box(10, 10, 20, 20, 0, 8) };
  const inCrate = (other: Box) => occupants([crate], other).length > 0;

  it("lets things touch on every side", () => {
    assert.equal(inCrate(box(0, 10, 10, 20, 0, 8)), false);
    assert.equal(inCrate(box(20, 10, 30, 20, 0, 8)), false);
    assert.equal(inCrate(box(10, 0, 20, 10, 0, 8)), false);
    assert.equal(inCrate(box(10, 20, 20, 30, 0, 8)), false);
    assert.equal(inCrate(box(10, 10, 20, 20, 8, 16)), false);
    assert.equal(inCrate(box(10, 10, 20, 20, -8, 0)), false);
  });

  it("sees an overlap of one unit on every side", () => {
    assert.ok(inCrate(box(0, 10, 11, 20, 0, 8)));
    assert.ok(inCrate(box(19, 10, 30, 20, 0, 8)));
    assert.ok(inCrate(box(10, 0, 20, 11, 0, 8)));
    assert.ok(inCrate(box(10, 19, 20, 30, 0, 8)));
    assert.ok(inCrate(box(10, 10, 20, 20, 7, 16)));
    assert.ok(inCrate(box(10, 10, 20, 20, -8, 1)));
  });

  it("finds nothing in an empty box", () => {
    assert.equal(inCrate(box(15, 10, 15, 20, 0, 8)), false);
    assert.equal(inCrate(box(10, 10, 20, 20, 4, 4)), false);
  });

  it("gives the edge between two floors to one of them", () => {
    const floors = [{ id: "west", ...box(0, 0, 10, 10, 0, 1) }, { id: "east", ...box(10, 0, 20, 10, 0, 1) }];
    assert.equal(surfaceBelow(floors, 9, 5, 1)?.id, "west");
    assert.equal(surfaceBelow(floors, 10, 5, 1)?.id, "east");
    assert.equal(surfaceBelow(floors, 20, 5, 1), null);
  });

  it("stands on a floor at exactly its height, not one unit below", () => {
    assert.equal(surfaceBelow([crate], 10, 10, 8)?.id, "crate");
    assert.equal(surfaceBelow([crate], 10, 10, 7), null);
  });

  it("has no room inside a volume", () => {
    assert.equal(clearance([crate], crate.area, 0)?.height, 0);
    assert.equal(clearance([crate], crate.area, 7)?.height, 0);
    assert.equal(clearance([crate], crate.area, 8), null);
    assert.equal(clearance([crate], crate.area, -5)?.height, 5);
  });
});

describe("holes", () => {
  it("count together, also where they overlap", () => {
    const grate: Volume = {
      id: "grate", ...box(0, 0, 10, 10, 0, 1),
      holes: [{ x0: 0, y0: 0, x1: 6, y1: 10 }, { x0: 4, y0: 0, x1: 10, y1: 9 }],
    };
    assert.deepEqual(occupants([grate], box(0, 0, 10, 9, 0, 1)), []);
    assert.deepEqual(ids(occupants([grate], box(0, 0, 10, 10, 0, 1))), ["grate"]);
    assert.equal(supports(grate, { x0: 6, y0: 9, x1: 10, y1: 10 }), true);
    assert.equal(supports(grate, { x0: 5, y0: 9, x1: 10, y1: 10 }), false);
  });
});

describe("ties", () => {
  // "a.10" sorts before "a.2" by character code. A locale might sort otherwise.
  const same = ["b", "a.2", "B", "a.10"].map((id): Volume => ({ id, ...box(0, 0, 64, 64, 10, 20) }));
  const view = { tileW: 64, tileH: 32, tileZ: 32 };
  const middle = spaceToPixels(32, 32, 20, view);

  it("go by ID in every query, for any order of the data", () => {
    for (const volumes of [same, [...same].reverse(), [same[2], same[0], same[3], same[1]]]) {
      assert.equal(surfaceBelow(volumes, 5, 5, 30)?.id, "B");
      assert.equal(clearance(volumes, same[0].area, 0)?.blocker.id, "B");
      assert.deepEqual(ids(occupants(volumes, same[0])), ["B", "a.10", "a.2", "b"]);
      const picked = pickSurfaces(volumes, middle.x, middle.y, view);
      assert.deepEqual(ids(picked.map(({ surface }) => surface)), ["B", "a.10", "a.2", "b"]);
    }
  });
});

describe("flat and elevated isometric maps", () => {
  // The old map says how many pixels a tile is raised. With tileZ = 64 a pixel is one unit.
  const view = { tileW: 100, tileH: 51, tileZ: 64 };
  const sprites = (elevation: (gx: number, gy: number) => number) => {
    const map = createIsoTilemap({ width: 6, height: 5, tileW: 100, tileH: 51 });
    setIsoTileTexture(map, 1, 7);
    for (let gy = 0; gy < 5; gy++) for (let gx = 0; gx < 6; gx++) setIsoTile(map, gx, gy, 1, elevation(gx, gy));
    enableDrawCallCapture();
    clearDrawCalls();
    try {
      drawIsoTilemap(map);
      return (findDrawCalls({ type: "sprite" }) as SpriteDrawCall[]).map(({ x, y }) => ({ x, y }));
    } finally {
      disableDrawCallCapture();
    }
  };
  const projected = (height: (gx: number, gy: number) => number) =>
    Array.from({ length: 30 }, (_, i) => {
      const [gx, gy] = [i % 6, Math.floor(i / 6)];
      const { x, y } = spaceToPixels(gx * 64 + 32, gy * 64 + 32, height(gx, gy), view);
      return { x: x - 50, y: y - 25.5 };
    });

  it("draws the middle of each tile where drawIsoTilemap does", () => {
    assert.deepEqual(projected(() => 0), sprites(() => 0));
    const steps = (gx: number, gy: number) => gx * 7 + gy;
    assert.deepEqual(projected(steps), sprites(steps));
  });

  it("converts pixels of elevation for another vertical scale", () => {
    // 24 pixels at 32 pixels per tile width of height are 24 * 64 / 32 = 48 units.
    assert.deepEqual(spaceToPixels(32, 32, 48, { tileW: 64, tileH: 32, tileZ: 32 }), { x: 0, y: -24 });
  });

  it("picks the tile that worldToGrid gives, for every pixel and odd tile sizes", () => {
    const ground: Volume = { id: "ground", area: tileArea(-20, -20, 40, 40), bottom: -1, top: 0 };
    for (const config of [view, { tileW: 64, tileH: 32, tileZ: 20 }, { tileW: 77, tileH: 38, tileZ: 41 }]) {
      for (let py = -150; py <= 150; py += 3) {
        for (let px = -200; px <= 200; px += 1.25) {
          const [{ x, y }] = pickSurfaces([ground], px, py, config);
          assert.deepEqual({ x: Math.floor(x / 64), y: Math.floor(y / 64) }, worldToGrid(px, py, config));
        }
      }
    }
  });

  it("returns to the same unit when the tile size is a power of two", () => {
    const at64 = { tileW: 64, tileH: 32, tileZ: 37 };
    for (let i = 0; i < 2000; i++) {
      const [x, y, z] = [i * 7 % 331, i * 13 % 317, i * 3 % 200];
      const { x: px, y: py } = spaceToPixels(x, y, z, at64);
      assert.deepEqual(pixelsToSpace(px, py, z, at64), { x, y });
    }
  });
});

describe("the camera", () => {
  const view = { tileW: 64, tileH: 32, tileZ: 32 };
  const floors: Volume[] = [
    { id: "ground", area: tileArea(0, 0, 8, 8), bottom: -16, top: 0 },
    { id: "bridge", area: tileArea(3, 0, 1, 8), bottom: 112, top: 128 },
  ];

  it("does not change what is picked at a point of the level", () => {
    const { x, y } = spaceToPixels(3 * 64 + 32, 4 * 64 + 32, 128, view);
    for (const camera of [{ x: 0, y: 0, zoom: 1 }, { x: -300, y: -70, zoom: 2 }, { x: 40, y: 9, zoom: 0.5 }]) {
      const screen = { x: (x - camera.x) * camera.zoom, y: (y - camera.y) * camera.zoom };
      // What screenToWorld() does. Tests have no camera.
      const mouse = { x: camera.x + screen.x / camera.zoom, y: camera.y + screen.y / camera.zoom };
      const picked = pickSurfaces(floors, mouse.x, mouse.y, view);
      assert.deepEqual(picked.map(({ surface, ...at }) => [surface.id, at]),
        [["bridge", { x: 224, y: 288 }], ["ground", { x: 96, y: 160 }]]);
      // The flat pick only knows the ground.
      assert.deepEqual(screenToIso(screen.x, screen.y, camera, view, 800, 600), { x: 1, y: 2 });
    }
  });

  it("is never read, so rules can use every query", () => {
    const game = defineGame({
      id: "spatial-rules", revision: 1, actions: {},
      setup: () => {
        const at = spaceToPixels(224, 288, 128, view);
        return {
          floor: surfaceBelow(floors, 224, 288, 500), room: clearance(floors, tileArea(3, 4), 0),
          below: occupants(floors, { area: tileArea(3, 4), bottom: 0, top: 113 }),
          picked: pickSurfaces(floors, at.x, at.y, view), problems: spaceProblems({ solids: floors, connections: [] }),
        };
      },
    });
    const { floor, room, below, picked } = createWorld(game, { seed: 1 }).state;
    assert.equal(floor?.id, "bridge");
    assert.equal(room?.height, 112);
    assert.deepEqual(ids(below), ["bridge"]);
    assert.equal(picked.length, 2);
  });
});

describe("spaceProblems", () => {
  const floor: Volume = { id: "floor", area: tileArea(0, 0, 2, 2), bottom: -16, top: 0, holes: [tileArea(1, 1)] };
  const messages = (solids: readonly Volume[], connections: Space["connections"] = []) =>
    spaceProblems({ solids, connections }).map(({ id, message }) => `${id}: ${message}`);

  it("names the solid and what is wrong with it", () => {
    assert.deepEqual(messages([floor]), []);
    assert.deepEqual(messages([floor, floor]), ['floor: "floor" is used twice']);
    assert.deepEqual(messages([{ ...floor, id: "" }]), [": An ID is empty"]);
    assert.deepEqual(messages([{ ...floor, top: 0.5 }]), ['floor: The height of "floor" is not in whole units: -16 to 0.5']);
    assert.deepEqual(messages([{ ...floor, top: -16 }]), ['floor: "floor" has no height: -16 to -16']);
    assert.deepEqual(messages([{ ...floor, area: { x0: 5, y0: 0, x1: 5, y1: 64 }, holes: [] }]),
      ['floor: The area of "floor" is empty: x 5 to 5, y 0 to 64']);
    assert.deepEqual(messages([{ ...floor, holes: [{ x0: 0, y0: NaN, x1: 1, y1: 1 }] }]),
      ['floor: Hole 0 of "floor" is not in whole units: x 0 to 1, y NaN to 1']);
  });

  it("names the connection and the place that does not fit", () => {
    const at = (surface: string, gx: number, gy: number) => ({ surface, area: tileArea(gx, gy) });
    const ladder = (...path: ReturnType<typeof at>[]) => messages([floor], [{ id: "ladder", kind: "ladder", path }]);
    assert.deepEqual(ladder(at("floor", 0, 0), at("floor", 1, 0)), []);
    assert.deepEqual(ladder(at("floor", 0, 0)), ['ladder: "ladder" needs at least two places, not 1']);
    assert.deepEqual(ladder(at("floor", 0, 0), at("roof", 0, 0)), ['ladder: Place 1 of "ladder" names an unknown surface "roof"']);
    assert.deepEqual(ladder(at("floor", 1, 1), at("floor", 2, 0)), [
      'ladder: Place 0 of "ladder" is not fully on "floor"', 'ladder: Place 1 of "ladder" is not fully on "floor"',
    ]);
  });
});
