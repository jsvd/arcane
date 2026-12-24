/** Post-processing effects, as postprocess.rs applies them: each reads the picture of the one before. */
import { FRAGMENT, RENDER_ATTACHMENT, TEXTURE_BINDING } from "./gpu.ts";
import type { Gpu, Tools, Uniform } from "./gpu.ts";
import { effects as shaders } from "./native.ts";

/** Sets of four numbers that a game can change. The resolution comes before them. */
const SLOTS = 4;

type Effect = { pipeline: Gpu; params: Float32Array; uniform: Uniform };
type Picture = { texture: Gpu; view: Gpu; group: Gpu };

export type EffectName = keyof typeof shaders;
export const isEffect = (name: string): name is EffectName => Object.hasOwn(shaders, name);

export function createEffects({ device, bind, bindLayout, pipelineLayout, uniform, compile }: Tools, format: string) {
  const pictureLayout = bindLayout(FRAGMENT, "texture", "sampler");
  const paramsLayout = bindLayout(FRAGMENT, "buffer");
  const layout = pipelineLayout(pictureLayout, paramsLayout);
  const sampler = device.createSampler({ magFilter: "linear", minFilter: "linear" });
  /** In the order that they were added. */
  const active = new Map<number, Effect>();

  /** The effects take turns: one reads the first and writes the second, the next the other way. */
  let pictures: Picture[] = [];
  const makePicture = (width: number, height: number): Picture => {
    const texture = device.createTexture({ size: [width, height], format, usage: TEXTURE_BINDING | RENDER_ATTACHMENT });
    const view = texture.createView();
    return { texture, view, group: bind(pictureLayout, view, sampler) };
  };

  return {
    get any() { return active.size > 0; },
    add(id: number, name: EffectName): void {
      const { wgsl, params } = shaders[name];
      const module = compile(name, wgsl);
      const pipeline = device.createRenderPipeline({
        layout, vertex: { module, entryPoint: "vs_main" }, fragment: { module, entryPoint: "fs_main", targets: [{ format }] },
      });
      active.set(id, { pipeline, params: new Float32Array([0, 0, 0, 0, ...params]), uniform: uniform(4 + SLOTS * 4, paramsLayout) });
    },
    remove(id: number): void {
      active.delete(id);
    },
    setParams(list: readonly number[]): void {
      for (let i = 0; i < list.length; i += 6) {
        active.get(list[i])?.params.set(list.slice(i + 2, i + 6), 4 + Math.min(list[i + 1], SLOTS - 1) * 4);
      }
    },
    /** Where the frame is drawn, for the first effect to read. */
    input(width: number, height: number): Gpu {
      if (pictures[0]?.texture.width !== width || pictures[0].texture.height !== height) {
        for (const { texture } of pictures) texture.destroy();
        pictures = [makePicture(width, height), makePicture(width, height)];
      }
      return pictures[0].view;
    },
    /** Send what is in {@link input} through all effects. The last one draws into `output`. */
    apply(encoder: Gpu, output: Gpu): void {
      const { width, height } = pictures[0].texture;
      [...active.values()].forEach(({ pipeline, params, uniform: { buffer, group } }, i) => {
        params.set([width, height]);
        device.queue.writeBuffer(buffer, 0, params);
        const view = i === active.size - 1 ? output : pictures[(i + 1) % 2].view;
        const pass = encoder.beginRenderPass({ colorAttachments: [{ view, loadOp: "clear", storeOp: "store" }] });
        pass.setPipeline(pipeline);
        pass.setBindGroup(0, pictures[i % 2].group);
        pass.setBindGroup(1, group);
        pass.draw(3);
        pass.end();
      });
    },
  };
}
