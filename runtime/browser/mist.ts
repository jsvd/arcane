/** Moves the air of a mist and draws its picture, as core/src/renderer/mist.rs. */
import type { Mist } from "../host/types.ts";
import { COPY_DST, FRAGMENT, RENDER_ATTACHMENT, STORAGE_BINDING, TEXTURE_BINDING, TEXTURE_COPY_DST, UNIFORM, VERTEX } from "./gpu.ts";
import type { Gpu, Tools } from "./gpu.ts";
import { shaders } from "./native.ts";
import { viewMatrix } from "./plan.ts";

/** Rounds that spread the pressure. The last pressure is the first guess, so a few are enough. */
const ROUNDS = 16;
const NOISE = 128;
const LOOK_FLOATS = 20;
export const REACH_FORMAT = "r16float";
const PICTURE_FORMAT = "rgba16float";

/** Where the air of an area is. `ways` has two, and `newest` says which of them is true. */
type Air = { cells: readonly [number, number]; walls: Uint8Array; textures: Gpu[]; newest: number; advance(encoder: Gpu, step: Float32Array): void; pictures: Gpu[] };
/** What lines of sight end at, and the mist. They are larger than their `dots`, so that they seldom change. */
type Canvas = { size: readonly [number, number]; textures: Gpu[]; reach: Gpu; picture: Gpu; over: Gpu };

export type MistRenderer = ReturnType<typeof createMist>;

