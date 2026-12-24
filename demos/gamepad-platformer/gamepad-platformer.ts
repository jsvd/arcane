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
  getDefaultFont,
  isKeyPressed,
  isGamepadConnected,
  getGamepadName,
  getGamepadAxis,
  isTouchActive,
  getTouchPosition,
  setMinViewport,
} from "../../runtime/rendering/index.ts";

import {
  createInputMap,
  setTouchControls,
  isActionDown,
  isActionPressed,
  getActionValue,
  createInputBuffer,
  updateInputBuffer,
  checkCombo,
  consumeCombo,
} from "../../runtime/input/index.ts";

import {
  createGame, hud,
  createPlatformerState, platformerMove, platformerJump, platformerStep,
} from "../../runtime/game/index.ts";
import type { PlatformerState, Platform as PlatPlatform } from "../../runtime/game/index.ts";
import { rgb } from "../../runtime/ui/index.ts";

// --- Game Constants ---
const GROUND_Y = 450;
const PLATFORM_H = 20;
const PLAYER_W = 32;
const PLAYER_H = 32;

const PLAT_CONFIG = {
  gravity: 800,
  jumpForce: -350,
  walkSpeed: 200,
  playerWidth: PLAYER_W,
  playerHeight: PLAYER_H,
};

// --- State ---
interface Coin {
  x: number;
  y: number;
  collected: boolean;
}

let pState: PlatformerState = createPlatformerState(100, 400);

const platforms: PlatPlatform[] = [
  { x: 0, y: GROUND_Y, w: 800, h: PLATFORM_H },
  { x: 200, y: 350, w: 120, h: PLATFORM_H },
  { x: 400, y: 280, w: 120, h: PLATFORM_H },
  { x: 600, y: 210, w: 120, h: PLATFORM_H },
  { x: 150, y: 150, w: 150, h: PLATFORM_H },
];

const coins: Coin[] = [
  { x: 250, y: 320, collected: false },
  { x: 450, y: 250, collected: false },
  { x: 650, y: 180, collected: false },
  { x: 200, y: 120, collected: false },
];

let score = 0;
let comboTriggered = false;
let comboTimer = 0;
let showRebind = false;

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
  name: "gamepad-platformer",
  background: { r: 20 / 255, g: 20 / 255, b: 31 / 255 },
});

game.state({
  get: () => ({ player: pState, score, coins, showRebind }),
  set: () => {},
  actions: {
    jump: { description: "Make player jump", handler: (s: any) => {
      pState = platformerJump(pState, PLAT_CONFIG);
      return s;
    }},
    toggleRebind: { description: "Toggle rebind screen", handler: (s: any) => {
      showRebind = !showRebind;
      return s;
    }},
  },
});

let font: any = null;

