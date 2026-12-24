import { describe, it, assert } from "../testing/harness.ts";
import type { PackDefinition } from "../rendering/atlas.ts";
import { buildAssets, generateSource } from "./build.ts";
import type { Adapter, Workspace } from "./build.ts";
import { createImage, pixel } from "./image.ts";
import type { Image } from "./image.ts";
import { AssetError } from "./manifest.ts";
import { sheetProblems } from "./sheet.ts";

// Three frames of 4 x 4 pixels. The feet are on the last row.
const IMP = `An imp
= stand
.rr.
.er.
.rr.
.r..
= hop, wings out
r..r
.er.
.rr.
.r..
= cheer
.rr.
.er.
rrrr
.r..
`;
const RED = "#c02020";
const EYE = "#ffff40";

type Loose = Record<string, any>;

/** The manifest as plain data, so that tests can break it. */
function imp(): Loose {
  return {
    format: "arcane.assets", version: 1, id: "imp",
    frame: { w: 4, h: 4 }, padding: 1, pivot: { x: 2, y: 4 }, alpha: "hard",
    requires: { points: ["hand"], shapes: ["body"] },
    sources: {
      drawn: {
        license: "CC0-1.0", origin: "Drawn for this test",
        generator: "pixel-text", version: "1", inputs: ["imp.txt"], params: { colors: { r: RED, e: EYE } },
        channels: { emissive: "glow" },
      },
      glow: {
        license: "CC0-1.0", origin: "The eyes",
        generator: "pixel-text", version: "1", inputs: ["imp.txt"], params: { colors: { e: EYE }, others: "transparent" },
      },
    },
    sprites: {
      stand: {
        source: "drawn", cells: [0], grounded: true,
        points: { hand: { x: 3, y: 2 } }, shapes: { body: { x: 1, y: 0, w: 2, h: 4 } },
      },
      hop: {
        source: "drawn", cells: [1, 2], fps: 4, loop: true, grounded: true,
        points: { hand: [{ x: 4, y: 0 }, { x: 4, y: 2 }] }, shapes: { body: { x: 2, y: 2, radius: 2 } },
      },
    },
  };
}

type Disk = Map<string, string | Image>;

/** Files in memory. `failAt` makes one write or removal fail, counted from 1. */
function workspace(disk: Disk, failAt = Infinity): Workspace {
  let left = failAt;
  const change = () => { if (--left === 0) throw new Error("the disk is full"); };
  const hash = (content: string | Image): string => {
    const bytes = typeof content === "string"
      ? [...content].map((letter) => letter.codePointAt(0)!)
      : [content.width, content.height, ...content.data];
    let [a, b] = [0x811c9dc5, 0x12345678];
    for (const byte of bytes) {
      a = Math.imul(a ^ byte, 0x01000193) >>> 0;
      b = Math.imul(b ^ byte, 0x5bd1e995) >>> 0;
      b ^= b >>> 13;
    }
    return [a, b].map((part) => (part >>> 0).toString(16).padStart(8, "0")).join("");
  };
  const read = <T>(path: string, wanted: (content: string | Image) => boolean) => {
    const content = disk.get(path);
    return content !== undefined && wanted(content) ? content as T : null;
  };
  return {
    text: (path) => read<string>(path, (content) => typeof content === "string"),
    image: (path) => read<Image>(path, (content) => typeof content !== "string"),
    write: (path, content) => { change(); disk.set(path, content); },
    remove: (path) => { change(); disk.delete(path); },
    list: (folder) => [...disk.keys()].filter((path) => path.startsWith(`${folder}/`)).map((path) => path.slice(folder.length + 1)),
    hash,
  };
}

function start(manifest: Loose = imp(), text = IMP): Disk {
  return new Map<string, string | Image>([["imp.assets.json", JSON.stringify(manifest)], ["imp.txt", text]]);
}

const build = (disk: Disk) => buildAssets(workspace(disk), "imp.assets.json");
const edit = (disk: Disk, change: (manifest: Loose) => void) => {
  const manifest = JSON.parse(disk.get("imp.assets.json") as string);
  change(manifest);
  disk.set("imp.assets.json", JSON.stringify(manifest));
};

