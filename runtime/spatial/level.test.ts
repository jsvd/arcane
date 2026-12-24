import { describe, it, assert } from "../testing/harness.ts";
import { createRng, encodeSnapshot } from "../state/index.ts";
import { clearance, compileLevel, levelProblems, spaceProblems, surfaceBelow, tileArea } from "./index.ts";
import type { Level, LevelProblem, LevelSource } from "./index.ts";

// Two rooms beside each other. The hall is one step lower and joined to the cellar by a ramp. T is 64.
const cellar: LevelSource = {
  legend: { ".": "floor", "o": "hole", "#": { name: "wall", height: 128 }, "=": { name: "bars", height: 96, passes: ["sight"] } },
  rooms: [
    { id: "cellar", at: [2, 3], z: 32, map: ["#####", "#..o#", "#...=", "##.##"] },
    { id: "hall", at: [2, 7], map: ["......", "......"] },
  ],
  blocks: [{ id: "crate", room: "hall", at: [4.5, 0.25], size: [1, 0.5], base: 8, height: 40 }],
  connections: [{ id: "ramp", kind: "stairs", path: [{ room: "cellar", at: [2, 3] }, { room: "hall", at: [2, 0] }] }],
  walker: { height: 96, uses: ["stairs"] },
  entrance: { id: "door", room: "hall", at: [0, 1] },
  exits: [{ id: "vault", room: "cellar", at: [1, 1] }],
  places: [{ id: "rat", room: "cellar", at: [3, 2] }],
};
const edit = (changes: Partial<LevelSource>): LevelSource => ({ ...cellar, ...changes });
const [cellarRoom, hallRoom] = cellar.rooms;
const [ramp] = cellar.connections!;
const [crate] = cellar.blocks!;

