import { registerAgent } from "../../../runtime/agent/index.ts";
import { onFrame } from "../../../runtime/rendering/loop.ts";
import { isKeyDown } from "../../../runtime/rendering/input.ts";
import { createWorld, defineGame, step } from "../../../runtime/sim/index.ts";
import { MCP_TOOLS } from "../../../runtime/agent/mcp.ts";

/** A hero on a line. Holding D walks, one tile per frame. */
const line = defineGame({
  id: "line",
  revision: 1,
  setup: () => ({ hero: { x: 0 }, tools: MCP_TOOLS }),
  actions: {
    walk: {
      description: "Walk one tile",
      args: { direction: ["left", "right"] },
      available: (s, { direction }) => direction === "right" || s.hero.x > 0 || "There is a wall",
      run: (s, { direction }) => ({ ...s, hero: { x: s.hero.x + (direction === "right" ? 1 : -1) } }),
    },
  },
});

let world = createWorld(line, { seed: 1 });
onFrame(() => {
  if (isKeyDown("d")) world = step(line, world, [{ type: "walk", direction: "right" }]).world;
});
registerAgent({
  game: line, world: () => world, commit: (result) => { world = result.world; }, probes: { x: () => world.state.hero.x },
});
