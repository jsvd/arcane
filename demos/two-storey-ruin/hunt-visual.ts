/** The hunt in a window. Rules, picture and agent use one compiled level. The arrow keys follow the edges of the tiles. */
import { registerAgent } from "../../runtime/agent/index.ts";
import { createGame, hud } from "../../runtime/game/index.ts";
import { followTarget, isKeyPressed } from "../../runtime/rendering/index.ts";
import { createWorld, step } from "../../runtime/sim/index.ts";
import type { ActionOf, StepResult } from "../../runtime/sim/index.ts";
import { compileLevel, legalSteps, spaceToPixels, TILE_UNITS as T } from "../../runtime/spatial/index.ts";
import { rgb } from "../../runtime/ui/index.ts";
import { hunt, MOVERS } from "./hunt.ts";
import { drawHunt } from "./ruin-view.ts";
import { RUIN_VIEW, ruinSource } from "./ruin.ts";

const KEYS = [["ArrowRight", 1, 0], ["ArrowDown", 0, 1], ["ArrowLeft", -1, 0], ["ArrowUp", 0, -1]] as const;
const DENSITIES = [0.4, 1, 0];

let world = createWorld(hunt, { seed: 1 });
let density = 0;
let refused = "";
const commit = (result: StepResult<typeof hunt>) => {
  world = result.world;
  refused = result.rejected[0]?.reason ?? "";
};
registerAgent({ game: hunt, world: () => world, commit });

/** The level with other foliage. The hunt goes on, because only the decoration is used. */
const foliage = () => compileLevel({
  ...ruinSource,
  decoration: ruinSource.decoration.map((layer) => ({ ...layer, density: DENSITIES[density] })),
}).decoration;
let decoration = foliage();

const game = createGame({ background: rgb(15, 23, 33) });
game.onFrame(() => {
  const { space, hero, phase } = world.state;
  const act = (action: ActionOf<typeof hunt>) => commit(step(hunt, world, [action]));
  if (isKeyPressed("r")) world = createWorld(hunt, { seed: 1 });
  else if (isKeyPressed("Space")) act({ type: "wait" });
  else if (isKeyPressed("f")) {
    density = (density + 1) % DENSITIES.length;
    decoration = foliage();
  }
  for (const [key, dx, dy] of KEYS) {
    const to = legalSteps(space, MOVERS.hero, hero).find(({ gx, gy }) => gx === hero.gx + dx && gy === hero.gy + dy);
    if (isKeyPressed(key) && to) act({ type: "walk", ...to });
  }

  const middle = spaceToPixels(2.5 * T, 2.5 * T, 1.5 * T, RUIN_VIEW);
  followTarget(middle.x, middle.y, 1.8);
  drawHunt(world.state, decoration);
  hud.text(phase === "playing" ? "Reach the far corner upstairs" : phase === "escaped" ? "You have the relic" : "The ghoul has you", 16, 16);
  hud.text(refused, 16, 40);
  hud.text(`Arrows Walk   Space Wait   F Foliage ${DENSITIES[density]}   R Restart`, 16, 570, { scale: 1.5 });
});