describe("compileLevel", () => {
  it("makes one floor for each room, one solid for each kind of wall, and the blocks", () => {
    const { space, places } = compileLevel(cellar);
    assert.deepEqual(space.solids, [
      { id: "cellar", area: tileArea(2, 3, 5, 4), bottom: 16, top: 32, holes: [tileArea(5, 4)] },
      { id: "hall", area: tileArea(2, 7, 6, 2), bottom: -16, top: 0 },
      {
        id: "cellar.wall", area: tileArea(2, 3, 5, 4), bottom: 32, top: 160,
        // The inside, the bars and the way out.
        holes: [tileArea(3, 4, 3, 2), tileArea(6, 5), tileArea(4, 6)],
      },
      {
        id: "cellar.bars", area: tileArea(2, 3, 5, 4), bottom: 32, top: 128, passes: ["sight"],
        holes: [tileArea(2, 3, 5, 2), tileArea(2, 5, 4, 2), tileArea(6, 6)],
      },
      { id: "crate", area: { x0: 416, y0: 464, x1: 480, y1: 496 }, bottom: 8, top: 48 },
    ]);
    assert.deepEqual(space.connections, [
      { id: "ramp", kind: "stairs", path: [{ surface: "cellar", area: tileArea(4, 6) }, { surface: "hall", area: tileArea(4, 7) }] },
    ]);
    assert.deepEqual(places, {
      door: { surface: "hall", gx: 2, gy: 8 },
      vault: { surface: "cellar", gx: 3, gy: 4 },
      rat: { surface: "cellar", gx: 5, gy: 5 },
    });
    assert.deepEqual(spaceProblems(space), []);
  });

  it("gives the same level again, also from a source that was saved as JSON", () => {
    const source = edit({ decoration: [{ id: "moss", room: "cellar", density: 0.5 }] });
    assert.equal(JSON.stringify(compileLevel(source)), JSON.stringify(compileLevel(source)));
    assert.deepEqual(compileLevel(JSON.parse(JSON.stringify(source))), compileLevel(source));
  });

  it("shares no object with its source or between two of its parts", () => {
    const step = { ...crate, id: "step", at: [0, 0], size: [1, 1], base: 0, passes: ["sight"] } as const;
    const source = edit({ blocks: [crate, step], connections: [ramp, { id: "up", kind: "stairs", path: [{ room: "hall", at: [1, 0] }, "step"] }] });
    const level = compileLevel(source);
    // A snapshot writes an object that it has seen before as a reference.
    assert.equal(encodeSnapshot(level), encodeSnapshot(JSON.parse(JSON.stringify(level))));
    const passes = [...level.space.solids, ...source.blocks!].flatMap((solid) => solid.passes ? [solid.passes] : []);
    assert.equal(new Set([...passes, (source.legend["="] as { passes: readonly string[] }).passes]).size, 4);
  });

  it("keeps the ID of a wall when the map around it changes", () => {
    const map = ["######", "#..o.#", "#....=", "##.###"];
    const { space } = compileLevel(edit({ rooms: [{ ...cellarRoom, map }, hallRoom] }));
    assert.deepEqual(space.solids.map(({ id }) => id), ["cellar", "hall", "cellar.wall", "cellar.bars", "crate"]);
  });

  it("puts on each tile of random maps what its character stands for", () => {
    const rng = createRng(34);
    for (let run = 0; run < 200; run++) {
      const [columns, rows] = [rng.int(1, 7), rng.int(1, 7)];
      const lines = Array.from({ length: rows }, () => Array.from({ length: columns }, () => rng.pick([".", ".", "o", "#", "="])));
      lines[0][0] = ".";
      const { space } = compileLevel({
        legend: cellar.legend, walker: { height: 1 }, exits: [],
        rooms: [{ id: "room", map: lines.map((line) => line.join("")) }],
        entrance: { id: "in", room: "room", at: [0, 0] },
      });
      lines.forEach((line, gy) => line.forEach((char, gx) => {
        const [x, y] = [gx * 64 + 32, gy * 64 + 32];
        const name = `run ${run}, tile (${gx}, ${gy}) "${char}"`;
        assert.equal(surfaceBelow(space.solids, x, y, 0)?.id, char === "o" ? undefined : "room", name);
        const wall = char === "#" ? "room.wall" : char === "=" ? "room.bars" : undefined;
        assert.equal(clearance(space.solids, tileArea(gx, gy), 0)?.blocker.id, wall, name);
      }));
    }
  });

  it("throws with every problem and where it is", () => {
    const source = edit({
      blocks: [{ ...crate, at: [1, 1] }, { ...crate, id: "chest", at: [1.25, 1] }],
      exits: [{ id: "vault", room: "cellar", at: [0, 1] }],
    });
    assert.throws(() => compileLevel(source), new RegExp([
      "The level has 2 problems:",
      '  hall \\(1, 1\\), "chest": It shares space with "crate"',
      '  cellar \\(0, 1\\), "vault": "cellar.wall" is in the way$',
    ].join("\n")));
  });
});

