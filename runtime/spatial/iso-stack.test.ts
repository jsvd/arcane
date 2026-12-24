import { describe, it, assert } from "../testing/harness.ts";
import { createIsoTilemap, drawIsoTilemap, setIsoTile, setIsoTileTexture } from "../rendering/iso-tilemap.ts";
import { recordFrame } from "../testing/frames.ts";
import { cutaway, drawOrder, pickSpots, spaceToPixels, tileArea, tileParts, TILE_UNITS as T } from "./index.ts";
import type { Box, Volume } from "./index.ts";

// Height 64 is drawn 32 pixels up. So what is one tile further south-east and one tile lower is at the same pixels.
const view = { tileW: 64, tileH: 32, tileZ: 32 };
const yard: Volume = { id: "yard", area: tileArea(0, 0, 8, 8), bottom: -16, top: 0 };
const bridge: Volume = { id: "bridge", area: tileArea(3, 0, 1, 8), bottom: 112, top: 128, holes: [tileArea(3, 6)] };
const wall: Volume = { id: "wall", area: { x0: 4 * T, y0: 3 * T, x1: 4 * T + 16, y1: 5 * T }, bottom: 0, top: 64 };
const actor = (id: string, gx: number, gy: number, feet: number): Volume =>
  ({ id, area: { x0: gx * T + 16, y0: gy * T + 16, x1: gx * T + 48, y1: gy * T + 48 }, bottom: feet, top: feet + 96 });

/** Who is in front, for things that share a pixel. */
function inFront(a: Box, b: Box): boolean {
  const [first, second] = drawOrder([a, b], view);
  const [other, same] = drawOrder([b, a], view);
  assert.equal(first > second, same > other, "the order of the data decides");
  return first > second;
}

describe("tileParts", () => {
  it("cuts along the tiles and around holes, and keeps the ID", () => {
    const areas = (volume: Volume) => tileParts(volume).map(({ area: { x0, y0, x1, y1 } }) => [x0, y0, x1, y1]);
    assert.deepEqual(areas(wall), [[256, 192, 272, 256], [256, 256, 272, 320]]);
    assert.equal(tileParts(yard).length, 64);
    assert.equal(tileParts(bridge).length, 7);
    // A hole of 16 by 16 in the middle of a tile leaves a strip on each side. The part of it past the edge cuts nothing.
    const grate = { id: "grate", area: tileArea(0, 0), bottom: 0, top: 8, holes: [{ x0: 24, y0: 24, x1: 40, y1: 40 }, tileArea(1, 0)] };
    assert.deepEqual(areas(grate), [[0, 0, 64, 24], [0, 40, 64, 64], [0, 24, 24, 40], [40, 24, 64, 40]]);
    assert.ok(tileParts(bridge).every(({ id, holes, top }) => id === "bridge" && !holes && top === 128));
  });
});

describe("drawOrder", () => {
  it("puts an actor on the bridge in front of it, and one below it behind it, on the same tile", () => {
    const [below, above] = [actor("below", 3, 4, 0), actor("above", 3, 4, 128)];
    // The floor over the head of the lower actor is drawn one or two tiles further south-east.
    const cover = tileParts(bridge).find(({ area }) => area.y0 === 5 * T)!;
    const floor = tileParts(bridge).find(({ area }) => area.y0 === 4 * T)!;
    assert.ok(inFront(cover, below));
    assert.ok(inFront(above, floor));
    const [under, slab, over] = drawOrder([below, floor, above], view);
    assert.ok(under < slab && slab < over);
  });

  it("orders what stands on one tile by where it stands, and not by its height", () => {
    const ghoul = actor("ghoul", 4, 3, 0);
    const bat = { ...actor("bat", 4, 3, 40), top: 56 };
    // The wall is on the west edge of the tile, and its copy on the east edge.
    const east = { ...wall, area: { ...wall.area, x0: 5 * T - 16, x1: 5 * T } };
    for (const each of [ghoul, bat]) {
      assert.ok(inFront(each, wall), `${each.id} is in front of the wall to the west`);
      assert.ok(inFront(east, each), `${each.id} is behind the wall to the east`);
    }
  });

  it("goes by the middles where an actor walks through something", () => {
    const crate = actor("crate", 2, 2, 0);
    const at = (x: number) => ({ ...crate, area: { ...crate.area, x0: crate.area.x0 + x, x1: crate.area.x1 + x } });
    assert.ok(inFront(crate, at(-8)));
    assert.ok(inFront(at(8), crate));
  });

  it("gives everything a number, also when three planks hide each other in a circle", () => {
    const plank = (x0: number, y0: number, bottom: number, x1: number, y1: number, top: number): Box =>
      ({ area: { x0, y0, x1, y1 }, bottom, top });
    const circle = [plank(0, 40, 40, 100, 50, 50), plank(40, 0, 0, 50, 100, 10), plank(50, 30, 0, 60, 40, 100)];
    assert.deepEqual([...drawOrder(circle, view)].sort(), [0, 1, 2]);
  });
});

