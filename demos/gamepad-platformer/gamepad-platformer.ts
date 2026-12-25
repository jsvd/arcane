/**
 * Gamepad Platformer Demo — Phase 25: Input Systems
 *
 * A simple platformer that responds to keyboard, gamepad, and touch input
 * via the action mapping system. Demonstrates:
 * - Input action mapping (keyboard + gamepad bindings)
 * - Gamepad analog stick movement
 * - Rebindable controls
 * - Touch input queries
 */

import {
  drawSprite,
  createSolidTexture,
  drawText,
  isKeyPressed,
  isGamepadConnected,
  getGamepadName,
  getGamepadAxis,
  isTouchActive,
  getTouches,
  setMinViewport,
} from "../../runtime/rendering/index.ts";

import {
  createInputMap,
  setTouchControls,
  isActionDown,
  isActionPressed,
  createInputBuffer,
  updateInputBuffer,
  checkCombo,
  consumeCombo,
} from "../../runtime/input/index.ts";

import { registerAgent } from "../../runtime/agent/index.ts";
import { createGame, hud } from "../../runtime/game/index.ts";
import { createTicker, createWorld, step } from "../../runtime/sim/index.ts";
import type { StepResult } from "../../runtime/sim/index.ts";
import { rgb } from "../../runtime/ui/index.ts";
import { gamepadPlatformer, PLATFORM_H, platforms, PLAYER_SIZE } from "./rules.ts";

// --- State ---
const ticker = createTicker(gamepadPlatformer);
let world = createWorld(gamepadPlatformer, { seed: 1 });
/** The world one tick earlier, for drawing between the two. */
let previous = world;
/** Seconds that the player still flashes after a dash. */
let flash = 0;
let showRebind = false;

/** The only place where the live world changes, for keys and agents. */
function commit(result: StepResult<typeof gamepadPlatformer>): void {
  previous = world;
  world = result.world;
  if (result.events.length > 0) flash = 1;
}

registerAgent({
  game: gamepadPlatformer, world: () => world, commit,
  restore: (kept) => { world = previous = kept; }, // Do not draw the way from a new game to this one
});

// --- Input setup ---
const inputMap = createInputMap({
  moveLeft: ["a", "ArrowLeft", "GamepadDPadLeft",
    { type: "gamepadAxis", axis: "LeftStickX", direction: -1, threshold: 0.3 }],
  moveRight: ["d", "ArrowRight", "GamepadDPadRight",
    { type: "gamepadAxis", axis: "LeftStickX", direction: 1, threshold: 0.3 }],
  jump: ["Space", "w", "ArrowUp", "GamepadA"],
  dash: ["Shift", "GamepadX"],
});

setTouchControls(inputMap, { directions: { left: "moveLeft", right: "moveRight" }, buttons: { dash: "Dash", jump: "Jump" } });
setMinViewport(800, 480); // The ground is at 450

const buffer = createInputBuffer(1.0);
const dashCombo = { sequence: ["moveRight", "moveRight", "dash"], window: 0.8 };

// --- Textures ---
const playerTex = createSolidTexture("player", rgb(60, 150, 255));
const platformTex = createSolidTexture("platform", rgb(100, 180, 100));
const coinTex = createSolidTexture("coin", rgb(255, 220, 50));
const bgTex = createSolidTexture("bg", rgb(30, 30, 50));

// --- Game bootstrap ---
const game = createGame({
  background: { r: 79 / 255, g: 79 / 255, b: 98 / 255 },
});

// --- Game loop ---
game.onFrame(({ dt, elapsed, vpW, vpH }) => {
  updateInputBuffer(buffer, inputMap, elapsed);
  if (checkCombo(buffer, dashCombo, elapsed)) {
    consumeCombo(buffer, dashCombo);
    ticker.queue({ type: "dash" });
  }
  flash = Math.max(0, flash - dt);

  // The sides of a touch screen walk and the middle jumps. The stick wins over the keys, and touch over both
  const touches = getTouches().filter(({ phase }) => phase !== "end").map(({ x, phase }) => ({ at: x / vpW, isNew: phase === "start" }));
  const stickX = getGamepadAxis("LeftStickX");
  let direction: "left" | "right" | null = isActionDown("moveRight", inputMap) ? "right" : isActionDown("moveLeft", inputMap) ? "left" : null;
  if (Math.abs(stickX) > 0.3) direction = stickX > 0 ? "right" : "left";
  if (touches.some(({ at }) => at < 1 / 3)) direction = "left";
  if (touches.some(({ at }) => at > 2 / 3)) direction = "right";
  if (isActionPressed("jump", inputMap) || touches.some(({ at, isNew }) => isNew && at >= 1 / 3 && at <= 2 / 3)) ticker.queue({ type: "jump" });
  ticker.advance(dt, (once) =>
    commit(step(gamepadPlatformer, world, [...once, ...(direction ? [{ type: "move", direction } as const] : [])])));

  const { player, coins, score } = world.state;
  const between = (axis: "x" | "y") => previous.state.player[axis] + (player[axis] - previous.state.player[axis]) * ticker.fraction;
  const [x, y] = [between("x"), between("y")];

  // --- Render ---

  // Background
  drawSprite({ textureId: bgTex, x: 0, y: 0, w: vpW, h: vpH, layer: -10 });

  // Platforms
  for (const plat of platforms) {
    drawSprite({ textureId: platformTex, x: plat.x, y: plat.y, w: plat.w, h: PLATFORM_H, layer: 0 });
  }

  // Coins
  for (const coin of coins) {
    drawSprite({ textureId: coinTex, x: coin.x - 8, y: coin.y - 8, w: 16, h: 16, layer: 1 });
  }

  // Player
  const playerTint = flash > 0 ? 0.5 + Math.sin(flash * 20) * 0.5 : 1;
  drawSprite({
    textureId: playerTex,
    x, y, w: PLAYER_SIZE, h: PLAYER_SIZE,
    layer: 2,
    tint: { r: 1, g: playerTint, b: playerTint, a: 1 },
    flipX: !player.facingRight,
  });

  // --- HUD ---
  hud.text(`Score: ${score}`, 10, 10);

  const gpConnected = isGamepadConnected();
  const gpName = gpConnected ? getGamepadName() : "None";
  hud.text(`Gamepad: ${gpConnected ? gpName : "Not connected"}`, 10, 30, { scale: 1 });

  hud.text("WASD/Arrows/Gamepad: Move | Space/A: Jump", 10, vpH - 30, { scale: 1 });
  hud.text("R: Toggle rebind | Right,Right,Shift: Dash combo", 10, vpH - 18, { scale: 1 });

  if (flash > 0) {
    // "DASH!" is world-space text above the player, not HUD
    drawText("DASH!", x - 10, y - 20, {
      scale: 2,
      tint: { r: 1, g: 0.91, b: 0.48, a: 1 },
    });
  }

  // Touch indicator
  if (isTouchActive()) {
    hud.text("Touch active", 10, 50, { scale: 1 });
  }

  // Rebind screen overlay
  if (showRebind) {
    hud.overlay(rgb(0, 0, 0, 180), { layer: 100 });
    hud.text("REBIND CONTROLS", vpW / 2 - 60, 100, { layer: 110 });
    hud.text("(rebinding UI placeholder)", vpW / 2 - 80, 140, { scale: 1, layer: 110 });
    hud.text("Press R to close", vpW / 2 - 50, 180, { scale: 1, layer: 110 });
  }

  // Toggle rebind screen
  if (isKeyPressed("r")) {
    showRebind = !showRebind;
  }
});
