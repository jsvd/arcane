/** Runs the mist on the graphics chip, next to the renderer of the engine and not in it. */
import type { FrameOutput } from "../../../runtime/host/types.ts";
import { FLOOR, WALLS, BLOCKS, PICTURE } from "./scene.ts";
import type { Body, Cover, Point } from "./scene.ts";
import { CELLS, flowShader, MAX_BODIES, MAX_BOXES, MAX_COVERS, MAX_LAMPS, MAX_BLOCKS, overlayShader, pictureShader, ROUNDS } from "./shaders.ts";

type Gpu = any;
/** `flows` is the technique, `plain` the same mist drifting over the room and past everybody. */
export type Kind = "flows" | "plain" | "none";
export type Image = { width: number; height: number; rgba: Uint8Array };
/** A gust of air: how far it reaches, and how much air comes out for each unit of floor and second. */
export type Gust = Point & { reach: number; power: number };
/** `soft` is smooth between its dots. `pixels` shows them, with few steps of opacity and a pattern. */
export type Look = "soft" | "pixels";
export type Options = { cells?: number; rounds?: number; dot?: number; look?: Look };

/** Seconds of one step. */
export const STEP = 1 / 60;
/** Seconds after which a memory starts again. The other one covers for it. */
const MEMORY = 5;

const COPY_SRC = 1, COPY_DST = 2, TEXTURE = 4, STORAGE = 8, TARGET = 16;
const UNIFORM = 64, WRITTEN = 8;
/** 1 as a number of 16 bits. */
const ONE = 0x3c00;

/** Numbers that repeat after 64 dots and are the same every time, smooth between whole ones. */
function waves(seed: number, size: number, cells: number): Float32Array {
  const random = (x: number, y: number) => {
    let h = Math.imul(x % cells + 374761393 * (y % cells) + seed * 668265263, 1274126177);
    h = Math.imul(h ^ h >>> 13, 1103515245);
    return ((h ^ h >>> 16) >>> 0) / 2 ** 32;
  };
  const ease = (t: number) => t * t * (3 - 2 * t);
  return Float32Array.from({ length: size * size }, (_, i) => {
    const [x, y] = [i % size * cells / size, Math.floor(i / size) * cells / size];
    const [cx, cy] = [Math.floor(x), Math.floor(y)], [fx, fy] = [ease(x - cx), ease(y - cy)];
    const row = (at: number) => random(cx, at) * (1 - fx) + random(cx + 1, at) * fx;
    return row(cy) * (1 - fy) + row(cy + 1) * fy;
  });
}