function problemsOf(work: () => unknown): readonly string[] {
  try {
    work();
  } catch (error) {
    if (error instanceof AssetError) return error.problems;
    throw error;
  }
  return [];
}

const built = (disk: Disk) => new Map([...disk].filter(([path]) => path.startsWith("built/")));

/** What a game gets when it imports the module: the definition and the pixels of the sheets that it names. */
function load(disk: Disk): { definition: PackDefinition; sheets: (Image | undefined)[] } {
  const text = disk.get("built/imp.ts") as string;
  const definition = new Function(text.replace("export const imp =", "return"))() as PackDefinition;
  return { definition, sheets: [definition.primarySheet, definition.channels?.emissive].map((file) => disk.get(`built/${file}`) as Image | undefined) };
}

/** A picture as text, to compare with a drawing. */
function draw(image: Image, x: number, y: number): string[] {
  const letters: Record<string, string> = { "0,0,0,0": ".", "192,32,32,255": "r", "255,255,64,255": "e", "0,0,255,255": "B" };
  return Array.from({ length: 4 }, (_, row) => Array.from({ length: 4 }, (_, column) =>
    letters[pixel(image, x + column, y + row).join()] ?? "?").join(""));
}

describe("a built sheet", () => {
  it("has every frame at the place that the definition gives", () => {
    const disk = start();
    const { definition } = build(disk);
    // Two columns. Each frame has one pixel of padding on every side.
    assert.deepEqual([definition.sheetWidth, definition.sheetHeight], [12, 12]);
    const body = { x: 2, y: 2, radius: 2 };
    const pivot = { x: 2, y: 4 };
    assert.deepEqual(definition.sprites, {
      stand: { frames: [{ x: 1, y: 1, w: 4, h: 4, pivot, points: { hand: { x: 3, y: 2 } }, shapes: { body: { x: 1, y: 0, w: 2, h: 4 } } }] },
      hop: {
        frames: [
          { x: 7, y: 1, w: 4, h: 4, pivot, points: { hand: { x: 4, y: 0 } }, shapes: { body } },
          { x: 1, y: 7, w: 4, h: 4, pivot, points: { hand: { x: 4, y: 2 } }, shapes: { body } },
        ],
        fps: 4, loop: true,
      },
    });
    const { definition: imported, sheets: [color, emissive] } = load(disk);
    assert.deepEqual(imported, definition);
    assert.deepEqual(draw(color!, 1, 1), [".rr.", ".er.", ".rr.", ".r.."]);
    assert.deepEqual(draw(color!, 7, 1), ["r..r", ".er.", ".rr.", ".r.."]);
    assert.deepEqual(draw(color!, 1, 7), [".rr.", ".er.", "rrrr", ".r.."]);
    assert.deepEqual(draw(emissive!, 7, 1), ["....", ".e..", "....", "...."]);
  });

  it("takes cells from a sheet with a border and gaps, such as a catalog pack", () => {
    const disk = start();
    // 2 pixels of border and 1 between cells: the second cell of the second row is at (7, 7).
    const pack = createImage(13, 13);
    for (const [x, y] of [[7, 7], [10, 10]]) pack.data.set([0, 0, 255, 255], (y * 13 + x) * 4);
    disk.set("pack.png", pack);
    edit(disk, (manifest) => {
      manifest.sources.pack = { license: "CC0-1.0", origin: "https://example.com/pack", file: "pack.png", grid: { x: 2, y: 2, spacing: 1 } };
      manifest.sprites = { gem: { ...manifest.sprites.stand, source: "pack", cells: [3] } };
    });
    build(disk);
    assert.deepEqual(draw(load(disk).sheets[0]!, 1, 1), ["B...", "....", "....", "...B"]);
  });

  it("gives sources without normals a flat surface where they are visible", () => {
    const disk = start();
    const normals = createImage(4, 4);
    for (let i = 0; i < 16; i++) normals.data.set([128, 255, 128, 255], i * 4);
    const square = createImage(4, 4);
    square.data.fill(255);
    disk.set("square.png", square).set("normals.png", normals);
    edit(disk, (manifest) => {
      const by = { license: "CC0-1.0", origin: "Test" };
      manifest.sources.square = { ...by, file: "square.png", channels: { normal: "normals" } };
      manifest.sources.normals = { ...by, file: "normals.png" };
      manifest.sprites.block = { ...manifest.sprites.stand, source: "square" };
    });
    const sheet = disk.get(`built/${build(disk).definition.channels!.normal}`) as Image;
    assert.deepEqual(pixel(sheet, 2, 1), [128, 128, 255, 255]);
    assert.deepEqual(pixel(sheet, 1, 1), [0, 0, 0, 0]);
    // The square is the fourth cell, at (7, 7).
    assert.deepEqual(pixel(sheet, 7, 7), [128, 255, 128, 255]);
  });
});

