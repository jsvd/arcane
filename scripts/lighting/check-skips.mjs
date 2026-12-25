// Node 24. Does lightSpace() leave out only boxes that shade nothing? Draws the same frames in Chromium with the shader as it
// is and with one that tests every box, and compares all bytes. It also counts the tests of a box for each pixel.
// node scripts/lighting/check-skips.mjs [--random 200] [--seed 1] [--against <revision>] [--broken]
//
// --against compares with the shader of a revision instead. --broken puts faults into the shader, and the random scenes have
// to notice each. Needs Chromium, as check-browser.mjs. It draws on the CPU, so no GPU is needed. Three to ten minutes.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { buildBrowser } from "../../runtime/browser/build.mjs";
import { headless, host } from "../../runtime/host/index.ts";
import { launch, serve, SOFTWARE_GPU } from "../../runtime/browser/chrome.mjs";
import { root } from "../agent/window.mjs";

const { values: options } = parseArgs({ options: {
  random: { type: "string", default: "200" }, seed: { type: "string", default: "1" }, against: { type: "string" }, broken: { type: "boolean" },
} });

// --- Frames, with everything that they show ---

const assets = new Map();
const { load } = host;
host.load = (asset) => {
  const id = load.call(host, asset);
  assets.set(`${asset.type === "material" ? "material" : "texture"} ${id}`, { id, asset });
  return id;
};
// What draws has to be loaded after this, because it uploads its pictures at once
const { drawSprite, lightSpace, setAmbientLight, setBackgroundColor, setCamera } = await import("../../runtime/rendering/index.ts");
const { recordFrame, playFrame } = await import("../../runtime/testing/index.ts");
const { spaceToPixels, tileParts } = await import("../../runtime/spatial/index.ts");

const scenes = [];
const keep = (group, name, width, height, viewport = { width, height }) =>
  scenes.push({ group, name, width, height, viewport: { ...viewport, scale: width / viewport.width }, frame: headless.lastFrame });

if (!options.broken) {
  const { drawEncounter } = await import("../../demos/two-storey-encounter/encounter-view.ts");
  const { encounter } = await import("../../demos/two-storey-encounter/encounter.ts");
  const { record } = await import("../../demos/two-storey-encounter/evidence.ts");
  const { routes } = await import("../../demos/two-storey-encounter/routes.ts");
  const { seek } = await import("../../runtime/sim/index.ts");
  const middle = spaceToPixels(160, 160, 96, (await import("../../demos/two-storey-ruin/ruin.ts")).RUIN_VIEW);
  for (const route of ["fight", "trick"]) {
    const recording = record(routes[route]);
    for (let turn = 0; turn <= routes[route].length; turn += route === "fight" ? 1 : 3) {
      for (const light of ["rays", "floors"]) {
        const { state } = seek(encounter, recording, turn);
        recordFrame(() => {
          setBackgroundColor({ r: 0.1, g: 0.1, b: 0.1 });
          setCamera(middle.x - 400, middle.y - 300);
          drawEncounter(state, { light });
        });
        keep(`gatehouse, ${light}`, `${route} ${turn}`, 800, 600);
      }
    }
  }
}
if (!options.broken) {
  await import("./rays-window.ts");
  for (const variant of ["1", "2", "3"]) {
    for (let shot = 0; shot < 41; shot += 4) {
      for (const floors of [[], ["z"]]) {
        const keys = [variant, ...[..."abcdef"].filter((_, bit) => shot >> bit & 1), ...floors];
        playFrame({ keysDown: keys });
        keep(`balcony of the study, ${floors.length ? "floors" : "rays"}`, keys.join(""), 400, 400);
      }
    }
  }
}
if (!options.broken) {
  const { loadScene } = await import("./benchmark/scene.ts");
  const draw = loadScene();
  for (const [kind, boxes] of [["rays", 16], ["floors", 16], ["rays", 64], ["level", 16], ["level", 64]]) {
    for (const lamps of [4, 8]) {
      // What an iPhone sees, with one pixel for each of the game
      recordFrame(() => draw({ kind, lamps, boxes }, { width: 800, height: 1460 }));
      keep(`benchmark, ${kind}, ${boxes} boxes, ${lamps} lamps`, "phone", 800, 1460);
    }
  }
}