export function createMist(device: Gpu, images: ReadonlyMap<string, Image>, format: string, fail: (message: string) => void, { cells = CELLS, rounds = ROUNDS, look: firstLook = "soft", dot = 2 }: Options = {}) {
  const compile = (code: string) => {
    const module = device.createShaderModule({ code });
    module.getCompilationInfo().then(({ messages }: Gpu) => {
      for (const { type, message, lineNum } of messages) if (type === "error") fail(`Line ${lineNum}: ${message}\n${code.split("\n")[lineNum - 1]}`);
    });
    return module;
  };
  const texture = (name: string, usage: number, width = cells, height = cells) =>
    device.createTexture({ format: name, usage: usage | TEXTURE, size: [width, height] });
  const pair = (name: string) => [0, 1].map(() => texture(name, STORAGE | COPY_SRC | (name === "rgba16float" ? COPY_DST : 0)));
  const [flow, memory, pressure] = [pair("rgba16float"), pair("rgba16float"), pair("r32float")];
  const gain = texture("r32float", STORAGE);

  const size = FLOOR / cells;
  const walls = texture("r8unorm", COPY_DST);
  device.queue.writeTexture({ texture: walls }, Uint8Array.from({ length: cells * cells }, (_, i) => {
    const [x, y] = [(i % cells + 0.5) * size, (Math.floor(i / cells) + 0.5) * size];
    return WALLS.some(({ area }) => x > area.x0 && x < area.x1 && y > area.y0 && y < area.y1) ? 255 : 0;
  }), { bytesPerRow: cells }, [cells, cells]);

  const noise = texture("r8unorm", COPY_DST, 128, 128);
  const octaves = [[8, 0.55], [16, 0.3], [32, 0.15]].map(([count, part], i) => waves(i + 1, 128, count).map((value) => value * part));
  device.queue.writeTexture({ texture: noise }, Uint8Array.from(octaves[0], (value, i) => 255 * (value + octaves[1][i] + octaves[2][i])), { bytesPerRow: 128 }, [128, 128]);

  // The pictures that can hide mist, next to each other. Only their alpha counts
  const places = new Map<string, [number, number, number, number]>();
  const atlas = texture("r8unorm", COPY_DST, 256, 256);
  let left = 0;
  for (const [name, { width, height, rgba }] of images) {
    if (left + width > 256 || height > 256) continue;
    device.queue.writeTexture({ texture: atlas, origin: [left, 0] }, Uint8Array.from({ length: width * height }, (_, i) => rgba[i * 4 + 3]), { bytesPerRow: width }, [width, height]);
    places.set(name, [left, 0, width, height]);
    left += width;
  }

  const linear = device.createSampler({ magFilter: "linear", minFilter: "linear" });
  const repeating = device.createSampler({ magFilter: "linear", minFilter: "linear", addressModeU: "repeat", addressModeV: "repeat" });
  const uniform = (floats: number) => ({ data: new Float32Array(floats), buffer: device.createBuffer({ size: floats * 4, usage: UNIFORM | WRITTEN }) });
  const now = uniform(12 + MAX_BODIES * 8);
  const look = uniform(16 + MAX_LAMPS * 8 + (MAX_BOXES + MAX_BLOCKS + MAX_COVERS) * 8);
  const overlay = uniform(8);

  /** A pass, and its resources by the numbers in the shader. */
  const bindings = (pipeline: Gpu, resources: Record<number, Gpu>) => device.createBindGroup({
    layout: pipeline.getBindGroupLayout(0),
    entries: Object.entries(resources).map(([binding, resource]) => ({ binding: Number(binding), resource: resource.createView ? resource.createView() : resource })),
  });
  const flowModule = compile(flowShader(cells));
  const pass = (entryPoint: string, ...variants: Record<number, Gpu>[]) => {
    const pipeline = device.createComputePipeline({ layout: "auto", compute: { module: flowModule, entryPoint } });
    return { pipeline, groups: variants.map((resources) => bindings(pipeline, resources)) };
  };
  const numbers = { buffer: now.buffer };
  // The first of a pair is what is true between two steps
  const carry = pass("carry", ...[0, 1].map((from) => ({ 0: numbers, 1: linear, 2: flow[0], 3: memory[from], 6: flow[1], 7: memory[1 - from], 9: walls })));
  const measure = pass("measure", { 0: numbers, 2: flow[1], 8: gain, 9: walls });
  const spread = pass("spread", ...[0, 1].map((from) => ({ 4: pressure[from], 5: gain, 8: pressure[1 - from], 9: walls })));
  const settle = pass("settle", { 2: flow[1], 4: pressure[rounds % 2], 6: flow[0], 9: walls });

  const drawing = (code: string, entryPoint: string, target: string) => {
    const module = compile(code);
    return device.createRenderPipeline({ layout: "auto", vertex: { module, entryPoint: "whole" }, fragment: { module, entryPoint, targets: [{ format: target }] } });
  };
  const picture = drawing(pictureShader, "mist", "rgba16float");
  const pictureGroups = memory.map((newest) => bindings(picture, { 0: { buffer: look.buffer }, 1: linear, 2: repeating, 3: flow[0], 4: newest, 5: noise, 6: atlas }));
  const both = drawing(overlayShader, "both", format);
  const dots = [Math.ceil(PICTURE.w / dot), Math.ceil(PICTURE.h / dot)];
  const drawn = texture("rgba16float", TARGET, dots[0], dots[1]);
  let soft = firstLook === "soft" ? 1 : 0;

  // The room is full of mist when the demo begins
  device.queue.writeTexture({ texture: flow[0] }, Uint16Array.from({ length: cells * cells * 4 }, (_, i) => i % 4 === 2 ? ONE : 0), { bytesPerRow: cells * 8 }, [cells, cells]);

  let steps = 0;
  /** The memory that is true now. */
  let newest = 0;
  const write = ({ data, buffer }: { data: Float32Array; buffer: Gpu }, lists: [at: number, values: ArrayLike<number>][], counts: [at: number, values: number[]]) => {
    data.fill(0);
    for (const [at, values] of lists) data.set(values, at);
    new Uint32Array(data.buffer).set(counts[1], counts[0]);
    device.queue.writeBuffer(buffer, 0, data);
  };
  const boxes = (list: readonly { area: { x0: number; y0: number; x1: number; y1: number }; bottom: number; top: number }[]) =>
    list.flatMap(({ area, bottom, top }) => [area.x0, area.y0, bottom, 0, area.x1, area.y1, top, 0]);

  const run = (encoder: Gpu) => {
    const compute = encoder.beginComputePass();
    const go = ({ pipeline, groups }: { pipeline: Gpu; groups: Gpu[] }, variant = 0) => {
      compute.setPipeline(pipeline);
      compute.setBindGroup(0, groups[variant]);
      compute.dispatchWorkgroups(Math.ceil(cells / 8), Math.ceil(cells / 8));
    };
    go(carry, newest);
    newest = 1 - newest;
    go(measure);
    for (let round = 0; round < rounds; round++) go(spread, round % 2);
    go(settle);
    compute.end();
  };
  const paint = (encoder: Gpu) => {
    const render = encoder.beginRenderPass({ colorAttachments: [{ view: drawn.createView(), loadOp: "clear", storeOp: "store", clearValue: [0, 0, 0, 0] }] });
    render.setPipeline(picture);
    render.setBindGroup(0, pictureGroups[newest]);
    render.draw(3);
    render.end();
  };

  return {
    run, paint, flow: flow[0], drawn, cells,
    setLook(look: Look) { soft = look === "soft" ? 1 : 0; },
    get steps() { return steps; },
    /** One sixtieth of a second. Each step needs a submit of its own, because the numbers change. */
    step(bodies: readonly Body[], gust: Gust | null) {
      steps++;
      const time = steps * STEP;
      const starts = (shift: number) => Math.floor((time + shift) / MEMORY) !== Math.floor((time - STEP + shift) / MEMORY) ? 1 : 0;
      write(now, [
        [0, [STEP, time, starts(0), starts(MEMORY / 2)]],
        [4, gust ? [gust.x, gust.y, gust.reach, gust.power] : []],
        [12, bodies.flatMap(({ x, y, vx, vy, radius, push }) => [x, y, vx, vy, radius, push, 0, 0])],
      ], [8, [bodies.length]]);
      const encoder = device.createCommandEncoder();
      run(encoder);
      device.queue.submit([encoder.finish()]);
    },
    /** Time goes on, and the air is not computed. */
    pass() { steps++; },
    /** What the next picture shows. The lamps and the boxes in their way are those of the engine. */
    set(kind: Kind, lighting: FrameOutput["lighting"], covers: readonly Cover[]) {
      const time = steps * STEP;
      const space = lighting.space!;
      const known = covers.flatMap(({ image, x, y, dot: size, along }) => {
        const place = places.get(image);
        return place ? [Math.round(x - place[2] * size / 2), Math.round(y - place[3] * size), size, along, ...place] : [];
      });
      /** How much a memory counts: nothing when it has just started and when it is about to. */
      const part = (shift: number) => 1 - Math.abs(((time + shift) / MEMORY % 1) * 2 - 1);
      const lampsAt = 16, boxesAt = lampsAt + MAX_LAMPS * 8, blocksAt = boxesAt + MAX_BOXES * 8, coversAt = blocksAt + MAX_BLOCKS * 8;
      const lit = Array.from({ length: space.boxes.length / 6 }, (_, i) => [...space.boxes.slice(i * 6, i * 6 + 3), 0, ...space.boxes.slice(i * 6 + 3, i * 6 + 6), 0]).flat();
      write(look, [
        [0, [PICTURE.x, PICTURE.y, dot, kind === "flows" ? 1 : 0]],
        [4, [...(kind === "flows" ? [part(0), part(MEMORY / 2)] : [0.5, 0.5]), time, soft]],
        [8, [space.ambient.r, space.ambient.g, space.ambient.b]],
        [lampsAt, space.lights.flatMap(({ x, y, z, radius, r, g, b, intensity }) => [x, y, z, radius, r, g, b, intensity])],
        [boxesAt, lit], [blocksAt, boxes(BLOCKS)], [coversAt, known],
      ], [12, [space.lights.length, lit.length / 8, BLOCKS.length, known.length / 8]]);
    },
    /** Lay the mist over a picture of the scene. `camera` is the pixel of the art at the corner of the screen. */
    show(encoder: Gpu, scene: Gpu, target: Gpu, camera: Point, scale: number, kind: Kind) {
      overlay.data.set([camera.x - PICTURE.x, camera.y - PICTURE.y, dot, scale, soft]);
      device.queue.writeBuffer(overlay.buffer, 0, overlay.data);
      if (kind !== "none") paint(encoder);
      else encoder.beginRenderPass({ colorAttachments: [{ view: drawn.createView(), loadOp: "clear", storeOp: "store", clearValue: [0, 0, 0, 0] }] }).end();
      const render = encoder.beginRenderPass({ colorAttachments: [{ view: target, loadOp: "clear", storeOp: "store" }] });
      render.setPipeline(both);
      render.setBindGroup(0, bindings(both, { 0: { buffer: overlay.buffer }, 1: scene, 2: drawn, 3: linear }));
      render.draw(3);
      render.end();
    },
  };
}
export type Mist = ReturnType<typeof createMist>;
