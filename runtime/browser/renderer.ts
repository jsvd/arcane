/**
 * Draws frames with WebGPU and the WGSL of the native renderer. The order of draws comes from plan.ts.
 * TypeScript 5.9 has no types for WebGPU, and the engine takes no dependencies, so GPU objects are `any`.
 */
import type { FrameInput, FrameOutput, Lighting } from "../host/types.ts";
import type { Pixels } from "./font.ts";
import { CORNER_FLOATS, Floats, INSTANCE_FLOATS, planPass, viewMatrix } from "./plan.ts";
import type { Batch } from "./plan.ts";

type Gpu = any;

/** Files in core/src/renderer/shaders. */
export type Shaders = { sprite: string; geom: string; msdf: string };

/** How a shader reads an image. */
type Sampling = { smooth: boolean; srgb: boolean };

// Values of GPUBufferUsage, GPUShaderStage and GPUTextureUsage
const COPY_DST = 8, VERTEX_BUFFER = 32, UNIFORM = 64;
const VERTEX = 1, FRAGMENT = 2;
const TEXTURE_COPY_DST = 2, TEXTURE_BINDING = 4, RENDER_ATTACHMENT = 16;

const MAX_LIGHTS = 8;
/** Of a custom shader: 2 built in and 14 of the game, four numbers each. */
const PARAMS = 16;
const BUILT_IN_PARAMS = 2;

const over = { srcFactor: "one", dstFactor: "one-minus-src-alpha" };
/** As `blend_state_for` in sprite.rs: alpha, additive, multiply, screen. */
const BLENDS = [
  { color: { srcFactor: "src-alpha", dstFactor: "one-minus-src-alpha" }, alpha: over },
  { color: { srcFactor: "src-alpha", dstFactor: "one" }, alpha: { srcFactor: "one", dstFactor: "one" } },
  { color: { srcFactor: "dst", dstFactor: "one-minus-src-alpha" }, alpha: { srcFactor: "dst-alpha", dstFactor: "one-minus-src-alpha" } },
  { color: { srcFactor: "one", dstFactor: "one-minus-src" }, alpha: over },
];