describe("a flat map", () => {
  it("is drawn at the same places and in the same order as by drawIsoTilemap", () => {
    const map = createIsoTilemap({ width: 6, height: 5, tileW: 64, tileH: 32 });
    setIsoTileTexture(map, 1, 7);
    for (let gy = 0; gy < 5; gy++) for (let gx = 0; gx < 6; gx++) setIsoTile(map, gx, gy, 1);
    const old = recordFrame(() => drawIsoTilemap(map)).sprites
      .map((sprite, i) => ({ ...sprite, i })).sort((a, b) => a.layer - b.layer || a.i - b.i);

    const parts = tileParts({ id: "yard", area: tileArea(0, 0, 6, 5), bottom: -16, top: 0 });
    const order = drawOrder(parts, view);
    const place = new Map(parts.map(({ area }, i) => {
      const { x, y } = spaceToPixels(area.x0 + 32, area.y0 + 32, 0, view);
      return [`${x - 32} ${y - 16}`, order[i]];
    }));
    assert.equal(place.size, 30);
    let pairs = 0;
    old.forEach((back, i) => old.slice(i + 1).forEach((front) => {
      if (Math.abs(back.x - front.x) >= 64 || Math.abs(back.y - front.y) >= 32) return;
      assert.ok(place.get(`${back.x} ${back.y}`)! < place.get(`${front.x} ${front.y}`)!, `${front.x} ${front.y}`);
      pairs++;
    }));
    assert.equal(pairs, 5 * 5 + 6 * 4);
  });
});

describe("cutaway", () => {
  const solids = [yard, bridge, wall];
  const opened = (show: Volume[]) => cutaway(solids, show, view).cut.map(({ id, area }) => [id, area.x0 / T, area.y0 / T]);

  it("opens the bridge over an actor and the wall in front of it, and nothing for one on the bridge", () => {
    // A point s units further east, south and up is at the same pixel. The bridge is 16 to 128 above some point of the
    // body. At (2, 2) the body has x from 144 to 176 and gets to the bridge, x from 192 to 256, after 16 to 112.
    // Its y is then from 160 to 288, which is on the tiles 2, 3 and 4. The others are worked out in the same way.
    assert.deepEqual(opened([actor("hero", 0, 0, 0)]), []);
    assert.deepEqual(opened([actor("hero", 2, 2, 0)]), [["bridge", 3, 2], ["bridge", 3, 3], ["bridge", 3, 4]]);
    assert.deepEqual(opened([actor("hero", 3, 3, 0)]), [["bridge", 3, 3], ["bridge", 3, 4], ["wall", 4, 3], ["wall", 4, 4]]);
    assert.deepEqual(opened([actor("hero", 3, 3, 128)]), []);
    assert.deepEqual(opened([]), []);
  });

  it("keeps the floor under someone on the bridge, and opens the rest", () => {
    // Someone under the bridge at (2, 2) needs the tiles 2, 3 and 4 open, as above.
    const under = actor("guard", 2, 2, 0);
    const openedFor = (...stands: Volume[]) => cutaway(solids, [under, ...stands], view, stands).cut.map(({ area }) => area.y0 / T);
    assert.deepEqual(openedFor(), [2, 3, 4]);
    assert.deepEqual(openedFor(actor("hero", 3, 3, 128)), [2, 4]);
    // In the air over the bridge, or on the ground below it, nobody stands on it.
    assert.deepEqual(openedFor(actor("bat", 3, 3, 144)), [2, 3, 4]);
    assert.deepEqual(cutaway(solids, [under], view, [actor("hero", 3, 3, 0)]).cut.length, 3);
  });

  it("changes nothing that hides nobody, and leaves the space alone", () => {
    const before = JSON.stringify(solids);
    const opened = cutaway(solids, [actor("hero", 2, 2, 0)], view);
    assert.deepEqual(opened.solids.map((solid, i) => solid === solids[i]), [true, false, true]);
    assert.deepEqual(opened.solids[1].holes, [tileArea(3, 6), tileArea(3, 2), tileArea(3, 3), tileArea(3, 4)]);
    assert.equal(JSON.stringify(solids), before);
  });
});