// --- Game loop ---
game.onFrame((ctx) => {
  const dt = ctx.dt;
  const vpw = ctx.viewport.width;
  const vph = ctx.viewport.height;
  if (!font) font = getDefaultFont();

  // Update input buffer
  updateInputBuffer(buffer, inputMap, ctx.elapsed);

  // Check dash combo
  if (checkCombo(buffer, dashCombo, ctx.elapsed)) {
    consumeCombo(buffer, dashCombo);
    comboTriggered = true;
    comboTimer = 1.0;
    pState = { ...pState, vx: (pState.facingRight ? 1 : -1) * 600 };
  }

  if (comboTimer > 0) comboTimer -= dt;

  // --- Movement ---
  let moveX: -1 | 0 | 1 = 0;
  if (isActionDown("moveLeft", inputMap)) moveX = -1;
  if (isActionDown("moveRight", inputMap)) moveX = 1;

  // Also blend gamepad analog stick (gives smoother control)
  const stickX = getGamepadAxis("LeftStickX");
  if (Math.abs(stickX) > 0.3) {
    moveX = stickX > 0 ? 1 : -1;
  }

  // Touch movement (left half = left, right half = right)
  if (isTouchActive()) {
    const touch = getTouchPosition(0);
    if (touch.x < vpw / 3) moveX = -1;
    else if (touch.x > vpw * 2 / 3) moveX = 1;
    else {
      // Touch center = jump
      pState = platformerJump(pState, PLAT_CONFIG);
    }
  }

  pState = platformerMove(pState, moveX, false, PLAT_CONFIG);

  // Jump
  if (isActionPressed("jump", inputMap)) {
    pState = platformerJump(pState, PLAT_CONFIG);
  }

  // Physics + platform collision
  pState = platformerStep(pState, dt, platforms, PLAT_CONFIG);

  // Clamp to screen
  if (pState.x < 0) pState = { ...pState, x: 0, vx: 0 };
  if (pState.x > vpw - PLAYER_W) pState = { ...pState, x: vpw - PLAYER_W, vx: 0 };

  // Coin collection
  for (const coin of coins) {
    if (coin.collected) continue;
    const dx = pState.x + PLAYER_W / 2 - coin.x;
    const dy = pState.y + PLAYER_H / 2 - coin.y;
    if (Math.sqrt(dx * dx + dy * dy) < 24) {
      coin.collected = true;
      score += 10;
    }
  }

  // --- Render ---

  // Background
  drawSprite({ textureId: bgTex, x: 0, y: 0, w: vpw, h: vph, layer: -10 });

  // Platforms
  for (const plat of platforms) {
    drawSprite({ textureId: platformTex, x: plat.x, y: plat.y, w: plat.w, h: PLATFORM_H, layer: 0 });
  }

  // Coins
  for (const coin of coins) {
    if (!coin.collected) {
      drawSprite({ textureId: coinTex, x: coin.x - 8, y: coin.y - 8, w: 16, h: 16, layer: 1 });
    }
  }

  // Player
  const flashColor = comboTimer > 0 ? 0.5 + Math.sin(comboTimer * 20) * 0.5 : 0;
  const playerTint = comboTimer > 0 ? flashColor : 1;
  drawSprite({
    textureId: playerTex,
    x: pState.x,
    y: pState.y,
    w: PLAYER_W,
    h: PLAYER_H,
    layer: 2,
    tint: { r: 1, g: playerTint, b: playerTint, a: 1 },
    flipX: !pState.facingRight,
  });

  // --- HUD ---
  hud.text(`Score: ${score}`, 10, 10);

  const gpConnected = isGamepadConnected();
  const gpName = gpConnected ? getGamepadName() : "None";
  hud.text(`Gamepad: ${gpConnected ? gpName : "Not connected"}`, 10, 30, { scale: 1 });

  hud.text("WASD/Arrows/Gamepad: Move | Space/A: Jump", 10, vph - 30, { scale: 1 });
  hud.text("R: Toggle rebind | Right,Right,Shift: Dash combo", 10, vph - 18, { scale: 1 });

  if (comboTriggered && comboTimer > 0) {
    // "DASH!" is world-space text above the player, not HUD
    drawText("DASH!", pState.x - 10, pState.y - 20, {
      font,
      scale: 2,
      tint: { r: 1, g: 0.8, b: 0.2, a: 1 },
    });
  }

  // Touch indicator
  if (isTouchActive()) {
    hud.text("Touch active", 10, 50, { scale: 1 });
  }

  // Rebind screen overlay
  if (showRebind) {
    hud.overlay(rgb(0, 0, 0, 180), { layer: 100 });
    hud.text("REBIND CONTROLS", vpw / 2 - 60, 100, { layer: 110 });
    hud.text("(rebinding UI placeholder)", vpw / 2 - 80, 140, { scale: 1, layer: 110 });
    hud.text("Press R to close", vpw / 2 - 50, 180, { scale: 1, layer: 110 });
  }

  // Toggle rebind screen
  if (isKeyPressed("r")) {
    showRebind = !showRebind;
  }
});
