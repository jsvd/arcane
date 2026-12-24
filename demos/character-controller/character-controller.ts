/**
 * Character Controller demo — Animation State Machine showcase.
 *
 * Demonstrates:
 * - Animation FSM with idle, walk, jump, fall, attack states
 * - Smooth crossfade blending between states
 * - Speed multiplier (walk animation speeds up with movement)
 * - Simple platformer physics (gravity, ground detection)
 *
 * The animation only shows what the rules in rules.ts decided. It does not decide when the blade hits.
 */
import {
  drawSprite,
  isKeyDown,
  isKeyPressed,
  createSolidTexture,
  createAnimation,
  createAnimationFSM,
  getCurrentState,
  isBlending,
  getBlendProgress,
  updateFSM,
  drawFSMSprite,
} from "../../runtime/rendering/index.ts";
import type { FSMState } from "../../runtime/rendering/index.ts";
import { registerAgent } from "../../runtime/agent/index.ts";
import { createGame, hud } from "../../runtime/game/index.ts";
import { createTicker, createWorld, step } from "../../runtime/sim/index.ts";
import type { StepResult } from "../../runtime/sim/index.ts";
import { rgb } from "../../runtime/ui/index.ts";
import { bladeOf, characterController, platforms, PLAYER_H, PLAYER_W } from "./rules.ts";

// --- Textures (solid colors for prototyping) ---
const TEX_PLAYER_IDLE = createSolidTexture("player_idle", rgb(100, 150, 255));
const TEX_PLAYER_WALK = createSolidTexture("player_walk", rgb(80, 130, 235));
const TEX_PLAYER_JUMP = createSolidTexture("player_jump", rgb(120, 170, 255));
const TEX_PLAYER_FALL = createSolidTexture("player_fall", rgb(90, 140, 245));
const TEX_PLAYER_ATTACK = createSolidTexture("player_attack", rgb(255, 100, 100));
const TEX_GROUND = createSolidTexture("cc_ground", rgb(60, 120, 40));
const TEX_PLATFORM = createSolidTexture("cc_platform", rgb(80, 60, 40));
const TEX_BG = createSolidTexture("cc_bg", rgb(25, 25, 45));
const TEX_HITBOX = createSolidTexture("cc_hitbox", rgb(255, 50, 50));
const TEX_ENEMY = createSolidTexture("cc_enemy", rgb(200, 50, 50));

// --- Animations ---
// Each animation uses a solid-color texture as a 1-frame "spritesheet" for prototyping.
// In a real game, these would be multi-frame spritesheets.
const idleAnim = createAnimation(TEX_PLAYER_IDLE, 48, 64, 4, 4);
const walkAnim = createAnimation(TEX_PLAYER_WALK, 48, 64, 6, 10);
const jumpAnim = createAnimation(TEX_PLAYER_JUMP, 48, 64, 2, 8, { loop: false });
const fallAnim = createAnimation(TEX_PLAYER_FALL, 48, 64, 2, 6);
const attackAnim = createAnimation(TEX_PLAYER_ATTACK, 48, 64, 4, 12, { loop: false });

// --- Animation FSM ---
let fsm: FSMState = createAnimationFSM({
  states: {
    idle: { animationId: idleAnim },
    walk: { animationId: walkAnim },
    jump: { animationId: jumpAnim },
    fall: { animationId: fallAnim },
    attack: { animationId: attackAnim },
  },
  transitions: [
    // Attack (highest priority, from any state)
    { from: "any", to: "attack", condition: { type: "trigger", param: "attack" }, priority: 20, blendDuration: 0.05 },
    { from: "attack", to: "idle", condition: { type: "animationFinished" }, blendDuration: 0.1 },

    // Air states (high priority)
    { from: "idle", to: "jump", condition: { type: "boolean", param: "jumping" }, priority: 10, blendDuration: 0.05 },
    { from: "walk", to: "jump", condition: { type: "boolean", param: "jumping" }, priority: 10, blendDuration: 0.05 },
    { from: "jump", to: "fall", condition: { type: "boolean", param: "falling" }, priority: 5, blendDuration: 0.1 },
    { from: "fall", to: "idle", condition: { type: "boolean", param: "grounded" }, priority: 5, blendDuration: 0.08 },
    { from: "jump", to: "idle", condition: { type: "boolean", param: "grounded" }, priority: 5, blendDuration: 0.08 },

    // Ground movement
    { from: "idle", to: "walk", condition: { type: "boolean", param: "moving" }, priority: 1, blendDuration: 0.1 },
    { from: "walk", to: "idle", condition: { type: "boolean", param: "moving", negate: true }, priority: 1, blendDuration: 0.1 },
  ],
  initialState: "idle",
  defaultBlendDuration: 0.1,
});