/**
 * Boxes, lamps and sprites anywhere. Every second scene lies on a grid of 16 units, where sides of boxes, of sprites and
 * lamps share planes, as in a level. The lamps are so weak that no light is cut off at white.
 */
function randomScene(seed) {
  let state = seed * 7919 + 13;
  const random = () => (state = state * 16807 % 2147483647) / 2147483647;
  const grid = seed % 2 ? 16 : 0;
  const number = (low, high) => grid ? Math.round((low + random() * (high - low)) / grid) * grid : low + random() * (high - low);
  const view = seed % 3 ? { tileW: 64, tileH: 32, tileZ: 32 } : { tileW: 128, tileH: 64, tileZ: 80 };
  const boxAt = (size, height) => {
    const [x0, y0, bottom] = [number(-400, 400), number(-400, 400), number(-64, 256)];
    return { area: { x0, y0, x1: x0 + Math.max(number(0, size), grid || 1), y1: y0 + Math.max(number(0, size), grid || 1) }, bottom, top: bottom + Math.max(number(0, height), grid || 1) };
  };
  const count = [3, 12, 40, 120, 250][Math.floor(random() * 5)];
  const solids = Array.from({ length: count }, (_, i) => {
    const kind = random();
    return { id: `box ${i}`, ...(kind < 0.4 ? boxAt(320, 16) : kind < 0.7 ? boxAt(64, 192) : boxAt(96, 96)) };
  });
  const lights = Array.from({ length: 1 + Math.floor(random() * 8) }, () => ({
    x: number(-450, 450), y: number(-450, 450), z: number(-80, 400), radius: random() < 0.3 ? 1e5 : 100 + random() * 700, intensity: 0.4 + random() * 2,
  }));
  const parts = solids.flatMap(tileParts);
  const shown = Array.from({ length: 40 }, (_, i) => {
    if (i % 4 === 0) {
      const body = { ...boxAt(40, 80), upright: true };
      if (i % 8 === 0) solids[Math.floor(random() * count)] = { id: `body ${i}`, ...body, upright: undefined }; // It casts a shadow, but not on itself
      return body;
    }
    return i % 4 === 1 ? solids[Math.floor(random() * count)] : parts[Math.floor(random() * parts.length)];
  });
  if (grid) {
    // A lamp in the plane of a side of a figure, and a box that begins there. The pixels at the edge of the figure are in it too
    shown.filter(({ upright }) => upright).slice(0, lights.length).forEach(({ area, bottom }, i) => {
      const y = area.y0 + (i % 2 ? -192 : 192);
      Object.assign(lights[i], { x: area.x1, y, z: bottom + 32, radius: 1e5 });
      solids[i] = { id: `plane ${i}`, area: { x0: area.x1, y0: (area.y0 + y) / 2 - 16, x1: area.x1 + 32, y1: (area.y0 + y) / 2 + 16 }, bottom: bottom - 64, top: bottom + 128 };
    });
  }
  recordFrame(() => {
    setBackgroundColor({ r: 0, g: 0, b: 0 });
    setAmbientLight(1, 1, 1);
    const middle = spaceToPixels(0, 0, 96, view);
    setCamera(middle.x - 400, middle.y - 300);
    for (const inSpace of shown) {
      const { area: { x0, y0, x1, y1 }, bottom, top } = inSpace;
      const [left, up, right, down] = [spaceToPixels(x0, y1, top, view).x, spaceToPixels(x0, y0, top, view).y, spaceToPixels(x1, y0, top, view).x, spaceToPixels(x1, y1, bottom, view).y];
      drawSprite({ color: { r: 1, g: 1, b: 1, a: 1 }, x: left, y: up, w: right - left, h: down - up, inSpace });
    }
    lightSpace({ solids, view, ambient: { r: 0, g: 0, b: 0 }, shadows: random() < 0.7 ? "rays" : "floors", lights });
  });
  keep(seed % 2 ? "random, on a grid" : "random", String(seed), 800, 600);
}

