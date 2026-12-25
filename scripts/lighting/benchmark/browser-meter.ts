/**
 * Times the engine's own browser renderer on the graphics chip, without showing anything. The renderer is not changed.
 * It gets a device of its own, on which this file replaces a few calls: work is collected and sent in one piece, and
 * the first and last pass of it can carry a timestamp.
 */
import { fitViewport } from "../../../runtime/browser/input.ts";
import { shaders } from "../../../runtime/browser/native.ts";
import { createRenderer } from "../../../runtime/browser/renderer.ts";
import type { Renderer } from "../../../runtime/browser/renderer.ts";
import { host } from "../../../runtime/host/index.ts";
import type { Asset, FrameInput, FrameOutput, Pass } from "../../../runtime/host/types.ts";
import { _finishFrame } from "../../../runtime/rendering/loop.ts";
import type { Loop } from "./loops.ts";
import type { Job, Meter } from "./measure.ts";
import { median, timeOne } from "./measure.ts";
import { loadScene, TYPICAL } from "./scene.ts";

/** Device pixels of a picture, and what the game sees of it. */
export type Size = { name: string; width: number; height: number; viewport: FrameInput["viewport"] };
export type Method = "timestamps" | "slope";

export type BrowserMeter = Meter & {
  method: Method;
  /** Why it is not the better one. */
  reason: string;
  /** The browser rounds its timestamps to 0.1 ms. */
  readonly rounded: boolean;
  gpu: string;
  /** How often the page was hidden or came back. What was timed then is timed again. */
  readonly interruptions: number;
  /** Pixels of a picture, four bytes each, from the top left. */
  picture(job: Job): Promise<Uint8Array>;
  /** Free the graphics memory. */
  close(): void;
};

/** The two sizes. `width` and `height` are those that a game gets on this page, in CSS pixels. */
export function sizesOf({ width, height }: { width: number; height: number }, ratio: number): Size[] {
  const own: Size = {
    name: "This screen", width: Math.round(width * ratio), height: Math.round(height * ratio),
    viewport: fitViewport({ width, height }, { width: 800, height: 600 }, ratio).viewport,
  };
  return own.width === 1280 && own.height === 720 ? [own] : [own, fixedSize(1280, 720)];
}
export const fixedSize = (width: number, height: number): Size =>
  ({ name: `${width} × ${height}`, width, height, viewport: { width, height, scale: 1 } });

/** Milliseconds. Some systems stop a graphics chip that is busy for seconds. */
const LONGEST = 500;

const MAP_READ = 1, COPY_SRC = 4, BUFFER_COPY_DST = 8, QUERY_RESOLVE = 512;
const TEXTURE_COPY_SRC = 1, RENDER_ATTACHMENT = 16;

/** What drawing functions show, without showing it. */
function record(draw: () => void): FrameOutput {
  const { submitFrame } = host;
  let frame: FrameOutput | undefined;
  // The buffers of a pass are used again for the next frame
  const copy = (pass: Pass): Pass => ({ ...pass, sprites: pass.sprites.slice(), places: pass.places.slice() });
  host.submitFrame = (shown) => { frame = { ...shown, passes: shown.passes.map(copy) }; };
  try {
    draw();
    _finishFrame();
  } finally {
    host.submitFrame = submitFrame;
  }
  return frame!;
}

/**
 * `wanted` decides the method. Without it, timestamps are used if they are there and make sense. A job may name one of
 * `loops`, which has a renderer of its own.
 */