describe("pickSpots", () => {
  const solids = [yard, bridge, wall];
  const at = (x: number, y: number, z: number, from: readonly Volume[] = solids) => {
    const pixel = spaceToPixels(x, y, z, view);
    return pickSpots(from, pixel.x, pixel.y, view).map(({ surface, gx, gy }) => `${surface} ${gx} ${gy}`);
  };

  it("gives the bridge first and then the yard behind it, or only the yard through the hole", () => {
    assert.deepEqual(at(3.5 * T, 2.5 * T, 128), ["bridge 3 2", "yard 1 0"]);
    assert.deepEqual(at(3.5 * T, 6.5 * T, 128), ["yard 1 4"]);
  });

  it("gives what is seen on the sides of a wall, a floor and a hole", () => {
    // Half way up the east side of the wall. The yard behind it is hidden, and comes second.
    assert.deepEqual(at(4 * T + 15.5, 3.5 * T, 32), ["wall 4 3", "yard 3 3"]);
    // The south edge of the bridge, 16 high, belongs to its last tile.
    assert.deepEqual(at(3.5 * T, 8 * T - 0.5, 120), ["bridge 3 7", "yard 1 6"]);
    // The north side of the hole faces the viewer. It is the edge of tile (3, 5).
    assert.deepEqual(at(3.5 * T, 6 * T - 0.5, 120), ["bridge 3 5", "yard 1 4"]);
  });

  it("goes through what was cut away", () => {
    const hero = actor("hero", 2, 2, 0);
    assert.deepEqual(at(3.5 * T, 3.5 * T, 128), ["bridge 3 3", "yard 1 1"]);
    assert.deepEqual(at(3.5 * T, 3.5 * T, 128, cutaway(solids, [hero], view).solids), ["yard 1 1"]);
  });

  it("gives an edge between two tiles or two floors to one of them, for any order of the data", () => {
    const [west, east] = [tileArea(0, 0), tileArea(1, 0)].map((area, i): Volume => ({ id: `floor.${i}`, area, bottom: 0, top: 8 }));
    for (const data of [[west, east], [east, west]]) {
      // The side of the west floor is behind the first unit of the east one.
      assert.deepEqual(at(T, 32, 8, data), ["floor.1 1 0", "floor.0 0 0"]);
      assert.deepEqual(at(T - 1, 32, 8, data), ["floor.0 0 0"]);
    }
    const same = [{ ...west, id: "b" }, { ...west, id: "a" }];
    assert.deepEqual(at(32, 32, 8, same), ["a 0 0", "b 0 0"]);
    assert.deepEqual(at(3 * T, 3 * T, 0, [yard]), ["yard 3 3"]);
  });
});