/** Ground that is one sprite, under a few plates and lamps. Each lamp then has every box, which the random scenes hardly have. */
for (const shadows of ["rays", "floors"]) {
  for (const count of [1, 5, 33]) {
    recordFrame(() => {
      setBackgroundColor({ r: 0, g: 0, b: 0 });
      setAmbientLight(1, 1, 1);
      setCamera(0, 0);
      const view = { tileW: 64, tileH: 32, tileZ: 32 };
      const plate = (i) => ({ id: `plate ${i}`, area: { x0: 300 + i % 6 * 90, y0: 250 + Math.floor(i / 6) * 90, x1: 340 + i % 6 * 90, y1: 290 + Math.floor(i / 6) * 90 }, bottom: 24, top: 40 });
      drawSprite({ color: { r: 1, g: 1, b: 1, a: 1 }, x: 0, y: 0, w: 800, h: 600, inSpace: { area: { x0: -1e5, y0: -1e5, x1: 1e5, y1: 1e5 }, bottom: -16, top: 0 } });
      lightSpace({
        solids: Array.from({ length: count }, (_, i) => plate(i)), view, ambient: { r: 0, g: 0, b: 0 }, shadows,
        lights: [[500, 300], [700, 600], [350, 700]].map(([x, y]) => ({ x, y, z: 200, radius: 1e5, intensity: 1.2 })),
      });
    });
    keep(`ground under plates, ${shadows}`, String(count), 800, 600);
  }
}
const { warn } = console;
console.warn = () => {}; // Some have more boxes than fit
for (let i = 0; i < Number(options.random); i++) randomScene(Number(options.seed) + i);
console.warn = warn;

// --- Shaders ---

const now = readFileSync(join(root, "core/src/renderer/shaders/space_light.wgsl"), "utf8");
function replaced(code, ...changes) {
  for (const [from, to] of changes) {
    assert.equal(code.split(from).length, 2, `The shader has to have this once: ${from}`);
    code = code.replace(from, () => to);
  }
  return code;
}
/** Count tests in tally[0] and pixels in tally[1], hidden and empty ones included. */
const counting = (code) => replaced(code,
  ...["in", "given"].map((name) => `fn shade_space(${name}: SpaceVertex) -> vec4<f32> {`).filter((start) => code.includes(start)).map((start) => [start, `${start}\n    atomicAdd(&tally[1], 1u);`]),
  code.includes("fn stops(")
    ? ["    let low = space.boxes[box].low.xyz;\n    let high = space.boxes[box].high.xyz;\n    if space.counts.z == 0u {\n        // Floors", "    atomicAdd(&tally[0], 1u);\n    let low = space.boxes[box].low.xyz;\n    let high = space.boxes[box].high.xyz;\n    if space.counts.z == 0u {\n        // Floors"]
    : ["        let low = space.boxes[i].low.xyz;", "        atomicAdd(&tally[0], 1u);\n        let low = space.boxes[i].low.xyz;"],
) + "\n@group(2) @binding(4) var<storage, read_write> tally: array<atomic<u32>, 2>;\n";

const before = options.against
  ? execFileSync("git", ["show", `${options.against}:core/src/renderer/shaders/space_light.wgsl`], { cwd: root, encoding: "utf8" })
  : replaced(now, ["if can_shade(b, lamp.xyz, low, high, upright) {", "if true {"], ["if length(beside) >= lamp.w + SLACK || (!upright && all(lamp.xyz <= high)) {", "if false {"]);
