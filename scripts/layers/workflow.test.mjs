// What an artist needs from the prototype of #105: change the garment, keep everything else and every correction.
// The splitter runs only through --generate. Every build here works with the splitter locked.
import { spawnSync } from "node:child_process";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, describe, it } from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath, pathToFileURL } from "node:url";
import { crop } from "../../runtime/assets/image.ts";
import { decodePng } from "../../runtime/assets/png.mjs";
import { drawMesh } from "../../runtime/rendering/index.ts";
import { compileSkeleton, deformMesh, placeBones } from "../../runtime/rig/index.ts";
import { recordFrame } from "../../runtime/testing/frames.ts";
import { buildCharacter, courierFolder } from "./build.mjs";
import { compare, flats, ORDER, poses, reference, rigs, show } from "./evaluate.mjs";
import { loadMeshes } from "./meshes.ts";
import { revise } from "./revise.mjs";
import { splitLayers } from "./split.ts";

const here = dirname(fileURLToPath(import.meta.url));
const temporary = mkdtempSync(join(tmpdir(), "arcane-layers-"));
after(() => rmSync(temporary, { recursive: true, force: true }));

/** Makes a build fail if it so much as loads the splitter. */
const LOCKED = `data:text/javascript,${encodeURIComponent(`import { registerHooks } from "node:module";
registerHooks({ load: (url, context, next) => { if (/layers\\/(split|adapter)/.test(url)) throw new Error("a build ran the splitter"); return next(url, context); } });`)}`;

function copyCourier(name) {
  const folder = join(temporary, name);
  cpSync(courierFolder, folder, { recursive: true });
  rmSync(join(folder, "hand"), { recursive: true }); // Nothing below may need the hidden drawings
  const run = (options, ...args) => {
    const { status, stdout, stderr } = spawnSync(process.execPath, ["--no-warnings", ...options, ...args], { encoding: "utf8" });
    return { status, output: stdout + stderr };
  };
  const file = (path) => readFileSync(join(folder, path));
  return {
    folder, file,
    edit: (path, change) => writeFileSync(join(folder, path), change(file(path).toString())),
    build: () => run(["--import", LOCKED], join(here, "build.mjs"), folder),
    generate: (options = []) => run(options, join(here, "../../runtime/assets/build.mjs"), "--generate", "layers", "--adapter", join(here, "adapter.mjs"), join(folder, "courier.assets.json")),
    /** Pixels of each layer as the game gets them. */
    layers: async () => {
      const { courier } = await import(`${pathToFileURL(join(folder, "built/courier.ts"))}?${Math.random()}`);
      const sheet = decodePng(file(`built/${courier.primarySheet}`));
      return Object.fromEntries(Object.entries(courier.sprites).map(([id, { frames: [frame] }]) => [id, Buffer.from(crop(sheet, frame).data).toString("base64")]));
    },
    meshes: () => JSON.parse(file("built/courier.meshes.json")).layers,
  };
}
const changed = (before, now) => ORDER.filter((id) => JSON.stringify(before[id]) !== JSON.stringify(now[id]));

