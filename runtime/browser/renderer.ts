/**
 * Draws frames with WebGPU and the WGSL of the native renderer. The order of draws comes from plan.ts.
 */
import { MAX_SPACE_BOXES, MAX_SPACE_LIGHTS, SHAPE_STRIDE } from "../host/layout.ts";
import type { FrameInput, FrameOutput, MaterialAsset, MeshAsset, Mist, SpaceLighting } from "../host/types.ts";
import { toLinear } from "../ui/colors.ts";
import { createEffects } from "./effects.ts";
import type { EffectName } from "./effects.ts";
import type { Pixels } from "./font.ts";
import {
  COPY_DST, createTools, FRAGMENT, INDEX_BUFFER, RENDER_ATTACHMENT, TEXTURE_BINDING, TEXTURE_COPY_DST, UNIFORM, VERTEX, VERTEX_BUFFER,
} from "./gpu.ts";
import type { Gpu } from "./gpu.ts";
import { createMist, REACH_FORMAT } from "./mist.ts";
import type { MistRenderer } from "./mist.ts";
import { shaders } from "./native.ts";
import {
  boxOf, CORNER_FLOATS, Floats, FrameNumbers, INSTANCE_FLOATS, LayerSize, lightNumbers, LIGHTS_FLOATS, PLACE_FLOATS, planPass, planReach, STENCIL_START,
  viewMatrix,
} from "./plan.ts";
import type { Batch, Box, Lights, Phase, ReachBatch, Stencil, Step } from "./plan.ts";
import { createRadiance } from "./radiance.ts";
import { SDF_FLOATS, sdfShader } from "./sdf.ts";

/** How a shader reads an image. */
/** With `red`, a texture has only that channel, in one byte for each pixel. Its values are no colors. */
export type Sampling = { smooth: boolean; srgb: boolean; red?: boolean };

/** What is drawn into, in device pixels. */
type Surface = {
  view: Gpu; width: number; height: number;
  /** For masks and depth. Made when they are first drawn, and again when the size changes. */
  depths?: Gpu;
  /** For shapes, as large as `size` says: four samples per pixel, their mean, and a bind group to read that. */
  layer?: { samples: Gpu; mean: Gpu; group: Gpu };
  size: LayerSize;
};
/** Where the layer of each batch that needs one goes, with its number among the parts of the frame. */
type Layers = ReadonlyMap<Batch, Box & { part: number }>;
type Buffers = {
  instances: Gpu; corners: Gpu; shapes: Gpu; parts: Gpu; sdf: Gpu; vertices: Gpu; places: Gpu;
  /** For the world, if GI is about to shine on it. */
  gi?: MaterialLights;
};
/** Bind groups with the lights of sprites that have a material, and of those in space. */
type MaterialLights = { material: Gpu; space: Gpu };

/** Of a custom shader: 2 built in and 14 of the game, four numbers each. */
const PARAMS = 16;
const BUILT_IN_PARAMS = 2;

const over = { srcFactor: "one", dstFactor: "one-minus-src-alpha" };
/** For a layer of shapes, whose colors are multiplied by their alpha. */
const LAYER_BLEND = { color: over, alpha: over };
/** As `blend_state_for` in sprite.rs: alpha, additive, multiply, screen. */
const BLENDS = [
  { color: { srcFactor: "src-alpha", dstFactor: "one-minus-src-alpha" }, alpha: over },
  { color: { srcFactor: "src-alpha", dstFactor: "one" }, alpha: { srcFactor: "one", dstFactor: "one" } },
  { color: { srcFactor: "dst", dstFactor: "one-minus-src-alpha" }, alpha: { srcFactor: "dst-alpha", dstFactor: "one-minus-src-alpha" } },
  { color: { srcFactor: "one", dstFactor: "one-minus-src" }, alpha: over },
];

/** Clears the surface, which every frame needs. */
const NOTHING: Step = { attached: false, fresh: true, batches: [] };

const DEPTH_STENCIL = "depth24plus-stencil8";
/** Per pixel of the layer of shapes. WebGPU has four on every device, and no other number. */
const SAMPLES = 4;

const isArea = (stencil: Stencil) => stencil === "add" || stencil === "remove";

/** As `Stencil::state` in depth_stencil.rs. */
function depthStencil(stencil: Stencil, phase: Phase) {
  if (stencil === "absent") return undefined;
  const face = {
    compare: stencil === "ignore" ? "always" : "equal",
    passOp: stencil === "add" ? "increment-clamp" : stencil === "remove" ? "zero" : "keep",
  };
  return {
    format: DEPTH_STENCIL, stencilFront: face, stencilBack: face,
    depthWriteEnabled: phase === "cutout", depthCompare: phase === "flat" ? "always" : "greater-equal",
  };
}

/** Places of numbers that follow each other in a vertex buffer. */
function attributes(firstLocation: number, ...floats: number[]) {
  let offset = 0;
  return floats.map((count, i) => {
    const attribute = { shaderLocation: firstLocation + i, offset, format: count === 1 ? "float32" : `float32x${count}` };
    offset += count * 4;
    return attribute;
  });
}