/** The WGSL around the fragment shader of a game, as `build_custom_wgsl` in shader.rs. */
export function customShader(sprite: string, fragment: string): string {
  return `${sprite.slice(0, sprite.indexOf("@fragment"))}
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

export interface Renderer {
  addPixels(id: number, pixels: Pixels, sampling: Sampling): void;
  /** An ImageBitmap that was decoded without changing its colors. */
  addImage(id: number, image: { width: number; height: number }, sampling: Sampling): void;
  /** Without a source, the text shader. */
  addShader(id: number, name: string, source?: string): void;
  render(frame: FrameOutput, input: FrameInput): void;
}

export function createRenderer(gpu: Gpu, device: Gpu, canvas: Gpu, shaders: Shaders, fail: (message: string) => void): Renderer {
  const format = gpu.getPreferredCanvasFormat();
  // Shaders give linear light, as in the native window
  const viewFormat = `${format}-srgb`;
  const context = canvas.getContext("webgpu");
  context.configure({ device, format, viewFormats: [viewFormat], alphaMode: "opaque" });

  const uniformLayout = (visibility: number) =>
    device.createBindGroupLayout({ entries: [{ binding: 0, visibility, buffer: {} }] });
  const cameraLayout = uniformLayout(VERTEX);
  const lightingLayout = uniformLayout(FRAGMENT);
  const paramsLayout = uniformLayout(FRAGMENT);
  const textureLayout = device.createBindGroupLayout({
    entries: [{ binding: 0, visibility: FRAGMENT, texture: {} }, { binding: 1, visibility: FRAGMENT, sampler: {} }],
  });
  const layout = (...bindGroupLayouts: Gpu[]) => device.createPipelineLayout({ bindGroupLayouts });
  const spriteLayout = layout(cameraLayout, textureLayout, lightingLayout);
  const customLayout = layout(cameraLayout, textureLayout, lightingLayout, paramsLayout);

  /** A buffer that a shader reads as a whole. */
  const uniform = (floats: number, bindLayout: Gpu) => {
    const buffer = device.createBuffer({ size: floats * 4, usage: UNIFORM | COPY_DST });
    return { buffer, group: device.createBindGroup({ layout: bindLayout, entries: [{ binding: 0, resource: { buffer } }] }) };
  };
  const space = () => ({ camera: uniform(16, cameraLayout), lighting: uniform(4 + MAX_LIGHTS * 8, lightingLayout) });
  const spaces = { world: space(), screen: space() };

  /** Compile WGSL. The browser reports its errors later. */
  const compile = (name: string, code: string) => {
    const module = device.createShaderModule({ code });
    module.getCompilationInfo().then(({ messages }: Gpu) => {
      for (const { type, message, lineNum } of messages) {
        if (type === "error") fail(`The shader "${name}" does not compile. Line ${lineNum}: ${message}`);
      }
    }, () => {}); // The device is gone, which the page reports
    return module;
  };
  const spriteModule = compile("sprite", shaders.sprite);
  const shapeModule = compile("geom", shaders.geom);

  const attributes = (firstLocation: number, ...floats: number[]) => {
    let offset = 0;
    return floats.map((count, i) => {
      const attribute = { shaderLocation: firstLocation + i, offset, format: `float32x${count}` };
      offset += count * 4;
      return attribute;
    });
  };
  const pipeline = (pipelineLayout: Gpu, module: Gpu, entryPoint: string, blend: number, buffers: Gpu[]) =>
    device.createRenderPipeline({
      layout: pipelineLayout,
      vertex: { module, entryPoint: "vs_main", buffers },
      fragment: { module, entryPoint, targets: [{ format: viewFormat, blend: BLENDS[blend] }] },
      primitive: { topology: "triangle-list" },
    });
  const spriteBuffers = [
    // A corner of the unit square is its own UV
    { arrayStride: 8, attributes: [0, 1].map((shaderLocation) => ({ shaderLocation, offset: 0, format: "float32x2" })) },
    { arrayStride: INSTANCE_FLOATS * 4, stepMode: "instance", attributes: attributes(2, 2, 2, 2, 2, 4, 4) },
  ];
  const shapePipeline = pipeline(layout(cameraLayout), shapeModule, "fs_main", 0,
    [{ arrayStride: CORNER_FLOATS * 4, attributes: attributes(0, 2, 4) }]);

  type Shader = { module: Gpu; params: Float32Array; uniform: { buffer: Gpu; group: Gpu } };
  const custom = new Map<number, Shader>();
  const modules = new Map<string, Gpu>();
  const pipelines = new Map<string, Gpu>();
  const spritePipeline = ({ shader, blend, cutout }: Batch & { kind: "sprites" }) => {
    const key = `${shader} ${blend} ${cutout}`;
    let found = pipelines.get(key);
    if (!found) {
      found = shader
        ? pipeline(customLayout, custom.get(shader)!.module, "fs_main", blend, spriteBuffers)
        : pipeline(spriteLayout, spriteModule, cutout ? "fs_cutout" : "fs_main", blend, spriteBuffers);
      pipelines.set(key, found);
    }
    return found;
  };

  const corners = new Float32Array([0, 0, 1, 0, 1, 1, 0, 0, 1, 1, 0, 1]);
  const quad = device.createBuffer({ size: corners.byteLength, usage: VERTEX_BUFFER | COPY_DST });
  device.queue.writeBuffer(quad, 0, corners);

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
  const instances = new Floats();
  const shapeCorners = new Floats();

  /** Bind groups by texture: one that goes on with the pixels at the edge, and one that repeats the texture. */
  const textures = new Map<number, { clamped: Gpu; repeated: Gpu }>();
  /** Make a texture and let `fill` write its pixels. */
  const addTexture = (id: number, width: number, height: number, { smooth, srgb }: Sampling, fill: (texture: Gpu) => void) => {
    const max = device.limits.maxTextureDimension2D;
    if (width < 1 || height < 1 || width > max || height > max) {
      return fail(`Texture ${id} is ${width}x${height}. Each side has to be from 1 to ${max} pixels`);
    }
    const texture = device.createTexture({
      size: [width, height], format: srgb ? "rgba8unorm-srgb" : "rgba8unorm",
      usage: TEXTURE_BINDING | TEXTURE_COPY_DST | RENDER_ATTACHMENT,
    });
    fill(texture);
    const filter = smooth ? "linear" : "nearest";
    const bind = (address: string) => device.createBindGroup({
      layout: textureLayout,
      entries: [
        { binding: 0, resource: texture.createView() },
        { binding: 1, resource: device.createSampler({ magFilter: filter, minFilter: filter, addressModeU: address, addressModeV: address }) },
      ],
    });
    textures.set(id, { clamped: bind("clamp-to-edge"), repeated: bind("repeat") });
  };

  const setLights = (target: Gpu, { ambient, pointLights }: Pick<Lighting, "ambient" | "pointLights">) => {
    const lights = pointLights.slice(0, MAX_LIGHTS);
    const data = new Float32Array(4 + MAX_LIGHTS * 8);
    data.set([ambient.r, ambient.g, ambient.b]);
    new Uint32Array(data.buffer)[3] = lights.length;
    lights.forEach((l, i) => data.set([l.x, l.y, l.radius, 0, l.r, l.g, l.b, l.intensity], 4 + i * 8));
    device.queue.writeBuffer(target, 0, data);
  };
  setLights(spaces.screen.lighting.buffer, { ambient: { r: 1, g: 1, b: 1 }, pointLights: [] });

  let time = 0;
  const setParams = (list: readonly number[], { dt, viewport, mouse }: FrameInput) => {
    for (let i = 0; i < list.length; i += 6) {
      const slot = Math.min(list[i + 1] + BUILT_IN_PARAMS, PARAMS - 1);
      custom.get(list[i])?.params.set(list.slice(i + 2, i + 6), slot * 4);
    }
    time += dt;
    for (const { params, uniform: { buffer } } of custom.values()) {
      params.set([time, dt, viewport.width, viewport.height, mouse.x, mouse.y]);
      device.queue.writeBuffer(buffer, 0, params);
    }
  };

  return {
    addPixels(id, { width, height, rgba }, sampling) {
      if (rgba.length !== width * height * 4) {
        return fail(`Texture ${id} has ${rgba.length} bytes, not four per pixel for ${width}x${height}`);
      }
      addTexture(id, width, height, sampling, (texture) =>
        device.queue.writeTexture({ texture }, rgba, { bytesPerRow: width * 4 }, [width, height]));
    },
    addImage(id, image, sampling) {
      addTexture(id, image.width, image.height, sampling, (texture) =>
        device.queue.copyExternalImageToTexture({ source: image }, { texture }, [image.width, image.height]));
    },
    addShader(id, name, source = shaders.msdf) {
      let module = modules.get(source);
      if (!module) modules.set(source, module = compile(name, customShader(shaders.sprite, source)));
      custom.set(id, { module, params: new Float32Array(PARAMS * 4), uniform: uniform(PARAMS * 4, paramsLayout) });
    },

    render({ camera, background, lighting, passes, shaderParams }, input) {
      const { viewport } = input;
      instances.length = 0;
      shapeCorners.length = 0;
      // Render targets are not supported. What goes into one must not end up in the window
      const planned = passes.filter(({ target }) => target === null)
        .map((pass) => ({ space: spaces[pass.space], batches: planPass(pass, instances, shapeCorners) }));

      device.queue.writeBuffer(spaces.world.camera.buffer, 0, viewMatrix(camera, viewport));
      device.queue.writeBuffer(spaces.screen.camera.buffer, 0, viewMatrix({ x: 0, y: 0, zoom: 1 }, viewport));
      setLights(spaces.world.lighting.buffer, lighting);
      setParams(shaderParams, input);
      const instanceBuffer = uploadInstances(instances);
      const cornerBuffer = uploadCorners(shapeCorners);

      const encoder = device.createCommandEncoder();
      const pass = encoder.beginRenderPass({
        colorAttachments: [{
          view: context.getCurrentTexture().createView({ format: viewFormat }),
          clearValue: { ...background, a: 1 }, loadOp: "clear", storeOp: "store",
        }],
      });
      for (const { space: { camera: view, lighting: light }, batches } of planned) {
        pass.setBindGroup(0, view.group);
        for (const batch of batches) {
          if (batch.kind === "shapes") {
            pass.setPipeline(shapePipeline);
            pass.setVertexBuffer(0, cornerBuffer);
            pass.draw(batch.count, 1, batch.first);
            continue;
          }
          const texture = textures.get(batch.texture);
          if (!texture || (batch.shader && !custom.has(batch.shader))) continue; // Not loaded yet
          pass.setPipeline(spritePipeline(batch));
          pass.setBindGroup(1, batch.repeat ? texture.repeated : texture.clamped);
          pass.setBindGroup(2, light.group);
          if (batch.shader) pass.setBindGroup(3, custom.get(batch.shader)!.uniform.group);
          pass.setVertexBuffer(0, quad);
          pass.setVertexBuffer(1, instanceBuffer);
          pass.draw(6, batch.count, 0, batch.first);
        }
      }
      pass.end();
      device.queue.submit([encoder.finish()]);
    },
  };
}
