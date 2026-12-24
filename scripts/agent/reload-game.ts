/**
 * A game for scripts/check-reload.mjs, which edits a copy of it while it runs. It draws its tick like clock.ts,
 * and loads one of each thing that a reload has to bind again: an image, a material, a color, a sound, a
 * shader, an effect and a render target. The script replaces some of its text, and fails if that is gone.
 */
import { registerAgent } from "../../runtime/agent/index.ts";
import { createGame } from "../../runtime/game/index.ts";
import {
  addPostProcessEffect, createMaterial, createRenderTarget, createShaderFromSource, createSolidTexture, drawSprite, isKeyDown,
  isKeyPressed, loadSound, loadTexture, playSound, setEffectParam,
} from "../../runtime/rendering/index.ts";
import { createTicker, createWorld, defineGame, step } from "../../runtime/sim/index.ts";
import type { StepResult } from "../../runtime/sim/index.ts";

const STEP = 1;
const clock = defineGame({
  id: "clock",
  revision: 1,
  tickRate: 60,
  setup: () => ({ walked: 0, jumps: 0, hang: false }), // SETUP
  actions: {
    walk: { description: "Walk", run: (s) => ({ ...s, walked: s.walked + STEP }) },
    jump: { description: "Jump once per key press", run: (s) => ({ ...s, jumps: s.jumps + 1 }) },
    hang: { description: "Make every frame hang", run: (s) => ({ ...s, hang: true }) },
  },
});

let world = createWorld(clock, { seed: 1 });
let frames = 0;
const commit = (result: StepResult<typeof clock>): void => { world = result.world; };
const ticker = createTicker(clock);
const image = loadTexture("hero.png");
const material = createMaterial({ emissive: "hero.png" });
const color = createSolidTexture("mark", { r: 0, g: 0, b: 1, a: 1 });
const sound = loadSound("step.wav");
createShaderFromSource("plain", "@fragment fn fs_main(in: VertexOutput) -> @location(0) vec4<f32> { return in.tint; }");
createRenderTarget(64, 64);
setEffectParam(addPostProcessEffect("vignette"), 0, 0); // Takes part, but darkens nothing
playSound(sound, { loop: true });

const BLOCK = 20;
createGame({ background: { r: 0, g: 0, b: 0 } }).onFrame(({ dt }) => {
  frames++;
  if (isKeyPressed("Space")) ticker.queue({ type: "jump" });
  ticker.advance(dt, (once) => commit(step(clock, world, [...(isKeyDown("d") ? [{ type: "walk" } as const] : []), ...once])));
  while (world.state.hang) { /* An endless loop */ }
  for (let bit = 0; bit < 16; bit++) {
    if ((world.tick >> bit) & 1) drawSprite({ color: { r: 1, g: 1, b: 1, a: 1 }, x: bit * BLOCK, y: 0, w: BLOCK, h: BLOCK });
  }
  drawSprite({ textureId: image, materialId: material, x: 0, y: 100, w: 32, h: 32 });
  drawSprite({ textureId: color, x: 100, y: 100, w: 32, h: 32 });
});

registerAgent({ game: clock, world: () => world, commit, probes: { frames: () => frames } });