describe("the committed courier", () => {
  it("is up to date, builds from cached layers alone, and never splits a picture on its own", async () => {
    const { build, generate, folder, layers } = copyCourier("cached");
    assert.match(generate(["--import", LOCKED]).output, /a build ran the splitter/, "the lock works");
    assert.deepEqual(build(), { status: 0, output: "Up to date\n" });
    assert.deepEqual(Object.keys(await layers()), ORDER);
    rmSync(join(folder, "built"), { recursive: true });
    assert.equal(build().status, 0);
    rmSync(join(folder, "generated/courier.layers.png"));
    const { status, output } = build();
    assert.equal(status, 1);
    assert.match(output, /sources\.layers: a build never runs plain-layers/);
  });

  it("holds layers that the splitter still makes, from nothing but the flattened picture and the marks", () => {
    const manifest = readFileSync(join(courierFolder, "courier.assets.json"), "utf8");
    assert.doesNotMatch(manifest, /hand\//);
    const cached = decodePng(readFileSync(join(courierFolder, "generated/courier.layers.png")));
    splitLayers(flats.first, JSON.parse(readFileSync(join(courierFolder, "marks.json"), "utf8")))
      .forEach((layer, i) => assert.deepEqual(crop(cached, { x: i * 112, y: 0, w: 112, h: 128 }).data, layer.data, ORDER[i]));
  });

  it("reaches the engine as the measurements draw it: the same vertices, from back to front", () => {
    const { layers, meshes } = buildCharacter(copyCourier("engine").folder);
    const skeleton = compileSkeleton(rigs.candidate.skeleton);
    const bones = placeBones(skeleton, poses.reach);
    const all = loadMeshes(meshes.file, skeleton);
    const frame = recordFrame(() => all.forEach((mesh, i) => drawMesh(mesh, { textureId: 1, x: 0, y: 0, vertices: deformMesh(mesh, bones), layer: 1, depth: i })));
    assert.deepEqual(layers.map(({ id }) => id), ORDER);
    assert.deepEqual(frame.meshes.map(({ depth }) => depth), [0, 1, 2, 3, 4]);
    all.forEach((mesh, i) => assert.deepEqual(frame.meshes[i].vertices.flat(), [...deformMesh(mesh, bones)], mesh.id));
  });
});

describe("a change of the cloak alone", () => {
  for (const [revision, meshes] of [["striped", []], ["cut", ["cloak"]]]) {
    it(`${revision}: makes ${meshes.length ? "its mesh" : "no mesh"} again and keeps all other layers with their corrections`, async () => {
      const one = copyCourier(revision);
      const before = { layers: await one.layers(), meshes: one.meshes(), arm: one.file("fixes/arm.png"), rig: one.file("rig.json"), poses: one.file("poses.json") };
      revise(one.folder, revision);
      assert.equal(one.build().status, 0);
      assert.deepEqual(changed(before.layers, await one.layers()), ["cloak"]);
      assert.deepEqual(changed(before.meshes, one.meshes()), meshes);
      assert.deepEqual({ arm: one.file("fixes/arm.png"), rig: one.file("rig.json"), poses: one.file("poses.json") }, { arm: before.arm, rig: before.rig, poses: before.poses });
    });
  }
});

describe("splitting a new flattened picture", () => {
  for (const [revision, marks, asks] of [["striped", "marks.json", ["cloak", "head"]], ["cut", "revisions/marks-cut.json", ["legs", "torso", "arm", "cloak"]]]) {
    it(`${revision}: asks a person about ${asks.join(", ")}, and drops no correction`, async () => {
      const one = copyCourier(`again-${revision}`);
      const before = { layers: await one.layers(), fixes: ORDER.map((id) => one.file(`fixes/${id}.png`)) };
      one.edit("courier.assets.json", (text) => text.replace('"flat/first.png", "marks.json"', `"flat/${revision}.png", "${marks}"`));
      assert.match(one.build().output, /was not made from these inputs and settings/);
      assert.equal(one.generate().status, 0);
      const { status, output } = one.build();
      assert.equal(status, 1);
      assert.deepEqual([...output.matchAll(/fixes\/(\w+)\.png was made for another version/g)].map(([, id]) => id), asks);
      assert.deepEqual({ layers: await one.layers(), fixes: ORDER.map((id) => one.file(`fixes/${id}.png`)) }, before);
    });
  }
});

describe("the measurements", () => {
  const drawn = show(reference.first, rigs.hand, "reach");
  it("find nothing between equal characters", () => {
    const { visible, ...errors } = compare(drawn, drawn);
    assert.ok(visible > 5000);
    assert.deepEqual(errors, { wrong: 0, gaps: 0, extra: 0, fringe: 0, inside: 0, order: 0 });
  });
  it("notice an arm in front of the cloak, and a missing arm", () => {
    const [legs, torso, arm, cloak, head] = drawn;
    // Clear the cloak where the arm covers it, which is what an arm in front looks like
    const cut = { ...cloak, data: cloak.data.map((value, at) => (arm.data[at - (at % 4) + 3] >= 128 ? 0 : value)) };
    const both = cloak.data.filter((value, at) => at % 4 === 3 && value >= 128 && arm.data[at] >= 128).length;
    assert.ok(both > 100);
    assert.equal(compare([legs, torso, arm, cut, head], drawn).order, both);
    assert.ok(compare([legs, torso, { ...arm, data: new Uint8Array(arm.data.length) }, cloak, head], drawn).gaps > 300);
  });
});