describe("validation", () => {
  const cases: [string, (manifest: Loose, disk: Disk) => void, RegExp][] = [
    ["a source that is not cut into whole frames", (m) => { m.frame.w = 3; }, /line 3: 4 pixels in a frame that is 3 wide/],
    ["an image of the wrong size", (m, disk) => {
      disk.set("odd.png", createImage(9, 4));
      m.sources.drawn = { license: "x", origin: "x", file: "odd.png" };
    }, /^sources\.drawn: 9 x 4 pixels is not a whole number of 4 x 4 frames$/],
    ["a cell that does not exist", (m) => { m.sprites.hop.cells = [1, 3]; }, /^sprites\.hop\.cells: drawn has 3 cells, so there is no cell 3$/],
    ["a pivot as a fraction", (m) => { m.pivot = { x: 0.5, y: 1 }; }, /pivot\.x must be a whole number of pixels from the top-left corner of the frame, not 0\.5/],
    ["a pivot with y counted from the bottom", (m) => { m.pivot = { x: 2, y: 0 }; }, /feet end at y 4 and the pivot is at y 0\. The pivot looks as if y were counted from the bottom/],
    ["feet that leave the ground in one frame", (m, disk) => {
      disk.set("imp.txt", IMP.replace("rrrr\n.r..", "rrrr\n...."));
    }, /^sprites\.hop, frame 1 \(drawn cell 2\): the feet end at y 3 and the pivot is at y 4$/],
    ["an attachment outside the frame", (m) => { m.sprites.stand.points.hand.x = 5; }, /^sprites\.stand\.points\.hand is outside the 4 x 4 frame/],
    ["an attachment that one frame does not have", (m) => { m.sprites.hop.points.hand.pop(); }, /^sprites\.hop\.points\.hand has 1 positions for 2 frames$/],
    ["a sprite without a required attachment", (m) => { delete m.sprites.hop.points; }, /^sprites\.hop\.points needs "hand"$/],
    ["a circle that leaves the frame", (m) => { m.sprites.hop.shapes.body.radius = 3; }, /^sprites\.hop\.shapes\.body is outside/],
    ["an empty box", (m) => { m.sprites.stand.shapes.body.w = 0; }, /^sprites\.stand\.shapes\.body is empty$/],
    ["no padding", (m) => { m.padding = 0; }, /^padding must be a whole number from 1/],
    ["an empty frame", (m, disk) => { disk.set("imp.txt", `${IMP}= gone\n${"....\n".repeat(4)}`); m.sprites.hop.cells = [1, 3]; }, /frame 1 \(drawn cell 3\) has no visible pixel/],
    ["a half transparent pixel in pixel art", (m) => { m.sources.drawn.params.colors.r = "#c0202080"; }, /pixel \(1, 0\) has alpha 128/],
    ["light where nothing is visible", (m) => { m.sources.drawn.params = { colors: { r: RED }, others: "transparent" }; }, /emissive pixel \(1, 1\) gives off light/],
    ["normals that point away", (m) => { m.sources.drawn.channels = { normal: "glow" }; }, /normal pixel \(1, 0\) is not a direction toward the viewer: 0, 0, 0/],
    ["no license", (m) => { delete m.sources.glow.license; }, /^sources\.glow\.license must be the license/],
    ["a misspelled field", (m) => { m.sprites.hop.ground = true; }, /^sprites\.hop\.ground is not a field/],
    ["a file outside the folder", (m) => { m.sources.drawn.inputs = ["../secret.txt"]; }, /^sources\.drawn\.inputs must be/],
    ["a letter without a color", (m) => { delete m.sources.drawn.params.colors.e; }, /pixel-text failed: imp\.txt, line 4: "e" has no color/],
    ["another version of a generator", (m) => { m.sources.drawn.version = "0"; }, /this engine has pixel-text 1, not 0/],
    ["sources that need each other", (m) => { m.sources.drawn.inputs = ["glow"]; m.sources.glow.inputs = ["drawn"]; }, /is made from itself: drawn -> glow -> drawn/],
  ];
  for (const [name, breakIt, expected] of cases) {
    it(`refuses ${name} and keeps the last build`, () => {
      const disk = start();
      build(disk);
      const before = built(disk);
      edit(disk, (manifest) => breakIt(manifest, disk));
      const problems = problemsOf(() => build(disk));
      assert.ok(problems.some((problem) => expected.test(problem)), `expected ${expected}, got ${JSON.stringify(problems)}`);
      assert.deepEqual(built(disk), before);
    });
  }

  it("lists all problems at once", () => {
    const manifest = imp();
    manifest.sprites.stand.points.hand.x = 9;
    manifest.sprites.hop.shapes.body.radius = 9;
    assert.equal(problemsOf(() => build(start(manifest))).length, 2);
  });

  it("sees frames in a sheet that touch, overlap or bleed", () => {
    const at = (x: number, y = 1) => ({ x, y, w: 2, h: 2 });
    const def = (...frames: PackDefinition["sprites"][string][]): PackDefinition =>
      ({ id: "x", primarySheet: "", sheetWidth: 8, sheetHeight: 4, sprites: Object.fromEntries(frames.map((frame, i) => [`s${i}`, frame])) });
    const sheet = createImage(8, 4);
    assert.deepEqual(sheetProblems(def(at(1), at(5)), sheet, 1), []);
    assert.ok(/^s0, frame 0 and s1, frame 0 are closer than 1 pixels/.test(sheetProblems(def(at(1), at(3)), sheet, 1)[0]));
    assert.ok(/^s0, frame 0 is closer than 1 pixels to the edge/.test(sheetProblems(def(at(0)), sheet, 1)[0]));
    sheet.data[(2 * 8 + 3) * 4 + 3] = 1;
    assert.ok(/visible pixel at \(3, 2\)/.test(sheetProblems(def(at(1)), sheet, 1)[0]));
  });
});