const variants = { before: counting(before), now: counting(now) };
if (options.broken) {
  Object.assign(variants, {
    "boxes count as smaller": replaced(variants.now, ["const SLACK: f32 = 0.5;", "const SLACK: f32 = -4.0;"]),
    "a lamp in the plane of a side is forgotten": replaced(variants.now, [" & (lamp != high)", ""]),
    "only the top of a box counts": replaced(variants.now, ["(lamp.x > high.x && ", "(false && "]),
    "figures are not shaded by what they stand in partly": replaced(variants.now, ["all(box_low <= low) && all(high <= box_high)", "all(box_low < high) && all(low < box_high)"]),
    "lamps end too early": replaced(variants.now, [">= lamp.w + SLACK", ">= lamp.w * 0.95"]),
    "lamps with shared words take turns": replaced(variants.now, ["return (lamp & ((WORDS >> shift) - 1u)) << shift;", "return min(lamp << shift, WORDS - (1u << shift));"], ["found.boxes[0] |= in_vector", "found.boxes[0] = in_vector"]),
    "a lamp that has every box forgets the last one": replaced(variants.now, ["for (var box = 0u; box < space.counts.y; box", "for (var box = 0u; box + 1u < space.counts.y; box"]),
    "a lamp claims every box though one is left out": replaced(replaced(variants.now, ["                every = false;", ""]), ["box < space.counts.y; box = box + 1u", "box < space.counts.y / 2u; box = box + 1u"]),
  });
}

// --- In the browser ---

const packed = (value) => JSON.stringify(value, (_, item) =>
  ArrayBuffer.isView(item) ? { $: item.constructor.name, base64: Buffer.from(item.buffer, item.byteOffset, item.byteLength).toString("base64") } : item);
const { files } = buildBrowser({ entry: join(root, "scripts/lighting/benchmark/index.ts") });
const module = (name) => `/light/${[...files.keys()].find((path) => path.endsWith(`/${name}.js`))}`;
files.set("assets.json", Buffer.from(packed([...assets.values()])));
files.set("shaders.json", Buffer.from(JSON.stringify(variants)));
scenes.forEach((scene, i) => files.set(`scene-${i}.json`, Buffer.from(packed(scene))));

const site = await serve({ "/light/": files });
const chrome = await launch(SOFTWARE_GPU);
const results = [];
try {
  const tab = await chrome.open();
  await tab.go(`${site.url}/light/`);
  await tab.evaluate(`(async () => {
    const [{ createRenderer }, { shaders }] = await Promise.all([import("${module("browser/renderer")}"), import("${module("browser/native")}")]);
    const get = async (name) => JSON.parse(await (await fetch("/light/" + name)).text(), (_, item) =>
      item?.$ ? new globalThis[item.$](Uint8Array.from(atob(item.base64), (c) => c.charCodeAt(0)).buffer) : item);
    const problems = [];
    const adapter = await navigator.gpu.requestAdapter();
    const device = await adapter.requestDevice();
    device.addEventListener("uncapturederror", ({ error }) => problems.push(error.message));
    // One more binding for the tally, beside the lights that have a height
    const tally = device.createBuffer({ size: 8, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST });
    const withTally = new Set();
    const { createBindGroupLayout, createBindGroup } = device;
    device.createBindGroupLayout = ({ entries }) => {
      const isSpace = entries.length === 4;
      const layout = createBindGroupLayout.call(device, { entries: isSpace ? [...entries, { binding: 4, visibility: GPUShaderStage.FRAGMENT, buffer: { type: "storage" } }] : entries });
      if (isSpace) withTally.add(layout);
      return layout;
    };
    device.createBindGroup = ({ layout, entries }) =>
      createBindGroup.call(device, { layout, entries: withTally.has(layout) ? [...entries, { binding: 4, resource: { buffer: tally } }] : entries });

    const format = navigator.gpu.getPreferredCanvasFormat();
    const [assets, variants] = await Promise.all([get("assets.json"), get("shaders.json")]);
    const renderers = {};
    for (const [name, code] of Object.entries(variants)) {
      const canvas = { width: 0, height: 0, texture: null, getContext: () => ({ configure() {}, getCurrentTexture: () => canvas.texture }) };
      const renderer = createRenderer(navigator.gpu, device, canvas, (message) => problems.push(message));
      for (const { id, asset } of assets) {
        if (asset.type === "pixels") renderer.addPixels(id, asset, { smooth: false, srgb: !asset.raw });
        else if (asset.type === "color") renderer.addPixels(id, { width: 1, height: 1, rgba: new Uint8Array([asset.r, asset.g, asset.b, asset.a]) }, { smooth: false, srgb: true });
        else if (asset.type === "material") renderer.addMaterial(id, asset);
      }
      renderers[name] = { renderer, canvas, code };
    }
    const read = async (source, copy, size) => {
      const buffer = device.createBuffer({ size, usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST });
      const encoder = device.createCommandEncoder();
      copy(encoder, buffer);
      device.queue.submit([encoder.finish()]);
      await buffer.mapAsync(GPUMapMode.READ);
      const bytes = new Uint8Array(buffer.getMappedRange()).slice();
      buffer.destroy();
      return bytes;
    };
    window.compare = async (i) => {
      const { width, height, viewport, frame } = await get("scene-" + i + ".json");
      const found = {};
      let first;
      for (const [name, { renderer, canvas, code }] of Object.entries(renderers)) {
        const texture = device.createTexture({ size: [width, height], format, viewFormats: [format + "-srgb"], usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_SRC });
        Object.assign(canvas, { width, height, texture });
        device.queue.writeBuffer(tally, 0, new Uint32Array(2));
        shaders.space_light = code; // Compiled with the first frame of the renderer
        renderer.render(frame, { dt: 0, viewport, mouse: { x: 0, y: 0 } });
        const bytesPerRow = Math.ceil(width / 64) * 256;
        const pixels = new Uint32Array((await read(texture, (encoder, buffer) => encoder.copyTextureToBuffer({ texture }, { buffer, bytesPerRow }, [width, height]), bytesPerRow * height)).buffer);
        const [tests, shaded] = new Uint32Array((await read(tally, (encoder, buffer) => encoder.copyBufferToBuffer(tally, 0, buffer, 0, 8), 8)).buffer);
        texture.destroy();
        first ??= pixels;
        let different = 0, lit = 0;
        for (let p = 0; p < pixels.length; p++) {
          if (pixels[p] !== first[p]) different++;
          if ((pixels[p] & 0xffffff) !== 0) lit++;
        }
        found[name] = { tests, shaded, different, lit };
      }
      return JSON.stringify({ problems, found });
    };
  })()`);
  for (let i = 0; i < scenes.length; i++) {
    const { problems, found } = JSON.parse(await tab.evaluate(`compare(${i})`));
    assert.deepEqual(problems, []);
    results.push({ ...scenes[i], found });
  }
} finally {
  await chrome.close();
  await site.close();
}