const INSTANCES = { arrayStride: INSTANCE_FLOATS * 4, stepMode: "instance", attributes: attributes(2, 2, 2, 2, 2, 4, 4) };
/** A corner of the unit square is its own UV. */
const SPRITE_BUFFERS = [{ arrayStride: 8, attributes: [...attributes(0, 2), ...attributes(1, 2)] }, INSTANCES];
/** The UVs of a mesh are apart, so that its positions can change alone. */
const MESH_BUFFERS = [{ arrayStride: 8, attributes: attributes(0, 2) }, INSTANCES, { arrayStride: 8, attributes: attributes(1, 2) }];
const COLORED_MESH_BUFFERS = [...MESH_BUFFERS, { arrayStride: 16, attributes: attributes(8, 4) }];
/** The corners go from -1 to 1. Their UVs are not used. */
const SDF_BUFFERS = [
  { arrayStride: 16, attributes: attributes(0, 2, 2) },
  { arrayStride: SDF_FLOATS * 4, stepMode: "instance", attributes: attributes(2, 2, 1, 1, 1, 1, 2, 4) },
];
const PLACE_BUFFERS = [...SPRITE_BUFFERS, { arrayStride: PLACE_FLOATS * 4, stepMode: "instance", attributes: attributes(8, 4, 4) }];
const SHAPE_BUFFERS = [{ arrayStride: CORNER_FLOATS * 4, attributes: attributes(0, 2, 4, 2) }];
/** Shapes that need no layer, as the game packed them. */
const COVER_BUFFERS = [{ arrayStride: SHAPE_STRIDE * 4, stepMode: "instance", attributes: attributes(0, 4, 4, 4) }];
/** Floats per part of a surface that a layer covers: its box, and the size of the surface. */
const PART_FLOATS = 6;
const PART_BUFFER = { arrayStride: PART_FLOATS * 4, stepMode: "instance", attributes: attributes(3, 4, 2) };

/** The WGSL around the fragment shader of a game, as `build_custom_wgsl` in shader.rs. */
export function customShader(fragment: string): string {
  return `${shaders.sprite.slice(0, shaders.sprite.indexOf("@fragment"))}
${shaders.sheet}
${shaders.random}
struct ShaderParams {
    time: f32,
    delta: f32,
    resolution: vec2<f32>,
    mouse: vec2<f32>,
    _pad: vec2<f32>,
    values: array<vec4<f32>, 14>,
};
@group(3) @binding(0)
var<uniform> shader_params: ShaderParams;
${fragment}`;
}

/** In place of an image of colors that cannot be loaded, as in core/src/renderer/requests.rs. */
export const MISSING: Pixels = { width: 1, height: 1, rgba: new Uint8Array([255, 0, 255, 255]) };

/**
 * Whether a sprite with a depth has to be blended, as in core/src/renderer/texture.rs. Smooth sampling makes pixels that
 * are partly transparent between one that is there and a hole.
 */
export function hasSoftPixels(rgba: ArrayLike<number>, smooth: boolean): boolean {
  for (let at = 3; at < rgba.length; at += 4) if (rgba[at] < 255 && (smooth || rgba[at] > 0)) return true;
  return false;
}

/** The pixels of an ImageBitmap. */
function readImage(image: { width: number; height: number }): Uint8ClampedArray {
  const context = new (globalThis as any).OffscreenCanvas(image.width, image.height).getContext("2d", { willReadFrequently: true });
  context.drawImage(image, 0, 0);
  return context.getImageData(0, 0, image.width, image.height).data;
}

export interface Renderer {
  addPixels(id: number, pixels: Pixels, sampling: Sampling): void;
  /** An ImageBitmap that was decoded without changing its colors. False if the GPU cannot hold it. */
  addImage(id: number, image: { width: number; height: number }, sampling: Sampling): boolean;
  /** Its textures may still be on their way. */
  addMaterial(id: number, material: MaterialAsset): void;
  addMesh(id: number, mesh: MeshAsset): void;
  addTarget(id: number, width: number, height: number, filtering: "nearest" | "linear"): void;
  removeTarget(id: number): void;
  /** Materials that read it go on without it. */
  removeTexture(id: number): void;
  /** Effects are applied in the order that they were added. */
  addEffect(id: number, effect: EffectName): void;
  removeEffect(id: number): void;
  /** Without a source, the text shader. */
  addShader(id: number, name: string, source?: string): void;
  render(frame: FrameOutput, input: FrameInput): void;
}

