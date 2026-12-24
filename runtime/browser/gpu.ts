/** What the parts of the renderer share. TypeScript 5.9 has no types for WebGPU, and the engine takes no dependencies. */
export type Gpu = any;

// Values of GPUBufferUsage, GPUShaderStage and GPUTextureUsage
export const COPY_DST = 8, INDEX_BUFFER = 16, VERTEX_BUFFER = 32, UNIFORM = 64;
export const VERTEX = 1, FRAGMENT = 2, COMPUTE = 4;
export const TEXTURE_COPY_DST = 2, TEXTURE_BINDING = 4, STORAGE_BINDING = 8, RENDER_ATTACHMENT = 16;

export type Uniform = { buffer: Gpu; group: Gpu };
export type Tools = ReturnType<typeof createTools>;

/** Short forms of what WebGPU asks for in long ones. */
export function createTools(device: Gpu, fail: (message: string) => void) {
  const bind = (layout: Gpu, ...resources: Gpu[]) =>
    device.createBindGroup({ layout, entries: resources.map((resource, binding) => ({ binding, resource })) });
  return {
    device, bind,
    bindLayout: (visibility: number, ...entries: ("buffer" | "texture" | "sampler")[]) =>
      device.createBindGroupLayout({ entries: entries.map((kind, binding) => ({ binding, visibility, [kind]: {} })) }),
    pipelineLayout: (...bindGroupLayouts: Gpu[]) => device.createPipelineLayout({ bindGroupLayouts }),
    /** A buffer that a shader reads as a whole. */
    uniform(floats: number, layout: Gpu): Uniform {
      const buffer = device.createBuffer({ size: floats * 4, usage: UNIFORM | COPY_DST });
      return { buffer, group: bind(layout, { buffer }) };
    },
    /** A buffer with these contents. Buffers have a multiple of four bytes. */
    filled(usage: number, contents: Float32Array | Uint16Array) {
      const buffer = device.createBuffer({ size: Math.ceil(contents.byteLength / 4) * 4, usage, mappedAtCreation: true });
      new Uint8Array(buffer.getMappedRange()).set(new Uint8Array(contents.buffer, contents.byteOffset, contents.byteLength));
      buffer.unmap();
      return buffer;
    },
    /**
     * Compile WGSL. The browser reports its errors later. It would refuse to read a texture after an `if`, which the
     * native window allows. That is about mipmaps, which no texture has here.
     */
    compile(name: string, code: string) {
      const module = device.createShaderModule({ code: `diagnostic(off, derivative_uniformity); ${code}` });
      module.getCompilationInfo().then(({ messages }: Gpu) => {
        for (const { type, message, lineNum } of messages) {
          if (type === "error") fail(`The shader "${name}" does not compile. Line ${lineNum}: ${message}`);
        }
      }, () => {}); // The device is gone, which the page reports
      return module;
    },
  };
}
