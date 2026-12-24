// Records a digest of every frame that the game submits, so that two hosts can be compared.
// Load it before the game. scripts/compare-hosts.mjs reads __report.
import { headless, host } from "../../runtime/host/index.ts";
import { IDLE_INPUT } from "../../runtime/host/headless.ts";
import type { FrameOutput } from "../../runtime/host/types.ts";

/**
 * FNV-1a over the packed draws, then over the JSON of the rest. Numbers count as the 32-bit ones that
 * Rust receives. Math.sin differs between V8 versions, but far below that.
 */
function digest({ passes, ...frame }: FrameOutput): string {
  let hash = 0x811c9dc5;
  const mix = (byte: number) => { hash = Math.imul(hash ^ byte, 0x01000193); };
  const draws = passes.map(({ sprites, shapes, ...pass }) => {
    for (const { buffer, byteOffset, byteLength } of [sprites, shapes]) {
      new Uint8Array(buffer, byteOffset, byteLength).forEach(mix);
    }
    return { ...pass, sprites: sprites.length, shapes: shapes.length };
  });
  const rest = JSON.stringify([draws, frame], (_, value) => typeof value === "number" ? Math.fround(value) : value);
  for (let i = 0; i < rest.length; i++) mix(rest.charCodeAt(i));
  return `${draws.map((pass) => `${pass.space[0]}${pass.sprites}+${pass.shapes}+${pass.sdf.length}`).join()}:${(hash >>> 0).toString(16)}`;
}

const digests: string[] = [];
const { submitFrame } = host;
host.submitFrame = (frame) => {
  digests.push(digest(frame));
  submitFrame.call(host, frame);
};
Object.assign(globalThis, {
  __report: () => digests,
  /** For a run without a window: what the next frame reads. In a window host_bench fills this in. */
  __input: (keys: string[]) => {
    if (headless) headless.input = { ...IDLE_INPUT, dt: 1 / 60, keysDown: keys, keysPressed: keys };
  },
});
