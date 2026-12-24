/** Global illumination with radiance cascades, as in radiance.rs, with its shaders. */
import type { FrameInput, FrameOutput, Lighting } from "../host/types.ts";
import { COMPUTE, COPY_DST, FRAGMENT, STORAGE_BINDING, TEXTURE_BINDING, TEXTURE_COPY_DST, UNIFORM } from "./gpu.ts";
import type { Gpu, Tools } from "./gpu.ts";
import { shaders } from "./native.ts";

/** Rays of a probe in the first cascade. Each further one has four times as many, and probes twice as far apart. */
const BASE_RAYS = 4;
const RAYS_PER_SIDE = 2;
const MAX_CASCADES = 5;
/** Bytes between the parameters of two cascades. The least that every device can address. */
const PARAMS_STRIDE = 256;
const PARAMS_SIZE = 64;

type Camera = FrameOutput["camera"];

/**
 * What light meets: for each pixel of the view its emission and, as the fourth number, whether it stops light. `scene`
 * has four numbers for each pixel and is filled here.
 */
export function fillScene(scene: Float32Array, width: number, height: number, lighting: Lighting, camera: Camera): void {
  const { x: left, y: top, zoom } = camera;
  scene.fill(0);

  /** Visit the pixels whose middle lies in a rectangle of the world, as the GPU does for a sprite. */
  const fill = (x: number, y: number, w: number, h: number, paint: (x: number, y: number, at: number) => void) => {
    const pixel = (world: number, from: number, max: number) => Math.min(Math.max(Math.ceil(Math.fround((world - from) * zoom - 0.5)), 0), max);
    const [startX, endX] = [pixel(x, left, width), pixel(x + w, left, width)];
    for (let py = pixel(y, top, height), endY = pixel(y + h, top, height); py < endY; py++) {
      for (let px = startX; px < endX; px++) paint(left + (px + 0.5) / zoom, top + (py + 0.5) / zoom, (py * width + px) * 4);
    }
  };
  // Rays add up light once for each pixel, and a pixel covers 1 / zoom units
  const add = (at: number, { r, g, b, intensity }: { r: number; g: number; b: number; intensity: number }) => {
    scene[at] += r * intensity / zoom;
    scene[at + 1] += g * intensity / zoom;
    scene[at + 2] += b * intensity / zoom;
  };

  for (const light of lighting.emissives) fill(light.x, light.y, light.width, light.height, (_x, _y, at) => add(at, light));
  // Point lights and spot lights are small discs, at least one pixel in radius
  const discs = [
    ...lighting.pointLights.map((light) => ({ light, size: Math.max(light.radius * 0.1, 2) })),
    ...lighting.spotLights.map((light) => ({ light, size: 3 })),
  ];
  for (const { light, size } of discs) {
    const radius = Math.max(size, 1 / zoom);
    fill(light.x - radius, light.y - radius, radius * 2, radius * 2, (x, y, at) => {
      if ((x - light.x) ** 2 + (y - light.y) ** 2 <= radius * radius) add(at, light);
    });
  }
  for (const { x, y, width: w, height: h } of lighting.occluders) fill(x, y, w, h, (_x, _y, at) => { scene[at + 3] = 1; });
}

/** Size of a texture with one square block of rays for each probe of a cascade. */
export function cascadeSize(width: number, height: number, probeSpacing: number, cascades: number): [number, number] {
  const extent = (size: number) => Math.max(...Array.from({ length: cascades }, (_, c) =>
    Math.ceil(size / (probeSpacing * 2 ** c)) * RAYS_PER_SIDE * 2 ** c));
  return [extent(width), extent(height)];
}