describe("levelProblems", () => {
  type Expected = [LevelProblem["code"], room: string, object: string, at: [number, number], message: string];
  const cases: [string, Partial<LevelSource>, ...Expected[]][] = [
    ["a block in a room that does not exist", { blocks: [{ ...crate, room: "attic", at: [1, 1] }] },
      ["unknown-id", "attic", "crate", [1, 1], 'There is no room "attic"']],
    ["an exit in a room that does not exist", { exits: [{ id: "vault", room: "celar", at: [1, 2] }] },
      ["unknown-id", "celar", "vault", [1, 2], 'There is no room "celar"']],
    ["decoration in a room that does not exist", { decoration: [{ id: "moss", room: "attic", density: 1 }] },
      ["unknown-id", "attic", "moss", [0, 0], 'There is no room "attic"']],
    ["a step that does not exist, at the place before it",
      { connections: [{ ...ramp, path: [ramp.path[0], "step", ramp.path[1]] }] },
      ["unknown-id", "cellar", "ramp", [2, 3], 'There is no block "step" for place 1 of the path']],
    ["a connection to a room that does not exist",
      { connections: [{ ...ramp, path: [ramp.path[0], { room: "hal", at: [2, 0] }] }] },
      ["unknown-id", "hal", "ramp", [2, 0], 'There is no room "hal"']],
    ["one ID for two things", { places: [{ id: "crate", room: "cellar", at: [3, 2] }] },
      ["duplicate-id", "cellar", "crate", [3, 2], '"crate" is used twice']],
    ["a block with the ID of a wall", { blocks: [{ ...crate, id: "cellar.wall" }] },
      ["duplicate-id", "hall", "cellar.wall", [4.5, 0.25], '"cellar.wall" is used twice']],
    ["a character without a meaning, and a short row", { rooms: [cellarRoom, { ...hallRoom, map: ["...~..", ".~..."] }] },
      ["bad-map", "hall", "hall", [5, 1], "Row 1 has 5 tiles, and row 0 has 6"],
      ["bad-map", "hall", "hall", [3, 0], '"~" is not in the legend']],
    ["a room without tiles", { rooms: [cellarRoom, { ...hallRoom, map: [] }] },
      ["bad-map", "hall", "hall", [0, 0], "The map is empty"]],
    ["a position between two units", { blocks: [{ ...crate, at: [4.3, 0] }] },
      ["bad-number", "hall", "crate", [4.3, 0], "The position must be multiples of 1/64, not 4.3, 0"]],
    ["a block without a height", { blocks: [{ ...crate, height: 0 }] },
      ["bad-number", "hall", "crate", [4.5, 0.25], "The height must be whole and above 0, not 0"]],
    ["a density that is no number", { decoration: [{ id: "moss", room: "hall", density: NaN }] },
      ["bad-number", "hall", "moss", [0, 0], "The density must be 0 or more, not NaN"]],

    ["a block in a wall, at the first tile that both take up",
      { blocks: [{ id: "shelf", room: "cellar", at: [1, 2], size: [1, 2], height: 64 }] },
      ["overlap", "cellar", "shelf", [1, 3], 'It shares space with "cellar.wall"']],
    ["a floor that runs into another room", { blocks: [], rooms: [cellarRoom, { ...hallRoom, at: [2, 6], z: 24 }] },
      ["overlap", "hall", "hall", [0, 0], 'It shares space with "cellar"'],
      ["bad-connection", "hall", "ramp", [2, 0], "No way from place 0 to place 1: they have no tiles side by side"],
      ["unreachable-exit", "cellar", "vault", [1, 1], 'The walker cannot get there from "door"']],
    ["an enemy over a hole", { places: [{ id: "rat", room: "cellar", at: [3, 1] }] },
      ["bad-place", "cellar", "rat", [3, 1], '"cellar" does not carry the whole tile (5, 4)']],
    ["an entrance in a block, without blaming the exits", { blocks: [{ ...crate, at: [0, 1] }] },
      ["bad-place", "hall", "door", [0, 1], '"crate" is in the way']],
    ["stairs that are left out", { connections: [] },
      ["unreachable-exit", "cellar", "vault", [1, 1], 'The walker cannot get there from "door"']],
    ["stairs that lead only out", { connections: [{ ...ramp, oneWay: true }] },
      ["unreachable-exit", "cellar", "vault", [1, 1], 'The walker cannot get there from "door"']],
    ["a crate in the only way", { blocks: [{ id: "crate", room: "cellar", at: [2, 3], height: 32 }] },
      ["bad-connection", "hall", "ramp", [2, 0], 'No way from place 0 to place 1: "crate" is in the way'],
      ["unreachable-exit", "cellar", "vault", [1, 1], 'The walker cannot get there from "door"']],
    ["stairs that begin over a hole", { connections: [ramp, { id: "rope", kind: "rope", path: [{ room: "cellar", at: [3, 1] }, { room: "cellar", at: [3, 2] }] }] },
      ["bad-connection", "cellar", "rope", [3, 1], 'Place 0 is not fully on "cellar"']],
    ["stairs with one end", { connections: [{ ...ramp, path: [ramp.path[1]] }] },
      ["bad-connection", "hall", "ramp", [2, 0], "It needs at least two places, not 1"]],
  ];
  for (const [name, changes, ...expected] of cases) {
    it(`finds ${name}`, () => {
      const found = levelProblems(edit(changes)).map(({ code, room, object, at, message }) => [code, room, object, [...at], message]);
      assert.deepEqual(found, expected);
    });
  }

  it("lets solids touch, and lets a block stand in the hole of a floor", () => {
    const pillar = { id: "pillar", room: "cellar", at: [3, 1], base: -100, height: 200 } as const;
    assert.deepEqual(levelProblems(edit({ blocks: [crate, { ...crate, id: "lid", base: 48 }, pillar] })), []);
  });

  it("asks only for room for the walker where the walker may go", () => {
    const pipe = { id: "pipe", room: "hall", at: [5, 0], base: 20, height: 8 } as const;
    const crawl = (kind: string): Partial<LevelSource> => ({
      blocks: [pipe], connections: [ramp, { id: "crawl", kind, path: [{ room: "hall", at: [5, 1] }, { room: "hall", at: [5, 0] }] }],
    });
    assert.deepEqual(levelProblems(edit(crawl("vent"))), []);
    assert.deepEqual(levelProblems(edit(crawl("stairs"))).map(({ object, message }) => [object, message]),
      [["crawl", 'No way from place 0 to place 1: "pipe" is in the way']]);
  });
});

