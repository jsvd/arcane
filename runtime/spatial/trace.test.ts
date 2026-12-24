import { describe, it, assert } from "../testing/harness.ts";
import { checkLine, lineOverlay, traceSegment, TRACE_LIMIT } from "./index.ts";
import type { Area, Point3, Volume } from "./index.ts";

// Expected values are worked out by hand.
const at = (x: number, y: number, z: number): Point3 => ({ x, y, z });
const area = (x0: number, y0: number, x1: number, y1: number): Area => ({ x0, y0, x1, y1 });
const crate: Volume = { id: "crate", area: area(10, 10, 20, 20), bottom: 0, top: 8 };
const [WEST, EAST, NORTH, SOUTH, UP, DOWN] =
  [at(-1, 0, 0), at(1, 0, 0), at(0, -1, 0), at(0, 1, 0), at(0, 0, 1), at(0, 0, -1)];

const hits = (volumes: readonly Volume[], from: Point3, to: Point3) =>
  traceSegment(volumes, from, to).map(({ volume, at, exit, normal }) => [volume.id, at, exit, normal]);

describe("traceSegment", () => {
  // The crate holds its lower faces x = 10, y = 10 and z = 0. The faces x = 20, y = 20 and z = 8 are outside.
  const cases: [string, Point3, Point3, [Point3, Point3, Point3 | null] | null][] = [
    ["goes in from the west", at(0, 15, 4), at(30, 15, 4), [at(10, 15, 4), at(20, 15, 4), WEST]],
    ["goes in from the east", at(30, 15, 4), at(0, 15, 4), [at(20, 15, 4), at(10, 15, 4), EAST]],
    ["goes in from the north", at(15, 0, 4), at(15, 30, 4), [at(15, 10, 4), at(15, 20, 4), NORTH]],
    ["goes in from the south", at(15, 30, 4), at(15, 0, 4), [at(15, 20, 4), at(15, 10, 4), SOUTH]],
    ["drops onto the top", at(15, 15, 20), at(15, 15, -5), [at(15, 15, 8), at(15, 15, 0), UP]],
    ["comes from below", at(15, 15, -5), at(15, 15, 20), [at(15, 15, 0), at(15, 15, 8), DOWN]],
    ["starts on the top and goes down", at(15, 15, 8), at(15, 15, 4), [at(15, 15, 8), at(15, 15, 4), UP]],
    ["starts inside", at(15, 15, 4), at(30, 15, 4), [at(15, 15, 4), at(20, 15, 4), null]],
    ["ends inside", at(0, 15, 4), at(12, 15, 4), [at(10, 15, 4), at(12, 15, 4), WEST]],
    ["stays inside", at(12, 12, 1), at(18, 14, 5), [at(12, 12, 1), at(18, 14, 5), null]],
    ["goes in between whole units", at(0, 11, 0), at(30, 12, 1), [at(10, 34 / 3, 1 / 3), at(20, 35 / 3, 2 / 3), WEST]],
    ["passes over", at(0, 15, 9), at(30, 15, 9), null],
    ["stops short", at(0, 15, 4), at(9, 15, 4), null],

    ["ends on the west face, which belongs to the crate", at(0, 15, 4), at(10, 15, 4), [at(10, 15, 4), at(10, 15, 4), WEST]],
    ["ends on the east face, which does not", at(30, 15, 4), at(20, 15, 4), null],
    ["ends on the top", at(15, 15, 20), at(15, 15, 8), null],
    ["ends on the underside", at(15, 15, -5), at(15, 15, 0), [at(15, 15, 0), at(15, 15, 0), DOWN]],
    ["runs along the top", at(0, 15, 8), at(30, 15, 8), null],
    ["runs along the underside", at(0, 15, 0), at(30, 15, 0), [at(10, 15, 0), at(20, 15, 0), WEST]],
    ["runs along the north face", at(0, 10, 4), at(30, 10, 4), [at(10, 10, 4), at(20, 10, 4), WEST]],
    ["runs along the south face", at(0, 20, 4), at(30, 20, 4), null],

    ["goes in at an edge", at(0, 0, 4), at(30, 30, 4), [at(10, 10, 4), at(20, 20, 4), null]],
    ["goes in at a corner", at(5, 5, -5), at(13, 13, 3), [at(10, 10, 0), at(13, 13, 3), null]],
    ["touches the north-west edge, which belongs to the crate", at(5, 15, 4), at(15, 5, 4), [at(10, 10, 4), at(10, 10, 4), WEST]],
    ["touches the south-east edge, which does not", at(15, 25, 4), at(25, 15, 4), null],
    ["touches the north-east edge, which does not", at(15, 5, 4), at(25, 15, 4), null],
    ["touches the edge of the top", at(5, 15, 3), at(15, 15, 13), null],

    ["is a point inside", at(15, 15, 4), at(15, 15, 4), [at(15, 15, 4), at(15, 15, 4), null]],
    ["is a point on the west face", at(10, 15, 4), at(10, 15, 4), [at(10, 15, 4), at(10, 15, 4), null]],
    ["is a point on the top", at(15, 15, 8), at(15, 15, 8), null],
  ];
  for (const [name, from, to, expected] of cases) {
    it(name, () => {
      assert.deepEqual(hits([crate], from, to), expected ? [["crate", ...expected]] : []);
      // The way back meets the same points. Only the normal is another one.
      const back = hits([crate], to, from).map(([id, first, last]) => [id, last, first]);
      assert.deepEqual(back, expected ? [["crate", expected[0], expected[1]]] : []);
    });
  }

  it("sorts by distance, then by ID, for any order of the data", () => {
    const next = { bottom: 0, top: 8, area: area(20, 0, 30, 30) };
    const volumes: Volume[] = [
      { id: "far", ...next }, { ...crate, id: "b" }, { ...crate, id: "a.2" }, { ...crate, id: "a.10" },
    ];
    for (const given of [volumes, [...volumes].reverse()]) {
      const found = traceSegment(given, at(0, 15, 4), at(40, 15, 4));
      assert.deepEqual(found.map(({ volume, t }) => [volume.id, t]), [["a.10", 0.25], ["a.2", 0.25], ["b", 0.25], ["far", 0.5]]);
    }
  });

  it("does not slip through the seam between two walls", () => {
    const walls: Volume[] = [
      { id: "north", area: area(10, 0, 20, 10), bottom: 0, top: 8 },
      { id: "south", area: area(10, 10, 20, 20), bottom: 0, top: 8 },
    ];
    assert.deepEqual(hits(walls, at(0, 10, 4), at(30, 10, 4)), [["south", at(10, 10, 4), at(20, 10, 4), WEST]]);
    assert.deepEqual(hits(walls, at(30, 10, 4), at(0, 10, 4)), [["south", at(20, 10, 4), at(10, 10, 4), EAST]]);
  });

  it("goes through holes and hits what is between them", () => {
    const grate: Volume = {
      id: "grate", area: area(0, 0, 40, 10), bottom: 0, top: 4,
      holes: [area(20, 0, 30, 10), area(5, 0, 10, 10), area(8, 0, 12, 10)],
    };
    assert.deepEqual(hits([grate], at(-10, 5, 2), at(50, 5, 2)), [
      ["grate", at(0, 5, 2), at(5, 5, 2), WEST],
      ["grate", at(12, 5, 2), at(20, 5, 2), WEST],
      ["grate", at(30, 5, 2), at(40, 5, 2), WEST],
    ]);
    // Straight down along x = 20 it is in the hole. Along x = 30 it is not.
    assert.deepEqual(hits([grate], at(20, 5, 9), at(20, 5, -9)), []);
    assert.deepEqual(hits([grate], at(30, 5, 9), at(30, 5, -9)), [["grate", at(30, 5, 4), at(30, 5, 0), UP]]);
    // Into the hole and against its east wall, from above.
    assert.deepEqual(hits([grate], at(24, 5, 8), at(32, 5, 0)), [["grate", at(30, 5, 2), at(32, 5, 0), WEST]]);
  });

  it("does not care whether a corner is made by a box or by a hole", () => {
    const box: Volume = { id: "corner", area: area(10, 10, 20, 20), bottom: 0, top: 8 };
    const cut: Volume = { id: "corner", area: area(10, 0, 20, 20), bottom: 0, top: 8, holes: [area(10, 0, 20, 10)] };
    for (const [from, to] of [[at(5, 5, 4), at(15, 15, 4)], [at(5, 15, 4), at(15, 5, 4)], [at(15, 5, 4), at(5, 15, 4)]]) {
      assert.deepEqual(hits([cut], from, to), hits([box], from, to));
    }
  });

  it("names what is not in whole units, and ends past the limit", () => {
    const refused = (volume: Volume, from: Point3, to: Point3) => {
      try {
        traceSegment([volume], from, to);
        return "accepted";
      } catch (error) {
        return (error as Error).message;
      }
    };
    const [from, to] = [at(0, 0, 0), at(1, 1, 1)];
    assert.equal(refused(crate, from, at(TRACE_LIMIT, -TRACE_LIMIT, 0)), "accepted");
    assert.equal(refused(crate, from, at(TRACE_LIMIT + 1, 0, 0)),
      "The end of a segment must be in whole units of at most 33554432, not (33554433, 0, 0)");
    assert.equal(refused(crate, at(0, 0.5, 0), to),
      "The start of a segment must be in whole units of at most 33554432, not (0, 0.5, 0)");
    const message = '"crate" is not in whole units. Round its box before you trace a segment';
    assert.equal(refused({ ...crate, bottom: 0.1 }, from, to), message);
    assert.equal(refused({ ...crate, holes: [area(0, 0, NaN, 1)] }, from, to), message);
    // Only the ends are limited. A floor can be as large as whole numbers go.
    const world = Number.MAX_SAFE_INTEGER;
    const sea: Volume = { id: "sea", area: area(-world, -world, world, world), bottom: -world, top: 0 };
    assert.deepEqual(hits([sea], at(0, 0, 1), at(3, 0, -2)), [["sea", at(1, 0, 0), at(3, 0, -2), UP]]);
  });

  it("tells apart the closest two fractions that the limit allows, and needs the limit for it", () => {
    // Both faces lie near the end of the longest line. The crossings are (d - 1) / d and (d - 2) / (d - 1),
    // which are 1 / (d * (d - 1)) apart.
    const d = 2 * TRACE_LIMIT;
    const [from, to] = [at(-TRACE_LIMIT, -TRACE_LIMIT, 0), at(TRACE_LIMIT, TRACE_LIMIT - 1, 0)];
    const wide = area(-d, -d, d, d);
    const x: Volume = { id: "x", area: { ...wide, x0: TRACE_LIMIT - 1 }, bottom: 0, top: 1 };
    const y: Volume = { id: "y", area: { ...wide, y0: TRACE_LIMIT - 2 }, bottom: 0, top: 1 };
    const found = traceSegment([x, y], from, to);
    assert.deepEqual(found.map(({ volume }) => volume.id), ["y", "x"]);
    assert.ok(found[0].t < found[1].t);
    // One more bit in each number, and the products of the comparison come out equal.
    const e = 4 * d;
    assert.equal((e - 1) * (e - 1) - (e - 2) * e, 0);
    assert.equal((d - 1) * (d - 1) - (d - 2) * d, 1);
  });
});