export function createRenderer(gpu: Gpu, device: Gpu, canvas: Gpu, fail: (message: string) => void): Renderer {
  const canvasFormat = gpu.getPreferredCanvasFormat();
  // Shaders give linear light, as in the native window
  const format = `${canvasFormat}-srgb`;
  const context = canvas.getContext("webgpu");
  context.configure({ device, format: canvasFormat, viewFormats: [format], alphaMode: "opaque" });

  const tools = createTools(device, fail);
  const { bind, bindLayout, compile, filled, pipelineLayout, uniform } = tools;
  const cameraLayout = bindLayout(VERTEX, "buffer");
  const lightingLayout = bindLayout(FRAGMENT, "buffer");
  const paramsLayout = bindLayout(FRAGMENT, "buffer");
  /** One buffer has what each use of a shader reads in the frame. */
  const usesLayout = device.createBindGroupLayout({
    entries: [{ binding: 0, visibility: FRAGMENT, buffer: { hasDynamicOffset: true, minBindingSize: PARAMS * 16 } }],
  });
  const textureLayout = bindLayout(FRAGMENT, "texture", "sampler");
  const layerLayout = bindLayout(FRAGMENT, "texture");
  const materialLightingLayout = bindLayout(FRAGMENT, "buffer", "texture", "sampler");
  /** The same, and the lights that have a height. The corners of a sprite find out which of their boxes matter for it. */
  const spaceLightingLayout = bindLayout(VERTEX | FRAGMENT, "buffer", "texture", "sampler", "buffer");
  const materialLayout = bindLayout(FRAGMENT, "texture", "texture", "buffer");
  const layouts = {
    shape: pipelineLayout(cameraLayout),
    layer: pipelineLayout(layerLayout),
    sdf: pipelineLayout(cameraLayout, paramsLayout),
    sprite: pipelineLayout(cameraLayout, textureLayout, lightingLayout),
    custom: pipelineLayout(cameraLayout, textureLayout, lightingLayout, usesLayout),
    material: pipelineLayout(cameraLayout, textureLayout, materialLightingLayout, materialLayout),
    space: pipelineLayout(cameraLayout, textureLayout, spaceLightingLayout, materialLayout),
  };
  const spriteModule = compile("sprite", shaders.sprite);
  const shapeModule = compile("geom", shaders.geom);
  /** Compiled for the first sprite with a material. */
  let materialModule: Gpu;
  /** Compiled for the first sprite that `lightSpace()` lights. */
  let spaceModule: Gpu;

  /** What a material has where it says nothing: a flat surface that does not glow. */
  const texel = (...rgba: number[]) => {
    const texture = device.createTexture({ size: [1, 1], format: "rgba8unorm", usage: TEXTURE_BINDING | TEXTURE_COPY_DST });
    device.queue.writeTexture({ texture }, new Uint8Array(rgba), {}, [1, 1]);
    return texture.createView();
  };
  const flat = texel(128, 128, 255, 255);
  const black = texel(0, 0, 0, 0);
  const smoothSampler = device.createSampler({ magFilter: "linear", minFilter: "linear" });

  const spaceNumbers = new Float32Array(12 + (MAX_SPACE_LIGHTS + MAX_SPACE_BOXES) * 8);
  const spaceLights = device.createBuffer({ size: spaceNumbers.byteLength, usage: UNIFORM | COPY_DST });
  /** `gi` is the light that GI will multiply the picture by afterwards. */
  const materialLights = (lights: Gpu, gi: Gpu): MaterialLights => ({
    material: bind(materialLightingLayout, { buffer: lights }, gi, smoothSampler),
    space: bind(spaceLightingLayout, { buffer: lights }, gi, smoothSampler, { buffer: spaceLights }),
  });
  const space = () => {
    const lighting = uniform(LIGHTS_FLOATS, lightingLayout);
    return { camera: uniform(20, cameraLayout), lighting, materials: materialLights(lighting.buffer, black) };
  };
  const spaces = { world: space(), screen: space() };

  // --- Pipelines, made when they are first needed ---

  type Look = { stencil: Stencil; phase?: Phase; blend?: number; samples?: number };
  const createPipeline = (
    layout: Gpu, module: Gpu, [vertex, fragment]: string[], buffers: Gpu[], { stencil, phase = "flat", blend = 0, samples = 1 }: Look,
    blending: Gpu = BLENDS[blend],
  ) =>
    device.createRenderPipeline({
      layout,
      vertex: { module, entryPoint: vertex, buffers },
      fragment: { module, entryPoint: fragment, targets: [{ format, blend: blending, writeMask: isArea(stencil) ? 0 : 0xf }] },
      primitive: { topology: "triangle-list" },
      depthStencil: depthStencil(stencil, phase),
      multisample: { count: samples },
    });
  /** The modules of custom shaders. */
  const custom = new Map<number, Gpu>();
  let uses: FrameOutput["shaderUses"] = [];
  const moduleOf = (use: number) => custom.get(uses[use - 1].shader);
  const modules = new Map<string, Gpu>();
  const pipelines = new Map<string, Gpu>();
  const pipelineOf = (batch: Batch, hasMaterial = false) => {
    const { stencil } = batch;
    const key = batch.kind === "shapes" ? `shapes ${stencil} ${batch.needsLayer}` : batch.kind === "mist" ? `mist ${stencil}` : batch.kind === "sdf" ? `sdf ${stencil} ${batch.key}`
      : `${batch.inSpace ? "space" : hasMaterial || (batch.shader && uses[batch.shader - 1].shader)} ${batch.blend} ${batch.phase} ${stencil} ${batch.mesh > 0} ${batch.color >= 0}`;
    let found = pipelines.get(key);
    if (!found) {
      found = batch.kind === "shapes" ? shapePipeline(batch) : batch.kind === "mist" ? mistPipeline(stencil) : batch.kind === "sdf" ? sdfPipeline(batch) : spritePipeline(batch, hasMaterial);
      pipelines.set(key, found);
    }
    return found;
  };
  const sdfPipeline = ({ shape, stencil }: Batch & { kind: "sdf" }) =>
    createPipeline(layouts.sdf, compile(`SDF ${shape.expr}`, sdfShader(shape)), ["vs_main", "fs_main"], SDF_BUFFERS, { stencil });
  /** Draws the area of a mask, puts a layer over the surface, or draws shapes that need none. */
  const shapePipeline = ({ stencil, needsLayer }: Batch & { kind: "shapes" }) =>
    isArea(stencil) ? createPipeline(layouts.shape, shapeModule, ["vs_main", "fs_area"], SHAPE_BUFFERS, { stencil })
    : needsLayer ? createPipeline(layouts.layer, shapeModule, ["vs_layer", "fs_layer"], [PART_BUFFER], { stencil }, LAYER_BLEND)
    : createPipeline(layouts.shape, shapeModule, ["vs_cover", "fs_cover"], COVER_BUFFERS, { stencil });
  const layerPipeline = createPipeline(
    layouts.shape, shapeModule, ["vs_part", "fs_main"], [...SHAPE_BUFFERS, PART_BUFFER], { stencil: "absent", samples: SAMPLES });
  const spritePipeline = (batch: Batch & { kind: "sprites" }, hasMaterial: boolean) => {
    const isColored = batch.color >= 0;
    const buffers = isColored ? COLORED_MESH_BUFFERS : batch.mesh ? MESH_BUFFERS : SPRITE_BUFFERS;
    const vertex = isColored ? "vs_colored" : "vs_main";
    if (batch.shader) return createPipeline(layouts.custom, moduleOf(batch.shader), [vertex, "fs_main"], buffers, batch);
    const isCutout = batch.phase === "cutout" || isArea(batch.stencil);
    if (batch.inSpace) {
      spaceModule ??= compile("space light", shaders.sprite + shaders.material + shaders.space_light);
      return createPipeline(layouts.space, spaceModule, ["vs_space", isCutout ? "fs_space_cutout" : "fs_space"], PLACE_BUFFERS, batch);
    }
    if (!hasMaterial) return createPipeline(layouts.sprite, spriteModule, [vertex, isCutout ? "fs_cutout" : "fs_main"], buffers, batch);
    materialModule ??= compile("material", shaders.sprite + shaders.material);
    const fragment = `fs_material${batch.mesh ? "_mesh" : ""}${isCutout ? "_cutout" : ""}`;
    return createPipeline(layouts.material, materialModule, [isColored ? "vs_material_colored" : "vs_material", fragment], buffers, batch);
  };

  // --- Buffers ---

  const quad = filled(VERTEX_BUFFER, new Float32Array([0, 0, 1, 0, 1, 1, 0, 0, 1, 1, 0, 1]));
  const sdfQuad = filled(VERTEX_BUFFER, new Float32Array(
    [[-1, -1], [1, -1], [1, 1], [-1, -1], [1, 1], [-1, 1]].flatMap(([x, y]) => [x, y, (x + 1) / 2, (y + 1) / 2])));
  /** The native renderer always says 0 too. */
  const sdfTime = uniform(4, paramsLayout);
  /** The numbers of a frame in a buffer that grows. */
  const vertexBuffer = () => {
    let buffer: Gpu = null;
    return ({ data, length }: Floats) => {
      if (!buffer || buffer.size < length * 4) {
        buffer?.destroy();
        buffer = device.createBuffer({ size: data.byteLength, usage: VERTEX_BUFFER | COPY_DST });
      }
      device.queue.writeBuffer(buffer, 0, data, 0, length);
      return buffer;
    };
  };
  const uploadInstances = vertexBuffer();
  const uploadCorners = vertexBuffer();
  const uploadShapes = vertexBuffer();
  const uploadParts = vertexBuffer();
  const uploadSdf = vertexBuffer();
  const uploadVertices = vertexBuffer();
  const uploadPlaces = vertexBuffer();
  const numbers = new FrameNumbers();
  const parts = new Floats();

  // --- What the game loaded ---

  /** Textures with a bind group that goes on with the pixels at the edge, and one that repeats the texture. */
  const textures = new Map<number, { texture: Gpu; view: Gpu; clamped: Gpu; repeated: Gpu }>();
  /** Textures that can be partly transparent. A render target can be anything. */
  const soft = new Set<number>();
  /** Each of them is a texture too. */
  const targets = new Map<number, Surface & { texture: Gpu }>();
  const meshes = new Map<number, { positions: Gpu; uvs: Gpu; indices: Gpu; count: number }>();
  const materials = new Map<number, MaterialAsset & { group?: Gpu }>();
  /** For sprites in space, whose shader always reads one. */
  const noMaterial: MaterialAsset & { group?: Gpu } = { type: "material", normal: 0, emissive: 0, emissiveIntensity: 0 };
  const bindMaterial = (material: MaterialAsset & { group?: Gpu }) => {
    if (material.group) return material.group;
    const intensity = filled(UNIFORM, new Float32Array([material.emissiveIntensity, 0, 0, 0]));
    const channel = (id: number, absent: Gpu) => textures.get(id)?.view ?? absent;
    return material.group = bind(materialLayout, channel(material.normal, flat), channel(material.emissive, black), { buffer: intensity });
  };

  /** The materials that read this texture look for it again. */
  const forgetIn = (id: number) => {
    for (const material of materials.values()) if ([material.normal, material.emissive].includes(id)) material.group = undefined;
  };
  const addTexture = (id: number, width: number, height: number, format: string, filter: "linear" | "nearest") => {
    const max = device.limits.maxTextureDimension2D;
    if (width < 1 || height < 1 || width > max || height > max) {
      fail(`Texture ${id} is ${width}x${height}. Each side has to be from 1 to ${max} pixels`);
      return null;
    }
    const texture = device.createTexture({ size: [width, height], format, usage: TEXTURE_BINDING | TEXTURE_COPY_DST | RENDER_ATTACHMENT });
    const view = texture.createView();
    const bindTexture = (address: string) =>
      bind(textureLayout, view, device.createSampler({ magFilter: filter, minFilter: filter, addressModeU: address, addressModeV: address }));
    textures.set(id, { texture, view, clamped: bindTexture("clamp-to-edge"), repeated: bindTexture("repeat") });
    forgetIn(id);
    return texture;
  };
  const addColors = (id: number, { width, height }: { width: number; height: number }, { smooth, srgb, red }: Sampling) =>
    addTexture(id, width, height, red ? "r8unorm" : srgb ? "rgba8unorm-srgb" : "rgba8unorm", smooth ? "linear" : "nearest");

  const addPixels: Renderer["addPixels"] = (id, { width, height, rgba }, sampling) => {
    const fits = rgba.length === width * height * 4;
    if (!fits) fail(`Texture ${id} has ${rgba.length} bytes, not four per pixel for ${width}x${height}`);
    const texture = fits && addColors(id, { width, height }, sampling);
    if (texture && hasSoftPixels(rgba, sampling.smooth)) soft.add(id);
    if (texture) device.queue.writeTexture({ texture }, rgba, { bytesPerRow: width * 4 }, [width, height]);
    else if (sampling.srgb) addPixels(id, MISSING, sampling);
  };

  // --- What a frame sets ---

  const setLights = (target: Gpu, lighting: Lights) => device.queue.writeBuffer(target, 0, lightNumbers(lighting));
  setLights(spaces.screen.lighting.buffer, { ambient: { r: 1, g: 1, b: 1 }, directionalLights: [], pointLights: [], spotLights: [] });

  const setSpaceLights = (target: Gpu, { shadows, view, ambient, lights, boxes }: SpaceLighting) => {
    spaceNumbers.fill(0);
    spaceNumbers.set([view.tileW, view.tileH, view.tileZ, 0, ambient.r, ambient.g, ambient.b, 0]);
    const count = Math.min(boxes.length / 6, MAX_SPACE_BOXES);
    const used = lights.slice(0, MAX_SPACE_LIGHTS);
    new Uint32Array(spaceNumbers.buffer).set([used.length, count, shadows === "rays" ? 1 : 0], 8);
    used.forEach((l, i) => spaceNumbers.set([l.x, l.y, l.z, l.radius, l.r, l.g, l.b, l.intensity], 12 + i * 8));
    for (let i = 0; i < count; i++) {
      const at = 12 + (MAX_SPACE_LIGHTS + i) * 8;
      spaceNumbers.set(boxes.subarray(i * 6, i * 6 + 3), at);
      spaceNumbers.set(boxes.subarray(i * 6 + 3, i * 6 + 6), at + 4);
    }
    device.queue.writeBuffer(target, 0, spaceNumbers);
  };

  let time = 0;
  /** The parameters of all uses, and the bind group that shows one of them. */
  let useBuffer: Gpu;
  let useParams: Gpu;
  const setUses = (list: FrameOutput["shaderUses"], { dt, viewport, mouse }: FrameInput) => {
    uses = list;
    time += dt;
    if (!list.length) return;
    // A use has 256 bytes, which is as far apart as any GPU wants the offsets to be
    const params = new Float32Array(list.length * PARAMS * 4);
    list.forEach(({ values }, i) => {
      params.set([time, dt, viewport.width, viewport.height, mouse.x, mouse.y], i * PARAMS * 4);
      params.set(values, (i * PARAMS + BUILT_IN_PARAMS) * 4);
    });
    if (!useBuffer || useBuffer.size < params.byteLength) {
      useBuffer?.destroy();
      useBuffer = device.createBuffer({ size: params.byteLength * 2, usage: UNIFORM | COPY_DST });
      useParams = bind(usesLayout, { buffer: useBuffer, size: PARAMS * 16 });
    }
    device.queue.writeBuffer(useBuffer, 0, params);
  };

  // --- Drawing ---

  const attachment = (surface: Surface) => {
    const { width, height, depths } = surface;
    if (depths?.width !== width || depths.height !== height) {
      depths?.destroy();
      surface.depths = device.createTexture({ size: [width, height], format: DEPTH_STENCIL, usage: RENDER_ATTACHMENT });
    }
    return surface.depths.createView();
  };

  const freeLayer = ({ layer }: Surface) => {
    layer?.samples.destroy();
    layer?.mean.destroy();
  };
  /** Find the parts of a surface that layers cover in this frame, and make its layer large enough for each of them. */
  const placeLayers = (surface: Surface, steps: Step[], views: Record<Batch["space"], Float32Array>, layers: Map<Batch, Box & { part: number }>) => {
    const needed = { width: 0, height: 0 };
    for (const { batches } of steps) for (const batch of batches) {
      const box = batch.kind === "shapes" && batch.needsLayer && boxOf(numbers.corners, batch.first, batch.count, views[batch.space], surface);
      if (!box) continue;
      layers.set(batch, { ...box, part: parts.length / PART_FLOATS });
      parts.append([box.x, box.y, box.width, box.height, surface.width, surface.height]);
      needed.width = Math.max(needed.width, box.width);
      needed.height = Math.max(needed.height, box.height);
    }
    const { size, layer } = surface;
    size.fit(needed, surface);
    const { width, height } = size;
    if (layer && layer.mean.width === width && layer.mean.height === height) return;
    freeLayer(surface);
    surface.layer = undefined;
    if (!width) return;
    const texture = (sampleCount: number, usage: number) =>
      device.createTexture({ size: [width, height], format, sampleCount, usage: RENDER_ATTACHMENT | usage });
    const mean = texture(1, TEXTURE_BINDING);
    surface.layer = { samples: texture(SAMPLES, 0), mean, group: bind(layerLayout, mean.createView()) };
  };
  /** Draw shapes with four samples per pixel, so that their edges are smooth. As `draw_layer` in geometry.rs. */
  const drawLayer = (
    encoder: Gpu, { layer }: Surface, { space, count, first }: Batch, { width, height, part }: Box & { part: number }, { corners, parts }: Buffers,
  ) => {
    const { samples, mean } = layer!;
    const pass = encoder.beginRenderPass({
      colorAttachments: [{ view: samples.createView(), resolveTarget: mean.createView(), clearValue: [0, 0, 0, 0], loadOp: "clear", storeOp: "discard" }],
    });
    pass.setPipeline(layerPipeline);
    pass.setBindGroup(0, spaces[space].camera.group);
    pass.setViewport(0, 0, width, height, 0, 1);
    pass.setVertexBuffer(0, corners);
    pass.setVertexBuffer(1, parts);
    pass.draw(count, 1, first, part);
    pass.end();
  };

  /**
   * Draw into a surface, which is cleared before if there is a color. Steps without masks and depth share a render pass
   * until shapes come that need a layer, which is drawn in between.
   */
  const drawSteps = (encoder: Gpu, surface: Surface, clearValue: Gpu | undefined, steps: Step[], layers: Layers, buffers: Buffers) => {
    let pass: Gpu;
    let hasAttachment = false;
    for (const step of steps.length ? steps : [NOTHING]) {
      const shapes = step.batches.find((batch) => layers.has(batch));
      if (!pass || hasAttachment || step.attached || shapes) {
        const loadOp = pass || !clearValue ? "load" : "clear";
        pass?.end();
        if (shapes) drawLayer(encoder, surface, shapes, layers.get(shapes)!, buffers);
        hasAttachment = step.attached;
        pass = encoder.beginRenderPass({
          colorAttachments: [{ view: surface.view, clearValue, loadOp, storeOp: "store" }],
          depthStencilAttachment: step.attached ? {
            view: attachment(surface), depthClearValue: 0, depthLoadOp: step.fresh ? "clear" : "load", depthStoreOp: "store",
            stencilClearValue: STENCIL_START, stencilLoadOp: "clear", stencilStoreOp: "discard",
          } : undefined,
        });
      }
      drawStep(pass, step, surface, layers, buffers);
    }
    pass.end();
  };

  const drawStep = (
    pass: Gpu, { attached, batches }: Step, { layer }: Surface, layers: Layers, { instances, corners, shapes, parts, sdf, vertices, places, gi }: Buffers,
  ) => {
    for (const batch of batches) {
      const { camera, lighting, materials: ownLights } = spaces[batch.space];
      if (attached) pass.setStencilReference(batch.reference);
      pass.setBindGroup(0, camera.group);
      if (batch.kind === "shapes") {
        const placed = layers.get(batch);
        if (batch.needsLayer && !placed) continue; // Outside of the surface
        pass.setPipeline(pipelineOf(batch));
        if (placed) {
          pass.setBindGroup(0, layer!.group);
          pass.setVertexBuffer(0, parts);
          pass.draw(6, 1, 0, placed.part);
        } else if (isArea(batch.stencil)) {
          pass.setVertexBuffer(0, corners);
          pass.draw(batch.count, 1, batch.first);
        } else {
          pass.setVertexBuffer(0, shapes);
          pass.draw(6, batch.count, 0, batch.first);
        }
        continue;
      }
      if (batch.kind === "mist") {
        pass.setPipeline(pipelineOf(batch));
        mist!.renderer.over(pass);
        continue;
      }
      if (batch.kind === "sdf") {
        pass.setPipeline(pipelineOf(batch));
        pass.setBindGroup(1, sdfTime.group);
        pass.setVertexBuffer(0, sdfQuad);
        pass.setVertexBuffer(1, sdf);
        pass.draw(6, batch.count, 0, batch.first);
        continue;
      }
      const texture = textures.get(batch.texture);
      const mesh = meshes.get(batch.mesh);
      if (!texture || (batch.shader && !moduleOf(batch.shader))) continue; // Not loaded yet
      const material = materials.get(batch.material) ?? (batch.inSpace ? noMaterial : undefined);
      const lights = batch.space === "world" && gi || ownLights;
      pass.setPipeline(pipelineOf(batch, material !== undefined));
      pass.setBindGroup(1, batch.repeat ? texture.repeated : texture.clamped);
      pass.setBindGroup(2, batch.inSpace ? lights.space : material ? lights.material : lighting.group);
      if (batch.shader) pass.setBindGroup(3, useParams, [(batch.shader - 1) * PARAMS * 16]);
      else if (material) pass.setBindGroup(3, bindMaterial(material));
      if (batch.inSpace) {
        // Their places are apart, so both begin where this batch does
        pass.setVertexBuffer(0, quad);
        pass.setVertexBuffer(1, instances, batch.first * INSTANCE_FLOATS * 4);
        pass.setVertexBuffer(2, places, batch.place * PLACE_FLOATS * 4);
        pass.draw(6, batch.count);
        continue;
      }
      pass.setVertexBuffer(1, instances);
      if (!mesh) {
        pass.setVertexBuffer(0, quad);
        pass.draw(6, batch.count, 0, batch.first);
        continue;
      }
      if (batch.vertex < 0) pass.setVertexBuffer(0, mesh.positions);
      else pass.setVertexBuffer(0, vertices, batch.vertex * 8);
      pass.setVertexBuffer(2, mesh.uvs);
      if (batch.color >= 0) pass.setVertexBuffer(3, vertices, batch.color * 8);
      pass.setIndexBuffer(mesh.indices, "uint16");
      pass.drawIndexed(batch.triangles ? batch.triangles * 3 : mesh.count, batch.count, 0, 0, batch.first);
    }
  };

  // --- Mist ---

  /** Made for the first mist. Its lights are apart from those of the sprites, because a frame can have mist without `lightSpace()`. */
  let mist: { renderer: MistRenderer; lights: Gpu; space: Gpu; reach: Gpu; module: Gpu; over: Gpu } | undefined;
  const createMistRenderer = () => {
    const module = compile("mist", shaders.sprite + shaders.material + shaders.space_light + shaders.mist);
    const lights = device.createBuffer({ size: spaceNumbers.byteLength, usage: UNIFORM | COPY_DST });
    const renderer = createMist(tools, module, cameraLayout, spaceLightingLayout);
    const highest = { operation: "max", srcFactor: "one", dstFactor: "one" };
    return {
      renderer, lights, module,
      space: bind(spaceLightingLayout, { buffer: spaces.world.lighting.buffer }, black, smoothSampler, { buffer: lights }),
      reach: device.createRenderPipeline({
        layout: pipelineLayout(cameraLayout, textureLayout, spaceLightingLayout, renderer.lookLayout),
        vertex: { module, entryPoint: "vs_reach", buffers: PLACE_BUFFERS },
        fragment: { module, entryPoint: "fs_reach", targets: [{ format: REACH_FORMAT, blend: { color: highest, alpha: highest } }] },
      }),
      over: pipelineLayout(cameraLayout, ...renderer.overLayouts),
    };
  };
  const mistPipeline = (stencil: Stencil) => createPipeline(mist!.over, mist!.module, ["vs_over", "fs_over"], [], { stencil }, LAYER_BLEND);
  /** Before the frame is drawn, because the picture is one of its draws. */
  const prepareMist = (shown: Mist, lighting: FrameOutput["lighting"], batches: readonly ReachBatch[], { instances, places }: Buffers) => {
    const { renderer, lights, space, reach } = mist!;
    const nothing = { shadows: "rays", lights: [], boxes: new Float32Array(0), ambient: shown.ambient } as const;
    setSpaceLights(lights, { ...(lighting.space ?? nothing), view: shown.view });
    const encoder = device.createCommandEncoder();
    renderer.prepare(encoder, shown, space, (pass, camera, look) => {
      pass.setPipeline(reach);
      pass.setBindGroup(0, camera);
      pass.setBindGroup(2, space);
      pass.setBindGroup(3, look);
      pass.setVertexBuffer(0, quad);
      for (const { texture: id, repeat, first, place, count } of batches) {
        const texture = textures.get(id);
        if (!texture) continue; // Not loaded yet
        pass.setBindGroup(1, repeat ? texture.repeated : texture.clamped);
        pass.setVertexBuffer(1, instances, first * INSTANCE_FLOATS * 4);
        pass.setVertexBuffer(2, places, place * PLACE_FLOATS * 4);
        pass.draw(6, count);
      }
    });
    device.queue.submit([encoder.finish()]);
  };

  const window: Surface = { view: null, width: 0, height: 0, size: new LayerSize() };
  const effects = createEffects(tools, format);
  /** Made when a game first turns GI on. */
  let radiance: ReturnType<typeof createRadiance> | undefined;

  return {
    addPixels,
    addImage(id, image, sampling) {
      const texture = addColors(id, image, sampling);
      if (texture && !sampling.red && hasSoftPixels(readImage(image), sampling.smooth)) soft.add(id);
      if (texture) device.queue.copyExternalImageToTexture({ source: image }, { texture }, [image.width, image.height]);
      else if (sampling.srgb) addPixels(id, MISSING, sampling);
      (image as { close?(): void }).close?.(); // Its pixels take as much memory as the texture
      return texture !== null;
    },
    addMaterial(id, material) {
      materials.set(id, { ...material });
    },
    addMesh(id, { positions, uvs, indices }) {
      meshes.set(id, {
        positions: filled(VERTEX_BUFFER, positions), uvs: filled(VERTEX_BUFFER, uvs),
        indices: filled(INDEX_BUFFER, indices), count: indices.length,
      });
    },
    addTarget(id, width, height, filtering) {
      const texture = addTexture(id, width, height, format, filtering);
      if (texture) soft.add(id);
      if (texture) targets.set(id, { texture, view: texture.createView(), width, height, size: new LayerSize() });
    },
    removeTarget(id) {
      const target = targets.get(id);
      target?.texture.destroy();
      target?.depths?.destroy();
      if (target) freeLayer(target);
      targets.delete(id);
      soft.delete(id);
      textures.delete(id);
    },
    removeTexture(id) {
      textures.get(id)?.texture.destroy();
      textures.delete(id);
      soft.delete(id);
      forgetIn(id);
    },
    addEffect: effects.add,
    removeEffect: effects.remove,
    addShader(id, name, source = shaders.msdf) {
      let module = modules.get(source);
      if (!module) modules.set(source, module = compile(name, customShader(source)));
      custom.set(id, module);
    },

    render({ camera, background, lighting, passes, shaderUses, effectParams }, input) {
      numbers.clear();
      // The passes of a render target follow each other, and those of the window come last
      const surfaces: { target: number | null; world: Step[]; screen: Step[] }[] = [];
      const add = (target: number | null) => surfaces.push({ target, world: [], screen: [] });
      for (const pass of passes) {
        if (surfaces.at(-1)?.target !== pass.target) add(pass.target);
        surfaces.at(-1)![pass.space].push(...planPass(pass, numbers, soft, lighting.space !== undefined));
      }
      if (surfaces.at(-1)?.target !== null) add(null);
      const misty = passes.find((pass) => pass.mist);
      const reach = misty ? planReach(misty, numbers) : [];

      const { width, height } = canvas;
      const shown = context.getCurrentTexture().createView({ format });
      Object.assign(window, { view: effects.any ? effects.input(width, height) : shown, width, height });
      const corner = { x: 0, y: 0, zoom: 1 };
      parts.length = 0;
      const layers = new Map<Batch, Box & { part: number }>();
      const shownOn = surfaces.flatMap(({ target, world, screen }) => {
        const surface = target === null ? window : targets.get(target);
        if (!surface) return [];
        // A target shows its whole area from the corner, whatever the camera does
        const [view, size] = target === null ? [camera, input.viewport] : [corner, surface];
        const views = { world: viewMatrix(view, size), screen: viewMatrix(corner, size) };
        placeLayers(surface, [...world, ...screen], views, layers);
        return [{ target, world, screen, surface, views }];
      });
      const buffers = {
        instances: uploadInstances(numbers.instances), corners: uploadCorners(numbers.corners), shapes: uploadShapes(numbers.shapes),
        parts: uploadParts(parts),
        sdf: uploadSdf(numbers.sdf), vertices: uploadVertices(numbers.vertices), places: uploadPlaces(numbers.places),
      };
      setLights(spaces.world.lighting.buffer, lighting);
      if (lighting.space) setSpaceLights(spaceLights, lighting.space);
      if (misty) {
        mist ??= createMistRenderer();
        prepareMist(misty.mist!, lighting, reach, buffers);
      }
      setUses(shaderUses, input);
      effects.setParams(effectParams);

      for (const { target, world, screen, surface, views } of shownOn) {
        const pixels = new Float32Array([surface.width, surface.height]);
        for (const space of ["world", "screen"] as const) {
          const { buffer } = spaces[space].camera;
          device.queue.writeBuffer(buffer, 0, views[space]);
          device.queue.writeBuffer(buffer, 64, pixels);
        }
        // A target starts out transparent
        const clear = target === null ? { ...toLinear(background), a: 1 } : { r: 0, g: 0, b: 0, a: 0 };
        const encoder = device.createCommandEncoder();
        if (target === null && lighting.gi.enabled) {
          radiance ??= createRadiance(tools, format);
          const light = radiance.compute(encoder, lighting, camera, input.viewport);
          drawSteps(encoder, surface, clear, world, layers, { ...buffers, gi: materialLights(spaces.world.lighting.buffer, light) });
          radiance.compose(encoder, surface.view); // It never reaches the screen space
          if (screen.length) drawSteps(encoder, surface, undefined, screen, layers, buffers);
        } else {
          drawSteps(encoder, surface, clear, [...world, ...screen], layers, buffers);
        }
        if (target === null && effects.any) effects.apply(encoder, shown);
        // The next surface has another camera in the same buffer
        device.queue.submit([encoder.finish()]);
      }
    },
  };
}