export function createRadiance({ device, bind, bindLayout, pipelineLayout, compile }: Tools, format: string) {
  const texture = { sampleType: "unfilterable-float" };
  const computeLayout = device.createBindGroupLayout({
    entries: [{ buffer: {} }, { texture }, { texture }, { storageTexture: { format: "rgba16float" } }, { texture }]
      .map((entry, binding) => ({ binding, visibility: COMPUTE, ...entry })),
  });
  const module = compile("radiance", shaders.radiance);
  const [rayMarch, merge, finalize] = ["ray_march", "merge_cascades", "finalize"].map((entryPoint) =>
    device.createComputePipeline({ layout: pipelineLayout(computeLayout), compute: { module, entryPoint } }));
  const params = device.createBuffer({ size: PARAMS_STRIDE * MAX_CASCADES, usage: UNIFORM | COPY_DST });

  const composeLayout = bindLayout(FRAGMENT, "texture", "sampler");
  const composeModule = compile("radiance compose", shaders.compose);
  const composePipeline = device.createRenderPipeline({
    layout: pipelineLayout(composeLayout),
    vertex: { module: composeModule, entryPoint: "vs_main" },
    fragment: {
      module: composeModule, entryPoint: "fs_main",
      // The picture times (1 + light)
      targets: [{ format, blend: { color: { srcFactor: "dst", dstFactor: "one" }, alpha: { srcFactor: "one", dstFactor: "one-minus-src-alpha" } } }],
    },
  });
  const sampler = device.createSampler({ magFilter: "linear", minFilter: "linear" });

  const makePass = (width: number, height: number) => {
    const made = device.createTexture({ size: [width, height], format: "rgba16float", usage: TEXTURE_BINDING | STORAGE_BINDING });
    return { texture: made, view: made.createView() };
  };
  type Pass = ReturnType<typeof makePass>;
  const makeTextures = (width: number, height: number, [w, h]: [number, number]) => {
    const scene = device.createTexture({ size: [width, height], format: "rgba32float", usage: TEXTURE_BINDING | TEXTURE_COPY_DST });
    const light = makePass(width, height);
    return {
      width, height, scene, sceneView: scene.createView(), numbers: new Float32Array(width * height * 4),
      rays: makePass(w, h), merged: [makePass(w, h), makePass(w, h)], light, group: bind(composeLayout, light.view, sampler),
    };
  };
  let textures: ReturnType<typeof makeTextures> | null = null;

  return {
    /** Work out the light of a frame, one value for each pixel of the view. Returns the texture that has it. */
    compute(encoder: Gpu, lighting: Lighting, camera: Camera, viewport: FrameInput["viewport"]): Gpu {
      const { intensity, probeSpacing, interval, cascadeCount } = lighting.gi;
      const cascades = Math.min(Math.max(cascadeCount, 1), MAX_CASCADES);
      const [width, height] = [Math.ceil(viewport.width), Math.ceil(viewport.height)];
      const size = cascadeSize(width, height, probeSpacing, cascades);
      const old = textures;
      if (old?.width !== width || old.height !== height || old.rays.texture.width !== size[0] || old.rays.texture.height !== size[1]) {
        if (old) for (const used of [old.scene, ...[old.rays, ...old.merged, old.light].map((pass) => pass.texture)]) used.destroy();
        textures = makeTextures(width, height, size);
      }
      const { scene, sceneView, numbers, rays, merged, light } = textures!;
      fillScene(numbers, width, height, lighting, camera);
      device.queue.writeTexture({ texture: scene }, numbers, { bytesPerRow: width * 16 }, [width, height]);
      const { ambient } = lighting;
      for (let c = 0; c < cascades; c++) {
        device.queue.writeBuffer(params, c * PARAMS_STRIDE, new Float32Array([
          width, height, c, cascades, probeSpacing, BASE_RAYS, interval, intensity,
          camera.x, camera.y, viewport.width, viewport.height, ambient.r, ambient.g, ambient.b, 0,
        ]));
      }

      /** What a pass does not read still needs some texture there, and it cannot be the output. */
      const run = (pipeline: Gpu, cascade: number, lower: Pass, upper: Pass, output: Pass) => {
        const pass = encoder.beginComputePass();
        pass.setPipeline(pipeline);
        const slot = { buffer: params, offset: cascade * PARAMS_STRIDE, size: PARAMS_SIZE };
        pass.setBindGroup(0, bind(computeLayout, slot, sceneView, lower.view, output.view, upper.view));
        pass.dispatchWorkgroups(Math.ceil(output.texture.width / 8), Math.ceil(output.texture.height / 8));
        pass.end();
      };
      // The highest cascade first. Each lower one adds what arrives from the one above
      let [upper, spare] = merged;
      run(rayMarch, cascades - 1, rays, rays, upper);
      for (let c = cascades - 2; c >= 0; c--) {
        run(rayMarch, c, upper, upper, rays);
        run(merge, c, rays, upper, spare);
        [upper, spare] = [spare, upper];
      }
      run(finalize, 0, upper, rays, light);
      return light.view;
    },
    /** Light what was drawn with the result of {@link compute}. */
    compose(encoder: Gpu, view: Gpu): void {
      const pass = encoder.beginRenderPass({ colorAttachments: [{ view, loadOp: "load", storeOp: "store" }] });
      pass.setPipeline(composePipeline);
      pass.setBindGroup(0, textures!.group);
      pass.draw(3);
      pass.end();
    },
  };
}