describe("checkLine", () => {
  const glass: Volume = { ...crate, id: "glass", passes: ["sight"] };
  const smoke: Volume = { id: "smoke", area: area(30, 0, 40, 40), bottom: 0, top: 50, passes: ["projectile"] };
  const wall: Volume = { id: "wall", area: area(50, 0, 60, 40), bottom: 0, top: 50 };
  const [from, to] = [at(0, 15, 4), at(100, 15, 4)];
  const ask = (volumes: Volume[], kind: string) => {
    const { blocker, passed, reason } = checkLine(volumes, from, to, kind);
    return [blocker?.id ?? null, passed.map(({ id }) => id), reason];
  };

  it("lets each kind through what passes it, and stops at the first thing that does not", () => {
    assert.deepEqual(ask([wall, smoke, glass], "sight"),
      ["smoke", ["glass"], '"smoke" stops sight at (30, 15, 4), on a side facing west after passing "glass"']);
    assert.deepEqual(ask([wall, smoke, glass], "projectile"),
      ["glass", [], '"glass" stops projectile at (10, 15, 4), on a side facing west']);
    assert.deepEqual(ask([wall, smoke], "projectile"),
      ["wall", ["smoke"], '"wall" stops projectile at (50, 15, 4), on a side facing west after passing "smoke"']);
    assert.deepEqual(ask([glass], "sight"), [null, ["glass"], 'Nothing stops sight after passing "glass"']);
    assert.deepEqual(ask([], "sight"), [null, [], "Nothing stops sight"]);
    // A kind that nothing mentions goes through nothing.
    assert.equal(ask([glass], "heat")[0], "glass");
  });

  it("gives the reason for a start inside, an edge and a position between whole units", () => {
    const reason = (a: Point3, b: Point3) => checkLine([crate], a, b, "sight").reason;
    assert.equal(reason(at(15, 15, 4), to), '"crate" stops sight right at the start');
    assert.equal(reason(at(0, 0, 4), at(30, 30, 4)), '"crate" stops sight at (10, 10, 4), on an edge');
    assert.equal(reason(at(0, 11, 0), at(30, 12, 1)), '"crate" stops sight at (10, 11.33, 0.33), on a side facing west');
    assert.equal(reason(at(15, 15, 9), at(15, 15, 0)), '"crate" stops sight at (15, 15, 8), on its top');
  });
});

