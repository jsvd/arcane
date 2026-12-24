/**
 * A game for scripts/check-agent-window.mjs. It shows its own tick as 16 black or white blocks, so that a
 * picture proves which tick it is from. It runs in real time, faster than requests can follow.
 */
import { registerAgent } from "../../runtime/agent/index.ts";
import { createGame } from "../../runtime/game/index.ts";
import { drawSprite, isKeyDown } from "../../runtime/rendering/index.ts";
import { createTicker, createWorld, defineGame, step } from "../../runtime/sim/index.ts";
import type { StepResult } from "../../runtime/sim/index.ts";

const clock = defineGame({
  id: "clock",
  revision: 1,
  tickRate: 60,
  setup: () => ({ walked: 0 }),
  actions: {
    walk: { description: "Walk one step", run: (s) => ({ walked: s.walked + 1 }) },
    fly: { description: "Never works", available: () => "You have no wings", run: (s) => s },
  },
});

let world = createWorld(clock, { seed: 1 });
let drawn = 0;
const commit = (result: StepResult<typeof clock>): void => { world = result.world; };
const ticker = createTicker(clock);

const BLOCK = 20;
createGame({ background: { r: 0, g: 0, b: 0 } }).onFrame(({ dt }) => {
  ticker.advance(dt, () => commit(step(clock, world, isKeyDown("d") ? [{ type: "walk" }] : [])));
  drawn = world.tick;
  for (let bit = 0; bit < 16; bit++) {
    if ((drawn >> bit) & 1) drawSprite({ color: { r: 1, g: 1, b: 1, a: 1 }, x: bit * BLOCK, y: 0, w: BLOCK, h: BLOCK });
  }
});

registerAgent({ game: clock, world: () => world, commit, probes: { drawn: () => drawn } });