describe("a second build", () => {
  it("makes and writes nothing", () => {
    const disk = start();
    build(disk);
    const { made, changed, kept } = build(disk);
    assert.deepEqual([made, changed], [[], []]);
    assert.deepEqual(kept, ["source drawn", "source glow", "sheet color", "sheet emissive"]);
  });

  it("makes only what depends on the changed file", () => {
    const disk = start();
    edit(disk, (manifest) => {
      manifest.sources.other = { ...manifest.sources.drawn, inputs: ["other.txt"], channels: undefined };
      manifest.sprites.other = { ...manifest.sprites.stand, source: "other" };
    });
    disk.set("other.txt", IMP);
    build(disk);
    const emissive = load(disk).definition.channels!.emissive;

    disk.set("other.txt", IMP.replace(".rr.", ".r.."));
    assert.deepEqual(build(disk).made, ["source other", "sheet color"]);
    assert.equal(load(disk).definition.channels!.emissive, emissive);

    edit(disk, (manifest) => { manifest.sources.glow.params.colors.e = "#40ff40"; });
    assert.deepEqual(build(disk).made, ["source glow", "sheet emissive"]);
  });

  it("stops where the pixels stay the same", () => {
    const disk = start();
    build(disk);
    disk.set("imp.txt", `A new note\n${IMP}`);
    const { made, changed } = build(disk);
    assert.deepEqual(made, ["source drawn", "source glow"]);
    assert.ok(changed.every((path) => path.startsWith("generated/")), "the game must not reload");
  });

  it("moves a point without making a sheet", () => {
    const disk = start();
    build(disk);
    edit(disk, (manifest) => { manifest.sprites.stand.points.hand.y = 1; });
    assert.deepEqual(build(disk).changed, ["built/imp.ts"]);
  });

  it("repairs a sheet that was changed or deleted", () => {
    const disk = start();
    const { primarySheet } = build(disk).definition;
    const before = built(disk);
    disk.set(`built/${primarySheet}`, createImage(12, 12));
    build(disk);
    assert.deepEqual(built(disk), before);
    disk.delete(`built/${primarySheet}`);
    build(disk);
    assert.deepEqual(built(disk), before);
  });

  it("leaves a whole build behind, wherever the disk fails", () => {
    const changedText = IMP.replaceAll("e", "r").replace(".rr.", ".er.");
    const [old, next] = [IMP, changedText].map((text) => {
      const disk = start(imp(), text);
      build(disk);
      return load(disk);
    });
    const seen = new Set<string>();
    for (let failAt = 1; ; failAt++) {
      const disk = start();
      build(disk);
      disk.set("imp.txt", changedText);
      let failed = false;
      try {
        buildAssets(workspace(disk, failAt), "imp.assets.json");
      } catch {
        failed = true;
      }
      const now = load(disk);
      const which = [old, next].findIndex((one) => JSON.stringify(one.definition) === JSON.stringify(now.definition));
      assert.deepEqual(now, [old, next][which], `write ${failAt}`);
      seen.add(`${failed} ${which}`);
      build(disk);
      assert.deepEqual(load(disk), next, `after write ${failAt}`);
      assert.equal(built(disk).size, 4, "a module, a record and two sheets");
      if (!failed) break;
    }
    assert.deepEqual([...seen].sort(), ["false 1", "true 0", "true 1"]);
  });
});

