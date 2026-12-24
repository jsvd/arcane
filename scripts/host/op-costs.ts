// The price of one crossing, by argument and result type. Each function makes 10,000 calls.
import { onFrame } from "../../runtime/rendering/index.ts";

const { ops } = (globalThis as any).Deno.core;
const CALLS = 10_000;
const sprite = new Uint8Array(21 * 4);
const none = new Uint8Array();
const plain = (x: number, y: number, zoom: number) => x + y + zoom;
let sink: unknown;

Object.assign(globalThis, {
  jsCall() { for (let i = 0; i < CALLS; i++) sink = plain(i, 2, 1); },
  setCamera() { for (let i = 0; i < CALLS; i++) ops.op_set_camera(i, 2, 1); },
  submitSprite() { ops.op_begin_pass(0, false); for (let i = 0; i < CALLS; i++) ops.op_submit_sprite_batch(sprite, none); },
  shaderParam() { for (let i = 0; i < CALLS; i++) ops.op_set_shader_param(1, 0, 1, 1, 1, 1); },
  readFrame() { for (let i = 0; i < CALLS; i++) sink = ops.op_read_frame(); },
});
onFrame(() => sink);
