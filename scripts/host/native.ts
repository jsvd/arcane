// The host interface over the Rust ops. Importing this module installs it.
import { installHost } from "./host.ts";
import { traced } from "./trace.ts";
import type { Font, FrameInput, Host } from "./host.ts";

/** Copied, because `installHost` replaces the originals. */
const ops = { ...(globalThis as any).Deno.core.ops };

const block = new ArrayBuffer(4096);
const numbers = new Float64Array(block, 0, 12);
const bytes = new Uint8Array(block);

/** Keys arrive as `down\0down\x01pressed\0pressed`. Key names are ASCII in this prototype. */
function keys(start: number, length: number): [Set<string>, Set<string>] {
  if (length === 1) return [NONE, NONE];
  const text = String.fromCharCode(...bytes.subarray(start, start + length));
  const [down, pressed] = text.split("\x01").map((list) => new Set(list ? list.split("\0") : []));
  return [down, pressed];
}
const NONE = new Set<string>();

export const nativeHost: Host = {
  readFrame(): FrameInput {
    if (!ops.op_proto_read_frame(bytes)) throw new Error("Input block too small");
    const [dt, width, height, scale, x, y, zoom, mouseX, mouseY, down, pressed, length] = numbers;
    const [keysDown, keysPressed] = keys(numbers.byteLength, length);
    return {
      dt, viewport: { width, height, scale }, camera: { x, y, zoom },
      mouse: { x: mouseX, y: mouseY, down, pressed }, keysDown, keysPressed,
    };
  },
  submitFrame(output) {
    const { camera, ambient, background } = output;
    if (camera) ops.op_set_camera(camera.x, camera.y, camera.zoom);
    if (ambient) ops.op_set_ambient_light(ambient.r, ambient.g, ambient.b);
    if (background) ops.op_set_background_color(background.r, background.g, background.b);
    for (const l of output.lights) ops.op_add_point_light(l.x, l.y, l.radius, l.r, l.g, l.b, l.intensity);
    for (const [target, [x, y, z, w]] of output.shaderParams) {
      const [shader, slot] = target.split(":").map(Number);
      ops.op_set_shader_param(shader, slot, x, y, z, w);
    }
    if (output.sprites.length) ops.op_submit_sprite_batch(output.sprites);
    if (output.geometry.length) ops.op_proto_submit_geometry(output.geometry);
  },
  loadTexture: (path, filtering) =>
    filtering === "linear" ? ops.op_load_texture_linear(path) : ops.op_load_texture(path),
  solidTexture: (name, r, g, b, a) => ops.op_create_solid_texture(name, r, g, b, a),
  builtinFont(): Font {
    const font = JSON.parse(ops.op_create_msdf_builtin_font());
    return {
      ...font, ...JSON.parse(ops.op_get_msdf_font_info(font.fontId)),
      glyphs: (text: string) => JSON.parse(ops.op_get_msdf_glyphs(font.fontId, text)),
    };
  },
};

installHost((globalThis as any).__traceHost ? traced(nativeHost) : nativeHost);