/** Two cells made by the engine's interpolator, for the fixes below. */
function withBetween(): Disk {
  const manifest = imp();
  manifest.sources.between = {
    license: "CC0-1.0", origin: "Test", generator: "interpolate", version: "1", inputs: ["drawn"],
    params: { method: "follow", pairs: [[0, 0], [2, 2]] },
  };
  manifest.sprites.between = { ...manifest.sprites.hop, source: "between", cells: [0, 1] };
  return start(manifest);
}

/** A hand-made cell: all blue. */
function blue(): Image {
  const image = createImage(4, 4);
  for (let i = 0; i < 16; i++) image.data.set([0, 0, 255, 255], i * 4);
  return image;
}

function addFix(disk: Disk): void {
  disk.set("fix.png", blue());
  edit(disk, (manifest) => { manifest.sources.between.fixes = [{ cell: 1, file: "fix.png", replaces: "" }]; });
  const hash = /set "replaces" to "([0-9a-f]{12})"/.exec(problemsOf(() => build(disk)).join())![1];
  edit(disk, (manifest) => { manifest.sources.between.fixes[0].replaces = hash; });
}

describe("manual fixes", () => {
  const cellInSheet = (disk: Disk, frame: number) => {
    const { definition, sheets: [color] } = load(disk);
    const { x, y } = (definition.sprites.between as { frames: { x: number; y: number }[] }).frames[frame];
    return draw(color!, x, y);
  };

  it("replace one cell and survive a new run of the generator", () => {
    const disk = withBetween();
    addFix(disk);
    build(disk);
    assert.deepEqual(cellInSheet(disk, 0), [".rr.", ".er.", ".rr.", ".r.."]);
    assert.deepEqual(cellInSheet(disk, 1), ["BBBB", "BBBB", "BBBB", "BBBB"]);
    // Another cell changes, so the generator runs again.
    disk.set("imp.txt", IMP.replace(".rr.\n.er.\n.rr.", ".rr.\n.er.\nrrr."));
    assert.ok(build(disk).made.includes("source between"));
    assert.deepEqual(cellInSheet(disk, 0), [".rr.", ".er.", "rrr.", ".r.."]);
    assert.deepEqual(cellInSheet(disk, 1), ["BBBB", "BBBB", "BBBB", "BBBB"]);
  });

  it("stop the build when the cell below them changes", () => {
    const disk = withBetween();
    addFix(disk);
    build(disk);
    const before = built(disk);
    disk.set("imp.txt", IMP.replace("rrrr", "rrr."));
    assert.ok(/fix\.png was made for another version of cell 1/.test(problemsOf(() => build(disk)).join()));
    assert.deepEqual(built(disk), before);
    assert.deepEqual(disk.get("fix.png"), blue());
  });

  it("are not lost when someone edits the generated file itself", () => {
    const disk = withBetween();
    build(disk);
    const byHand = createImage(8, 4);
    byHand.data.fill(255);
    disk.set("generated/imp.between.png", byHand);
    for (const text of [IMP, IMP.replace("rrrr", "rrr.")]) {
      disk.set("imp.txt", text);
      assert.ok(/between\.png was edited by hand/.test(problemsOf(() => build(disk)).join()));
      assert.equal(disk.get("generated/imp.between.png"), byHand);
    }
  });
});