// --- State ---
const ticker = createTicker(characterController);
let world = createWorld(characterController, { seed: 1 });
/** The world one tick earlier, for drawing between the two. */
let previous = world;
/** Whether an attack began in this frame. */
let attacked = false;

/** The only place where the live world changes, for keys and agents. */
function commit(result: StepResult<typeof characterController>): void {
  previous = world;
  world = result.world;
  if (result.events.length > 0) attacked = true;
}

registerAgent({
  game: characterController, world: () => world, commit,
  restore: (kept) => { world = previous = kept; }, // Do not draw the way from a new game to this one
  describe: ({ player, score, enemies }) => `Player at (${player.x.toFixed(0)}, ${player.y.toFixed(0)}) | Score: ${score} | Enemies: ${enemies.length}`,
  probes: { animation: () => getCurrentState(fsm) },
});

const game = createGame();

// --- Game loop ---
game.onFrame(({ dt }) => {
  // --- Input ---
  const direction = isKeyDown("ArrowRight") || isKeyDown("d") ? "right" : isKeyDown("ArrowLeft") || isKeyDown("a") ? "left" : null;
  if (["Space", "ArrowUp", "w"].some(isKeyPressed)) ticker.queue({ type: "jump" });
  if (isKeyPressed("x") || isKeyPressed("j")) ticker.queue({ type: "attack" });
  ticker.advance(dt, (once) =>
    commit(step(characterController, world, [...(direction ? [{ type: "move", direction } as const] : []), ...once])));

  const { player, enemies, score } = world.state;
  const between = (axis: "x" | "y") => previous.state.player[axis] + (player[axis] - previous.state.player[axis]) * ticker.fraction;

  // --- Update FSM ---
  fsm = updateFSM(fsm, dt, {
    moving: Math.abs(player.vx) > 10,
    jumping: player.vy < -10 && !player.onGround,
    falling: player.vy > 50 && !player.onGround,
    grounded: player.onGround,
    attack: attacked,
  });
  attacked = false;

  // --- Render ---

  // Background
  drawSprite({ textureId: TEX_BG, x: 0, y: 0, w: 1600, h: 600, layer: -10 });

  // Platforms
  for (const plat of platforms) {
    const tex = plat.h > 20 ? TEX_GROUND : TEX_PLATFORM;
    drawSprite({ textureId: tex, x: plat.x, y: plat.y, w: plat.w, h: plat.h, layer: 0 });
  }

  // Enemies
  for (const enemy of enemies) {
    drawSprite({ textureId: TEX_ENEMY, ...enemy, layer: 1 });
  }

  // The blade (debug visualization)
  const blade = bladeOf(world.state);
  if (blade) drawSprite({ textureId: TEX_HITBOX, ...blade, layer: 5, tint: { r: 1, g: 0.58, b: 0.58, a: 0.5 } });

  // Player (via FSM)
  drawFSMSprite(fsm, between("x"), between("y"), PLAYER_W, PLAYER_H, {
    layer: 2,
    flipX: !player.facingRight,
  });

  // --- HUD ---
  const state = getCurrentState(fsm);
  const blending = isBlending(fsm);
  const blendProg = getBlendProgress(fsm);

  hud.text(`State: ${state}${blending ? ` (blend ${(blendProg * 100).toFixed(0)}%)` : ""}`, 10, 10);
  hud.text(`Score: ${score}`, 10, 30);
  hud.text(`Vel: (${player.vx.toFixed(0)}, ${player.vy.toFixed(0)})`, 10, 50);
  hud.text(`Ground: ${player.onGround}`, 10, 70);
  hud.text("Arrows/WASD: move  |  Space/Up: jump  |  X/J: attack", 10, 560, { scale: 1.5 });
});
