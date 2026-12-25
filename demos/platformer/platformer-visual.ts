import { platformer, PLAYER_W, PLAYER_H } from "./platformer.ts";
import { registerAgent } from "../../runtime/agent/index.ts";
import { createInputMap, setTouchControls } from "../../runtime/input/index.ts";
import { isKeyDown, isKeyPressed, drawSprite } from "../../runtime/rendering/index.ts";
import { createTicker, createWorld, step } from "../../runtime/sim/index.ts";
import type { StepResult } from "../../runtime/sim/index.ts";
import { Colors, HUDLayout, rgb } from "../../runtime/ui/index.ts";
import { createGame, hud } from "../../runtime/game/index.ts";

/** Text in the colors of the palette, but paler. */
const TEXT_LOSE = rgb(255, 124, 124);
const TEXT_WIN = rgb(124, 255, 170);

// --- Colors ---
const COL_PLAYER = rgb(100, 180, 255);
const COL_PLATFORM = rgb(80, 60, 40);
const COL_GROUND = rgb(60, 120, 40);
const COL_COIN = rgb(255, 220, 50);
const COL_BG = rgb(30, 30, 50);

// --- State ---
const ticker = createTicker(platformer);
let world = createWorld(platformer, { seed: 1 });
/** The world one tick earlier, for drawing between the two. */
let previous = world;

/** The only place where the live world changes, for keys and agents. */
function commit(result: StepResult<typeof platformer>): void {
  previous = world;
  world = result.world;
}

registerAgent({
  game: platformer, world: () => world, commit,
  restore: (kept) => { world = previous = kept; }, // Do not draw the way from a new game to this one
  describe: (s) => `Score: ${s.score} | Lives: ${s.lives} | Coins left: ${s.coins.filter((c) => !c.collected).length} | Phase: ${s.phase} | Pos: (${s.playerX.toFixed(0)},${s.playerY.toFixed(0)}) | OnGround: ${s.onGround}`,
});

// Buttons for phones. They press the keys that the loop below reads
setTouchControls(createInputMap({ left: ["ArrowLeft"], right: ["ArrowRight"], jump: ["Space"], restart: ["r"] }),
  { directions: { left: "left", right: "right" }, buttons: { jump: "Jump", restart: "Restart" } });

const game = createGame({ background: COL_BG });

// --- Game loop ---
game.onFrame(({ dt, vpW, vpH }) => {
  if (["Space", "ArrowUp", "w"].some(isKeyPressed)) ticker.queue({ type: "jump" });
  if (isKeyPressed("r")) ticker.queue({ type: "restart" });
  const direction = isKeyDown("ArrowRight") || isKeyDown("d") ? "right" : isKeyDown("ArrowLeft") || isKeyDown("a") ? "left" : null;
  ticker.advance(dt, (once) => commit(step(platformer, world, [...(direction ? [{ type: "move", direction } as const] : []), ...once])));

  const { state } = world;
  const between = (field: "playerX" | "playerY") =>
    previous.state[field] + (state[field] - previous.state[field]) * ticker.fraction;

  // --- Render ---

  // Platforms
  for (const plat of state.platforms) {
    const col = plat.h >= 40 ? COL_GROUND : COL_PLATFORM;
    drawSprite({
      color: col,
      x: plat.x, y: plat.y, w: plat.w, h: plat.h,
      layer: 1,
    });
  }

  // Coins
  for (const coin of state.coins) {
    if (coin.collected) continue;
    drawSprite({
      color: COL_COIN,
      x: coin.x, y: coin.y, w: 16, h: 16,
      layer: 2,
    });
  }

  // Player
  const playerTint = state.facing === "left"
    ? { r: 0.91, g: 0.95, b: 1, a: 1 }
    : { r: 1, g: 1, b: 1, a: 1 };
  drawSprite({
    color: COL_PLAYER,
    x: between("playerX"), y: between("playerY"), w: PLAYER_W, h: PLAYER_H,
    layer: 3,
    tint: playerTint,
  });

  // --- HUD (screen space) ---

  // Score text
  hud.text(`Score: ${state.score}`, HUDLayout.TOP_LEFT.x, HUDLayout.TOP_LEFT.y);

  // Lives bar
  hud.bar(
    HUDLayout.TOP_LEFT.x,
    HUDLayout.TOP_LEFT.y + HUDLayout.LINE_HEIGHT,
    state.lives / 3,
  );

  // Phase indicator
  if (state.phase === "won") {
    hud.label("YOU WIN! Press R to restart", vpW / 2, vpH / 2 - 20, {
      textColor: TEXT_WIN,
      padding: 12,
      align: "center",
    });
  } else if (state.phase === "dead") {
    hud.label("GAME OVER! Press R to restart", vpW / 2, vpH / 2 - 20, {
      textColor: TEXT_LOSE,
      scale: 2,
      align: "center",
    });
  }
});