describe("a tool outside the engine", () => {
  /** Stands in for an image model: another picture each time. */
  function model() {
    let calls = 0;
    const adapter: Adapter = {
      name: "imp-model", version: "7",
      generate: async (_inputs, _params, frame) => {
        const image = blue();
        image.data[0] = ++calls;
        assert.deepEqual(frame, { w: 4, h: 4 });
        return image;
      },
    };
    return { adapter, calls: () => calls };
  }
  const withModel = () => {
    const manifest = imp();
    manifest.sources.painted = {
      license: "CC0-1.0", origin: "Test", generator: "imp-model", version: "7", inputs: ["imp.txt"], params: { prompt: "an imp", seed: 3 },
    };
    manifest.sprites.painted = { ...manifest.sprites.stand, source: "painted" };
    return start(manifest);
  };

  it("never runs in a build, which uses the stored result", async () => {
    const disk = withModel();
    const { adapter, calls } = model();
    assert.ok(/a build never runs imp-model.*--generate painted/.test(problemsOf(() => build(disk)).join()));
    await generateSource(workspace(disk), "imp.assets.json", "painted", adapter);
    build(disk);
    const first = load(disk);
    for (const path of [...disk.keys()]) if (path.startsWith("built/")) disk.delete(path);
    build(disk);
    assert.deepEqual(load(disk), first);
    assert.equal(calls(), 1);
  });

  it("leaves a record of what was asked and by which tool", async () => {
    const disk = withModel();
    await generateSource(workspace(disk), "imp.assets.json", "painted", model().adapter);
    const record = JSON.parse(disk.get("generated/imp.painted.json") as string);
    assert.deepEqual([record.generator, record.version, record.params, record.license, Object.keys(record.inputs)],
      ["imp-model", "7", { prompt: "an imp", seed: 3 }, "CC0-1.0", ["imp.txt"]]);
  });

  it("has to run again when its input or settings change", async () => {
    const disk = withModel();
    await generateSource(workspace(disk), "imp.assets.json", "painted", model().adapter);
    build(disk);
    const before = built(disk);
    edit(disk, (manifest) => { manifest.sources.painted.params.seed = 4; });
    assert.ok(/was not made from these inputs and settings/.test(problemsOf(() => build(disk)).join()));
    assert.deepEqual(built(disk), before);
  });

  it("is refused in another version, and does not overwrite an edited result", async () => {
    const disk = withModel();
    const { adapter, calls } = model();
    const message = async (tool: Adapter) => {
      try {
        await generateSource(workspace(disk), "imp.assets.json", "painted", tool);
        return "";
      } catch (error) {
        return (error as Error).message;
      }
    };
    assert.ok(/asks for imp-model 7\. The adapter is imp-model 8/.test(await message({ ...adapter, version: "8" })));
    assert.equal(await message(adapter), "");
    disk.set("generated/imp.painted.png", createImage(4, 4));
    assert.ok(/was edited by hand/.test(await message(adapter)));
    assert.equal(calls(), 1);
  });
});