/** `module` has the shaders of sprites in space and mist.wgsl. `space` is a bind group of `spaceLayout` with the lights of the mist. */
export function createMist({ device, bindLayout, compile, filled, pipelineLayout, uniform }: Tools, module: Gpu, cameraLayout: Gpu, spaceLayout: Gpu) {
  const air = compile("mist air", shaders.mist_air);
  const pipelines: Record<string, Gpu> = Object.fromEntries(["carry", "measure", "spread", "settle", "fill", "noise"].map((entryPoint) =>
    [entryPoint, device.createComputePipeline({ layout: "auto", compute: { module: air, entryPoint } })]));
  /** A bind group from resources by the numbers in the shader. */
  const bindTo = (layout: Gpu, resources: Record<number, Gpu>) => device.createBindGroup({
    layout, entries: Object.entries(resources).map(([binding, resource]) => ({ binding: Number(binding), resource })),
  });
  const texture = (format: string, [width, height]: readonly [number, number], usage: number) =>
    device.createTexture({ format, size: [width, height], usage: usage | TEXTURE_BINDING });
  const dispatch = (pass: Gpu, name: string, resources: Record<number, Gpu>, [w, h]: readonly [number, number]) => {
    pass.setPipeline(pipelines[name]);
    pass.setBindGroup(0, bindTo(pipelines[name].getBindGroupLayout(0), resources));
    pass.dispatchWorkgroups(Math.ceil(w / 8), Math.ceil(h / 8));
  };

  const smooth = device.createSampler({ magFilter: "linear", minFilter: "linear" });
  const repeating = device.createSampler({ magFilter: "linear", minFilter: "linear", addressModeU: "repeat", addressModeV: "repeat" });
  const look = { buffer: device.createBuffer({ size: LOOK_FLOATS * 4, usage: UNIFORM | COPY_DST }) };
  /** The bindings of mist.wgsl in group 3. They come after those of a material, which the same module has. */
  const layoutOf = (...bindings: ("buffer" | "texture" | "sampler" | null)[]) => device.createBindGroupLayout({
    entries: bindings.flatMap((kind, i) => kind ? [{ binding: 8 + i, visibility: VERTEX | FRAGMENT, [kind]: {} }] : []),
  });
  const none = bindLayout(FRAGMENT);
  const nothing = bindTo(none, {});
  const lookLayout = layoutOf("buffer");
  const pictureLayout = layoutOf("buffer", "sampler", "sampler", "texture", "texture", "texture", "texture");
  const overLayout = layoutOf("buffer", "sampler", null, null, null, null, null, "texture");
  const lookGroup = bindTo(lookLayout, { 8: look });
  const camera = uniform(16, cameraLayout);
  const picturePipeline = device.createRenderPipeline({
    layout: pipelineLayout(none, none, spaceLayout, pictureLayout),
    vertex: { module, entryPoint: "vs_mist" }, fragment: { module, entryPoint: "fs_mist", targets: [{ format: PICTURE_FORMAT }] },
  });

  const noise = texture("rgba8unorm", [NOISE, NOISE], STORAGE_BINDING);
  let noiseIsDrawn = false;
  let own: Air | null = null;
  let canvas: Canvas | null = null;

  const createAir = (encoder: Gpu, cells: readonly [number, number]): Air => {
    const pair = (format: string) => [0, 1].map(() => texture(format, cells, STORAGE_BINDING));
    const [flow, ways, pressure] = [pair("rgba16float"), pair("rgba16float"), pair("r32float")];
    const gain = texture("r32float", cells, STORAGE_BINDING);
    const walls = texture("r8unorm", cells, TEXTURE_COPY_DST);
    const view = (of: Gpu) => of.createView();
    const pass = encoder.beginComputePass();
    dispatch(pass, "fill", { 7: view(flow[0]) }, cells);
    if (!noiseIsDrawn) dispatch(pass, "noise", { 10: view(noise) }, [NOISE, NOISE]);
    noiseIsDrawn = true;
    pass.end();
    const made: Air = {
      cells, walls: new Uint8Array(0), textures: [...flow, ...ways, ...pressure, gain, walls], newest: 0,
      pictures: [],
      advance(encoder, step) {
        const now = { buffer: filled(UNIFORM, step) };
        const { newest } = made, pass = encoder.beginComputePass();
        dispatch(pass, "carry", { 0: now, 1: smooth, 2: view(flow[0]), 3: view(ways[newest]), 6: view(walls), 7: view(flow[1]), 8: view(ways[1 - newest]) }, cells);
        made.newest = 1 - newest;
        dispatch(pass, "measure", { 0: now, 2: view(flow[1]), 6: view(walls), 9: view(gain) }, cells);
        for (let round = 0; round < ROUNDS; round++) {
          dispatch(pass, "spread", { 4: view(pressure[round % 2]), 5: view(gain), 6: view(walls), 9: view(pressure[1 - round % 2]) }, cells);
        }
        dispatch(pass, "settle", { 0: now, 2: view(flow[1]), 4: view(pressure[ROUNDS % 2]), 6: view(walls), 7: view(flow[0]) }, cells);
        pass.end();
      },
    };
    return made;
  };

  const createCanvas = (own: Air, [w, h]: readonly [number, number], old: Canvas | null): Canvas => {
    const room = (dots: number, before = 0) => Math.max(Math.ceil(dots / 64) * 64, before);
    const size = [room(w, old?.size[0]), room(h, old?.size[1])] as const;
    old?.textures.forEach((each) => each.destroy());
    const [reach, drawn] = [texture(REACH_FORMAT, size, RENDER_ATTACHMENT), texture(PICTURE_FORMAT, size, RENDER_ATTACHMENT)];
    own.pictures = [];
    return {
      size, textures: [reach, drawn], reach: reach.createView(), picture: drawn.createView(),
      over: bindTo(overLayout, { 8: look, 9: smooth, 15: drawn.createView() }),
    };
  };

  return {
    /** Layouts for the pipelines that draw into `reach`, and over the world. */
    lookLayout, overLayouts: [none, none, overLayout] as Gpu[],
    /**
     * Let the air move and draw the picture. `space` has the lights, and `drawReach` draws the sprites in space, with its
     * pipeline and buffers, for a camera that shows the picture.
     */
    prepare(encoder: Gpu, mist: Mist, space: Gpu, drawReach: (pass: Gpu, camera: Gpu, look: Gpu) => void) {
      const { cells, walls, dots: [w, h] } = mist;
      if (mist.fresh || !own || own.cells[0] !== cells[0] || own.cells[1] !== cells[1]) {
        own?.textures.forEach((each) => each.destroy());
        own = createAir(encoder, cells);
      }
      if (own.walls !== walls) device.queue.writeTexture({ texture: own.textures.at(-1) }, walls, { bytesPerRow: cells[0] }, [...cells]);
      own.walls = walls;
      for (const step of mist.steps) own.advance(encoder, step);
      if (!w || !h) return;
      if (!canvas || canvas.size[0] < w || canvas.size[1] < h) canvas = createCanvas(own, [w, h], canvas);

      device.queue.writeBuffer(look.buffer, 0, mist.look);
      const [x, y, dot] = mist.look;
      device.queue.writeBuffer(camera.buffer, 0, viewMatrix({ x, y, zoom: 1 }, { width: w * dot, height: h * dot }));
      const begin = (view: Gpu) => {
        const pass = encoder.beginRenderPass({ colorAttachments: [{ view, clearValue: [0, 0, 0, 0], loadOp: "clear", storeOp: "store" }] });
        pass.setViewport(0, 0, w, h, 0, 1);
        pass.setScissorRect(0, 0, w, h);
        return pass;
      };
      const reach = begin(canvas.reach);
      drawReach(reach, camera.group, lookGroup);
      reach.end();
      const picture = begin(canvas.picture);
      const [flow, , ...ways] = own.textures;
      picture.setPipeline(picturePipeline);
      picture.setBindGroup(0, nothing);
      picture.setBindGroup(1, nothing);
      picture.setBindGroup(2, space);
      picture.setBindGroup(3, own.pictures[own.newest] ??= bindTo(pictureLayout, {
        8: look, 9: smooth, 10: repeating, 11: flow.createView(), 12: ways[own.newest].createView(), 13: noise.createView(), 14: canvas.reach,
      }));
      picture.draw(3);
      picture.end();
    },
    /** Put the picture over the world, with a pipeline of `vs_over` and the camera of the world in group 0. */
    over(pass: Gpu) {
      pass.setBindGroup(1, nothing);
      pass.setBindGroup(2, nothing);
      pass.setBindGroup(3, canvas!.over);
      pass.draw(6);
    },
  };
}