export async function createBrowserMeter(
  sizes: readonly Size[], fail: (message: string) => void, wanted?: Method, loops: readonly Loop[] = [],
): Promise<BrowserMeter> {
  const { navigator, performance, document } = globalThis as any;
  // Asked for in the same way as for a game, so it is the same chip
  const adapter = await navigator.gpu.requestAdapter();
  if (!adapter) throw new Error("This browser found no graphics device.");
  const hasTimestamps = adapter.features.has("timestamp-query") && wanted !== "slope";
  const device = await adapter.requestDevice({ requiredFeatures: hasTimestamps ? ["timestamp-query"] : [] });
  let lost = "";
  device.lost.then(({ reason, message }: { reason: string; message: string }) => {
    if (reason !== "destroyed") fail(lost = `The graphics device was lost. ${message}`);
  });
  device.addEventListener("uncapturederror", ({ error }: any) => fail(error.message));
  const { queue } = device;

  // --- The replaced calls ---

  let collected: any[] = [];
  const submit = queue.submit.bind(queue);
  queue.submit = (lists: any[]) => { collected.push(...lists); };

  /** All pictures of a job are the same, so only the first one has to say what is in the buffers. */
  let repeating = false;
  for (const call of ["writeBuffer", "writeTexture"]) {
    const write = queue[call].bind(queue);
    queue[call] = (...args: any[]) => { if (!repeating) write(...args); };
  }

  const queries = hasTimestamps ? device.createQuerySet({ type: "timestamp", count: 2 }) : null;
  const resolved = queries && device.createBuffer({ size: 16, usage: QUERY_RESOLVE | COPY_SRC });
  const readable = queries && device.createBuffer({ size: 16, usage: MAP_READ | BUFFER_COPY_DST });
  let passes = 0;
  /** The last pass of a measurement, or -1 to take no time. */
  let lastPass = -1;
  const createCommandEncoder = device.createCommandEncoder.bind(device);
  device.createCommandEncoder = () => {
    const encoder = createCommandEncoder();
    for (const call of ["beginRenderPass", "beginComputePass"]) {
      const begin = encoder[call].bind(encoder);
      encoder[call] = (descriptor = {}) => {
        const at = passes++;
        const first = at === 0 && lastPass >= 0, last = at === lastPass;
        if (!queries || !(first || last)) return begin(descriptor);
        const timestampWrites = { querySet: queries, ...(first && { beginningOfPassWriteIndex: 0 }), ...(last && { endOfPassWriteIndex: 1 }) };
        return begin({ ...descriptor, timestampWrites });
      };
    }
    return encoder;
  };

  // --- One renderer for each size and loop, with everything that the scene loads ---

  const format = navigator.gpu.getPreferredCanvasFormat();
  const makeTexture = ({ width, height }: Size, usage: number) =>
    device.createTexture({ size: [width, height], format, usage, viewFormats: [`${format}-srgb`] });
  /** Stands for the canvas. A real one would wait for the display. */
  const surfaces = sizes.map((size) => ({ size, texture: makeTexture(size, RENDER_ATTACHMENT) }));
  const spaceLight = shaders.space_light;
  const renderers = surfaces.flatMap((surface, size) => [undefined, ...loops].map((loop) => ({
    size, loop: loop?.name, code: loop ? loop.change(spaceLight) : spaceLight,
    renderer: createRenderer(navigator.gpu, device, {
      width: surface.size.width, height: surface.size.height,
      getContext: () => ({ configure() {}, getCurrentTexture: () => surface.texture }),
    }, fail) as Renderer,
  })));
  const { load } = host;
  const add = (id: number, asset: Asset) => {
    for (const { renderer } of renderers) {
      if (asset.type === "pixels") renderer.addPixels(id, asset, { smooth: false, srgb: !asset.raw });
      else if (asset.type === "material") renderer.addMaterial(id, asset);
      else throw new Error(`The benchmark cannot load a ${asset.type}`);
    }
  };
  host.load = (asset) => {
    const id = load.call(host, asset);
    add(id, asset);
    return id;
  };
  let draw: ReturnType<typeof loadScene>;
  try {
    draw = loadScene();
  } finally {
    host.load = load;
  }

  const input: FrameInput = {
    dt: 0, viewport: sizes[0].viewport, keysDown: [], keysPressed: [], typedText: "", touches: [],
    mouse: { x: 0, y: 0, down: [], pressed: [] }, gamepad: { count: 0, name: "", down: [], pressed: [], axes: {} },
  };
  const frames = new Map<string, FrameOutput>();
  const frameOf = ({ size, light }: Job): FrameOutput => {
    const key = JSON.stringify([size, light]);
    let frame = frames.get(key);
    if (!frame) frames.set(key, frame = record(() => draw(light, sizes[size].viewport)));
    return frame;
  };
  /** Prepare the work for some pictures, and send nothing. */
  const encode = (job: Job, copies: number): any[] => {
    collected = [];
    passes = 0;
    const frame = frameOf(job);
    const { renderer, code } = renderers.find(({ size, loop }) => size === job.size && loop === job.loop)!;
    shaders.space_light = code; // Compiled with the first frame that needs it
    try {
      for (let copy = 0; copy < copies; copy++) {
        repeating = copy > 0;
        renderer.render(frame, { ...input, viewport: sizes[job.size].viewport });
      }
    } finally {
      repeating = false;
      shaders.space_light = spaceLight;
    }
    return collected;
  };

  // --- Time ---

  /** Goes up when the page was hidden. A browser may then pause all work. */
  let interruptions = 0;
  document.addEventListener("visibilitychange", () => { interruptions++; });
  const visible = () => new Promise<void>((done) => {
    const look = () => {
      if (document.hidden) return;
      document.removeEventListener("visibilitychange", look);
      done();
    };
    document.addEventListener("visibilitychange", look);
    look();
  });

  let allRounded: boolean | undefined;
  const passesOf = new Map<string, number>();
  const take = async (job: Job, copies: number): Promise<{ wall: number; gpu: number }> => {
    const { kind } = job.light;
    if (!passesOf.has(kind)) {
      lastPass = -1;
      submit(encode(job, 1));
      passesOf.set(kind, passes);
    }
    lastPass = queries ? passesOf.get(kind)! * copies - 1 : -1;
    const lists = encode(job, copies);
    if (queries) {
      const encoder = createCommandEncoder();
      encoder.resolveQuerySet(queries, 0, 2, resolved, 0);
      encoder.copyBufferToBuffer(resolved, 0, readable, 0, 16);
      lists.push(encoder.finish());
    }
    // Everything that script and uploads need is over before the clock starts
    submit([]);
    await queue.onSubmittedWorkDone();
    const start = performance.now();
    submit(lists);
    await queue.onSubmittedWorkDone();
    const wall = performance.now() - start;
    if (!queries) return { wall, gpu: NaN };
    await readable.mapAsync(MAP_READ);
    const [begin, end] = new BigInt64Array(readable.getMappedRange());
    readable.unmap();
    allRounded = allRounded !== false && begin % 100_000n === 0n && end % 100_000n === 0n;
    return { wall, gpu: Number(end - begin) / 1e6 };
  };

  let result: BrowserMeter;
  const time = async (job: Job, copies: number): Promise<number> => {
    for (;;) {
      await visible();
      const before = interruptions;
      const { wall, gpu } = await take(job, copies);
      if (lost) throw new Error(lost);
      if (interruptions === before) return result.method === "timestamps" ? gpu : wall;
    }
  };
  const { vendor, architecture, device: model, description } = adapter.info ?? {};
  result = {
    time, method: hasTimestamps ? "timestamps" : "slope", overhead: !hasTimestamps, maxCopies: 64, target: 15, longest: LONGEST,
    reason: hasTimestamps ? "" : wanted === "slope" ? "asked for" : "this browser has no timestamps",
    get rounded() { return result.method === "timestamps" && allRounded === true; },
    get interruptions() { return interruptions; },
    gpu: [vendor, architecture, model, description].filter(Boolean).join(" ") || "not told",
    async picture(job) {
      const { size } = surfaces[job.size];
      const kept = surfaces[job.size].texture;
      const shown = surfaces[job.size].texture = makeTexture(size, RENDER_ATTACHMENT | TEXTURE_COPY_SRC);
      const bytesPerRow = Math.ceil(size.width / 64) * 256;
      const buffer = device.createBuffer({ size: bytesPerRow * size.height, usage: MAP_READ | BUFFER_COPY_DST });
      lastPass = -1;
      const lists = encode(job, 1);
      surfaces[job.size].texture = kept;
      const encoder = createCommandEncoder();
      encoder.copyTextureToBuffer({ texture: shown }, { buffer, bytesPerRow }, [size.width, size.height]);
      submit([...lists, encoder.finish()]);
      await buffer.mapAsync(MAP_READ);
      const rows = new Uint8Array(buffer.getMappedRange());
      const pixels = new Uint8Array(size.width * size.height * 4);
      for (let y = 0; y < size.height; y++) pixels.set(rows.subarray(y * bytesPerRow, y * bytesPerRow + size.width * 4), y * size.width * 4);
      if (format.startsWith("bgra")) for (let i = 0; i < pixels.length; i += 4) [pixels[i], pixels[i + 2]] = [pixels[i + 2], pixels[i]];
      buffer.destroy();
      shown.destroy();
      return pixels;
    },
    close: () => device.destroy(),
  };
  if (hasTimestamps && wanted === undefined) {
    const useless = await whyUseless(take);
    if (useless) Object.assign(result, { method: "slope", overhead: true, reason: useless });
  }
  return result;
}

/** Some systems have timestamps that stand still, or that do not cover the work. Compare them with the clock of the page. */
async function whyUseless(take: (job: Job, copies: number) => Promise<{ wall: number; gpu: number }>): Promise<string> {
  const job: Job = { size: 0, light: TYPICAL };
  await take(job, 1);
  let copies = 1;
  while (copies < 64 && (await take(job, copies)).wall < 20) copies *= 2;
  const of = (key: "wall" | "gpu"): Meter => ({ time: async (at, count) => (await take(at, count))[key], overhead: key === "wall", maxCopies: 64, target: 0, longest: LONGEST });
  const stamps: number[] = [], walls: number[] = [];
  for (let i = 0; i < 5; i++) {
    stamps.push(await timeOne(of("gpu"), job, copies));
    walls.push(await timeOne(of("wall"), job, copies));
  }
  const part = median(stamps) / median(walls);
  return part > 0.5 && part < 1.5 ? "" : `timestamps say ${Math.round(part * 100)}% of the time that passes`;
}
