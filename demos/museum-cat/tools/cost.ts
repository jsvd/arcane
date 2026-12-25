/**
 * What a frame of each room costs: how much is drawn, and how long the game thinks about it. Numbers for a phone are not here,
 * but what is twice as much here is twice as much there.
 *
 *   node demos/museum-cat/tools/cost.ts
 *
 * `masks` are the costly ones for a graphics card: each is a pass of its own.
 */
import { recordFrame } from "../../../runtime/testing/index.ts";
import { roomBounds, drawMuseum } from "../src/render.ts";
import { createEffects } from "../src/effects.ts";
import { playRun } from "../src/evidence.ts";
import { LEVEL_IDS, levelOf } from "../src/level.ts";
import { WAYS } from "../src/pilot.ts";
type World = ReturnType<typeof playRun>["world"];

console.log("room           sprites  shapes  masks   milliseconds: usual, slow (99 of 100 are quicker)");
for (const level of LEVEL_IDS) {
  const states: World["state"][] = [];
  const { world } = playRun(WAYS[level][0], level, (state) => { states.push(state); });
  const stage = { effects: createEffects(), walked: new Map(), bright: new Map(), faded: new Map(), rooms: new Map(), time: 0 };
  const view = roomBounds(levelOf(world.state)), most = { sprites: 0, shapes: 0, masks: 0 }, times: number[] = [];
  for (let i = 1; i < states.length; i++) {
    const before = { ...world, state: states[i - 1] }, now = { ...world, state: states[i] };
    const start = performance.now();
    const draw = (): void => drawMuseum(stage, before, now, 1, 1 / 60, view);
    if (i % 8 !== 0) { recordFrame(draw); times.push(performance.now() - start); continue; }
    const { sprites, shapes } = recordFrame(draw);
    most.sprites = Math.max(most.sprites, sprites.length);
    most.shapes = Math.max(most.shapes, shapes.length);
    most.masks = Math.max(most.masks, new Set([...sprites, ...shapes].map(({ mask }) => mask).filter((mask) => mask)).size);
  }
  times.sort((a, b) => a - b);
  console.log(`${level.padEnd(14)}${String(most.sprites).padStart(8)}${String(most.shapes).padStart(8)}${String(most.masks).padStart(7)}${times[times.length >> 1].toFixed(2).padStart(17)}${times[Math.floor(times.length * 0.99)].toFixed(2).padStart(9)}`);
}
