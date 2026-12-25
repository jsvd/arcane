/**
 * The hunt in a window. Rules, picture, mouse and agent use one compiled level.
 * The arrow keys follow the edges of the tiles. A click walks one step towards the spot under the mouse.
 */
import { registerAgent } from "../../runtime/agent/index.ts";
import { createGame, hud } from "../../runtime/game/index.ts";
import { createFileStorage, createSaveStore } from "../../runtime/persistence/index.ts";
import { followTarget, getCamera, getMouseWorldPosition, isKeyPressed, isMouseButtonPressed } from "../../runtime/rendering/index.ts";
import { createWorld, step } from "../../runtime/sim/index.ts";
import type { ActionOf, StepResult, World } from "../../runtime/sim/index.ts";
import { compileLevel, findSpacePath, legalSteps, spaceToPixels, TILE_UNITS as T } from "../../runtime/spatial/index.ts";
import { rgb } from "../../runtime/ui/index.ts";
import { hunt, MOVERS, others } from "./hunt.ts";
import type { Hunt } from "./hunt.ts";
import { drawHunt, openRuin, spotAt } from "./ruin-view.ts";
import { RUIN_VIEW, ruinSource } from "./ruin.ts";

const KEYS = [["ArrowRight", 1, 0], ["ArrowDown", 0, 1], ["ArrowLeft", -1, 0], ["ArrowUp", 0, -1]] as const;
const DENSITIES = [0.4, 1, 0];
const FLOORS = ["auto", "ground", "upper"] as const;

let world = createWorld(hunt, { seed: 1 });
let density = 0;
let floor = 0;
let fade = 0.2;
/** The last answer to the player, such as why a step was answer. */
let answer = "";
const saves = createSaveStore<World<Hunt>>({ storage: createFileStorage(), version: 1, prefix: "ruin_hunt_" });
const commit = (result: StepResult<typeof hunt>) => {
  world = result.world;
  answer = result.rejected[0]?.reason ?? "";
};
registerAgent({ game: hunt, world: () => world, commit, probes: { pointed: () => pointed().spot, camera: getCamera } });

/** The level with other foliage. The hunt goes on, because only the decoration is used. */
const foliage = () => compileLevel({
  ...ruinSource,
  decoration: ruinSource.decoration.map((layer) => ({ ...layer, density: DENSITIES[density] })),
}).decoration;
let decoration = foliage();

/** What the mouse is over: the spot that is drawn there, and the hero's way to it. */
function pointed() {
  const { space, hero } = world.state;
  const mouse = getMouseWorldPosition();
  const spot = spotAt(openRuin(world.state, FLOORS[floor]), mouse.x, mouse.y);
  const obstacles = others(world.state, "hero");
  return { spot, path: spot ? findSpacePath(space, MOVERS.hero, hero, spot, { obstacles }).path : [] };
}

const game = createGame({ background: rgb(69, 85, 101) });
game.onFrame(({ vpH }) => {
  const middle = spaceToPixels(2.5 * T, 2.5 * T, 1.75 * T, RUIN_VIEW);
  followTarget(middle.x, middle.y, 1.8);

  const { space, hero } = world.state;
  const act = (action: ActionOf<typeof hunt>) => commit(step(hunt, world, [action]));
  const over = world.state.phase !== "playing";
  if (isKeyPressed("r") || (over && isMouseButtonPressed(0))) world = createWorld(hunt, { seed: 1 });
  else if (isKeyPressed("Space")) act({ type: "wait" });
  else if (isKeyPressed("s")) {
    const saved = saves.save(world);
    answer = saved.ok ? "Saved" : saved.message;
  } else if (isKeyPressed("l")) {
    const loaded = saves.load();
    if (loaded.ok) world = loaded.state;
    answer = loaded.ok ? "Loaded" : loaded.message;
  } else if (isKeyPressed("Tab")) floor = (floor + 1) % FLOORS.length;
  else if (isKeyPressed("c")) fade = fade ? 0 : 0.2;
  else if (isKeyPressed("f")) {
    density = (density + 1) % DENSITIES.length;
    decoration = foliage();
  } else if (isMouseButtonPressed(0)) {
    const { spot, path } = pointed();
    if (path.length > 1) act({ type: "walk", ...path[1] });
    else if (spot) answer = `No way to "${spot.surface}" at (${spot.gx}, ${spot.gy})`;
  } else if (isMouseButtonPressed(1)) {
    const { spot } = pointed();
    if (spot) act({ type: "smash", gx: spot.gx, gy: spot.gy });
  }
  for (const [key, dx, dy] of KEYS) {
    const to = legalSteps(space, MOVERS.hero, hero).find(({ gx, gy }) => gx === hero.gx + dx && gy === hero.gy + dy);
    if (isKeyPressed(key) && to) act({ type: "walk", ...to });
  }

  const { phase } = world.state;
  const path = phase === "playing" ? pointed().path.slice(1) : [];
  drawHunt(world.state, decoration, { open: openRuin(world.state, FLOORS[floor]), fade, path });
  hud.text(phase === "playing" ? "Get the relic upstairs" : phase === "escaped" ? "You have the relic. Click to play again" : "The ghoul has you. Click to play again", 16, 16);
  hud.text(answer, 16, 40);
  hud.text("Click or arrows Walk   Right click Smash   Space Wait   R Restart", 16, vpH - 38, { scale: 1.5 });
  hud.text(`Tab Floor: ${FLOORS[floor]}   C ${fade ? "Fade" : "Cut away"}   F Foliage ${DENSITIES[density]}   S Save   L Load`, 16, vpH - 20, { scale: 1.5 });
});