describe("decoration", () => {
  const moss = (density: number, seed?: number) => ({ id: "moss", room: "cellar", density, ...(seed === undefined ? {} : { seed }) });
  const scattered = (...decoration: NonNullable<LevelSource["decoration"]>) => compileLevel(edit({ decoration })).decoration;
  const tiles = ({ decoration: [layer] }: Pick<Level, "decoration">) => layer.pieces.map(({ gx, gy }) => `${gx},${gy}`);

  // The cellar has 6 floor tiles. The vault, the rat and the end of the ramp are on 3 of them.
  const FREE = ["4,4", "3,5", "4,5"];

  it("stops when the space runs out, and says how many it wanted", () => {
    for (const [density, wanted, placed] of [[0, 0, 0], [0.3, 2, 2], [0.5, 3, 3], [1, 6, 3], [1000, 6000, 3], [1e300, 6e300, 3]]) {
      const [layer] = scattered(moss(density));
      assert.equal(layer.wanted, wanted);
      assert.equal(layer.pieces.length, placed, `density ${density}`);
    }
    assert.deepEqual(tiles({ decoration: scattered(moss(5)) }).sort(), [...FREE].sort());
  });

  it("lies on free tiles, each piece inside its own", () => {
    for (let seed = 0; seed < 50; seed++) {
      const decoration = scattered(moss(5, seed));
      assert.deepEqual(tiles({ decoration }).sort(), [...FREE].sort());
      for (const { surface, gx, gy, x, y, z } of decoration[0].pieces) {
        assert.deepEqual([surface, x >> 6, y >> 6, z], ["cellar", gx, gy, 32]);
      }
    }
  });

  it("adds pieces for a higher density and moves none", () => {
    const most = scattered(moss(0.5))[0].pieces;
    for (const [density, count] of [[0, 0], [0.17, 1], [0.34, 2]]) {
      assert.deepEqual(scattered(moss(density))[0].pieces, most.slice(0, count));
    }
  });

  it("does not depend on other layers, and differs from them", () => {
    const web = { id: "web", room: "cellar", density: 5 };
    const [alone] = scattered(moss(5));
    assert.deepEqual(scattered(web, moss(5))[1], alone);
    assert.notDeepEqual(scattered(web)[0].pieces, alone.pieces);
    assert.notDeepEqual(scattered(moss(5, 1))[0].pieces, alone.pieces);
  });

  it("only makes room for a new object, and leaves the other pieces where they are", () => {
    const before = scattered(moss(5))[0].pieces;
    const chest = { id: "chest", room: "cellar", at: [1, 2], size: [0.5, 0.5], height: 32 } as const;
    const after = compileLevel(edit({ blocks: [chest], decoration: [moss(5)] })).decoration[0].pieces;
    assert.deepEqual(after, before.filter(({ gx, gy }) => !(gx === 3 && gy === 5)));
    assert.equal(after.length, 2);
  });
});