describe("lineOverlay", () => {
  // 1 unit is 1 pixel to the right and half a pixel down along x, and 1 pixel up along z.
  const view = { tileW: 128, tileH: 64, tileZ: 64 };
  const glass: Volume = { ...crate, id: "glass", passes: ["sight"], holes: [area(18, 10, 25, 20)] };
  const wall: Volume = { id: "wall", area: area(30, 10, 40, 20), bottom: 0, top: 8 };
  const other: Volume = { id: "other", area: area(0, 50, 9, 60), bottom: 0, top: 8 };
  const line = checkLine([glass, wall, other], at(0, 10, 4), at(50, 10, 4), "sight");
  const { segments, points } = lineOverlay(line, [glass, wall, other], view);

  it("draws the line up to the blocker and the rest apart", () => {
    // Pixels are x - y and (x + y) / 2 - z - 32, because (0, 0) is the middle of a tile.
    assert.deepEqual(segments.filter(({ role }) => role !== "edge"), [
      { role: "clear", from: { x: -10, y: -31 }, to: { x: 20, y: -16 } },
      { role: "blocked", from: { x: 20, y: -16 }, to: { x: 40, y: -6 } },
    ]);
    assert.deepEqual(points, [
      { role: "passed", id: "glass", x: 0, y: -26 }, { role: "blocker", id: "wall", x: 20, y: -16 },
    ]);
  });

  it("outlines what was met, with the open part of each hole", () => {
    const edges = segments.filter(({ role }) => role === "edge");
    // Glass, its hole and the wall. The other crate was not met.
    assert.equal(edges.length, 36);
    const has = (a: [number, number], b: [number, number]) => edges.some(({ from, to }) =>
      from.x === a[0] && from.y === a[1] && to.x === b[0] && to.y === b[1]);
    assert.ok(has([0, -22], [0, -30]), "the corner (10, 10) of the glass, from z = 0 to 8");
    assert.ok(has([8, -18], [10, -17]), "the hole ends at x = 20 with the glass, not at 25");
  });

  it("draws one free line when nothing blocks", () => {
    const free = lineOverlay(checkLine([], at(0, 0, 0), at(10, 0, 0), "sight"), [], view);
    assert.deepEqual(free, { segments: [{ role: "clear", from: { x: 0, y: -32 }, to: { x: 10, y: -27 } }], points: [] });
  });
});