// --- What came out ---

const groups = Map.groupBy(results, ({ group }) => group);
const rows = {};
for (const [group, list] of groups) {
  const pixels = list.reduce((total, { width, height }) => total + width * height, 0);
  const sum = (variant, key) => list.reduce((total, { found }) => total + found[variant][key], 0);
  const per = (variant) => +(sum(variant, "tests") / pixels).toFixed(2);
  rows[group] = {
    pictures: list.length, "shaded, before": +(sum("before", "shaded") / pixels).toFixed(2), "shaded, now": +(sum("now", "shaded") / pixels).toFixed(2),
    "tests, before": per("before"), "tests, now": per("now"), "times fewer": +(sum("before", "tests") / sum("now", "tests")).toFixed(1),
    "pixels that differ": sum("now", "different"),
  };
  assert.ok(sum("now", "lit") > pixels / 20, `${group} is nearly black`);
}
console.log("Tests of a box and shaded pixels, for each pixel of the picture. Empty and hidden pixels of sprites count too.");
console.table(rows);
const unseen = [];
for (const name of Object.keys(variants).slice(2)) {
  const seen = results.filter(({ found }) => found[name].different > 0);
  console.log(`Fault "${name}": seen in ${seen.length} of ${results.length} pictures, ${seen.reduce((total, { found }) => total + found[name].different, 0)} pixels`);
  if (!seen.length) unseen.push(name);
}
assert.deepEqual(unseen, [], "Nothing notices these faults");
const wrong = results.filter(({ found }) => found.now.different > 0);
assert.deepEqual(wrong.map(({ group, name, found }) => `${group}, ${name}: ${found.now.different} pixels`), []);
console.log(`${results.length} pictures are the same in every byte.`);
