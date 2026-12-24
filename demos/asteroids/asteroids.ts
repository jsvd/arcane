/**
 * Asteroids Demo — Phase 12: Sprite Transforms + Rendering Polish
 *
 * Showcases all Phase 12 features:
 * - Rotation: ship and asteroids rotate
 * - Origin point: ship rotates around center
 * - Flip: ship flips when thrusting backward
 * - Opacity: particle fade-out
 * - Blend modes: additive blending for exhaust and explosions
 * - Custom shaders: (optional, CRT effect via post-processing)
 * - Post-processing: CRT scanline + vignette effects
 *
 * Controls:
 * - Left/Right: Rotate ship
 * - Up: Thrust forward
 * - Space: Shoot
 * - R: Restart
 * - P: Toggle post-processing
 */

import {
  isKeyDown,
  isKeyPressed,
  getViewportSize,
  drawText,
  addPostProcessEffect,
  removeEffect,
  setEffectParam,
  drawSprite,
} from "../../runtime/rendering/index.ts";
import { rgb, drawPolygon, drawTriangle, drawCircle } from "../../runtime/ui/index.ts";
import type { Color } from "../../runtime/ui/index.ts";
import { createGame } from "../../runtime/game/index.ts";
import { registerAgent } from "../../runtime/agent/index.ts";
import { createTicker, createWorld, step } from "../../runtime/sim/index.ts";
import type { ActionOf, StepResult } from "../../runtime/sim/index.ts";
import { createRng } from "../../runtime/state/index.ts";
import { asteroids, ASTEROID_SIZES, SHIP_SIZE, TICK_RATE } from "./rules.ts";
import type { AsteroidsState } from "./rules.ts";

const BULLET_SIZE = 4;

// --- Colors ---
const COL_SHIP = rgb(219, 239, 255);
const COL_THRUST = rgb(255, 160, 50);
const COL_BULLET = rgb(255, 255, 229);
const COL_ASTEROID = rgb(208, 196, 182);
const COL_PARTICLE = rgb(255, 200, 100);
const COL_EXPLOSION = rgb(255, 120, 40);
const COL_STAR = rgb(200, 200, 220);
const COL_BG = rgb(5, 5, 15);

// --- State ---
const { width, height } = getViewportSize();
const ticker = createTicker(asteroids);
let world = createWorld(asteroids, { seed: 42, options: { width, height } });

/** The only place where the live world changes, for keys and agents. */
function commit(result: StepResult<typeof asteroids>): void {
  world = result.world;
  thrusting = false;
  for (const event of result.events) {
    if (event.type === "thrust") {
      thrusting = true;
      if (fx.float() < 0.6) spawnExhaust(world.state.ship);
    } else spawnExplosion(event.x, event.y, event.radius);
  }
}

registerAgent({
  game: asteroids, world: () => world, commit,
  describe: (s) => `Asteroids — Score: ${s.score} | Lives: ${s.lives} | Level: ${s.level}${s.gameOver ? " | GAME OVER" : ""} | Asteroids: ${s.asteroids.length}`,
});

// --- Only for show ---
type Particle = { x: number; y: number; vx: number; vy: number; life: number; maxLife: number; size: number; color: Color };

/** Not the random numbers of the game, so that the show cannot change it. */
const fx = createRng(43);
const stars = Array.from({ length: 80 }, () => ({
  x: fx.float() * width, y: fx.float() * height, brightness: 0.3 + fx.float() * 0.7, twinklePhase: fx.float() * Math.PI * 2,
}));
let particles: Particle[] = [];
let thrusting = false;

function spawnExhaust({ x, y, angle }: AsteroidsState["ship"]): void {
  const back = angle + Math.PI;
  const direction = back + (fx.float() - 0.5) * 0.6;
  const speed = 80 + fx.float() * 60;
  particles.push({
    x: x + Math.cos(back) * SHIP_SIZE * 0.4, y: y + Math.sin(back) * SHIP_SIZE * 0.4,
    vx: Math.cos(direction) * speed, vy: Math.sin(direction) * speed,
    life: 0.3 + fx.float() * 0.3, maxLife: 0.6, size: 3 + fx.float() * 4, color: COL_PARTICLE,
  });
}

function spawnExplosion(x: number, y: number, radius: number): void {
  for (let i = 0; i < 8 + Math.floor(radius * 0.5); i++) {
    const direction = fx.float() * Math.PI * 2;
    const speed = 30 + fx.float() * 120;
    particles.push({
      x: x + (fx.float() - 0.5) * radius * 0.5, y: y + (fx.float() - 0.5) * radius * 0.5,
      vx: Math.cos(direction) * speed, vy: Math.sin(direction) * speed,
      life: 0.3 + fx.float() * 0.5, maxLife: 0.8, size: 2 + fx.float() * 6, color: COL_EXPLOSION,
    });
  }
}

/** The post-processing effects that are on. */
let effects: number[] = [];
function togglePostProcess(): void {
  if (effects.length > 0) {
    effects.forEach(removeEffect);
    effects = [];
    return;
  }
  const [crt, vignette] = effects = [addPostProcessEffect("crt"), addPostProcessEffect("vignette")];
  setEffectParam(crt, 0, 600, 0.08, 1.05);
  setEffectParam(vignette, 0, 0.6, 0.75);
}
togglePostProcess();

// --- Render ---
function render(s: AsteroidsState, time: number): void {
  const { fieldW: fw, fieldH: fh, ship } = s;
  // Seconds since the last tick, so that things move smoothly on a fast screen
  const ahead = s.gameOver ? 0 : ticker.fraction / TICK_RATE;

  // Background
  drawSprite({ color: COL_BG, x: 0, y: 0, w: fw, h: fh, layer: -10 });

  // Stars (twinkle with opacity)
  for (const star of stars) {
    const twinkle =
      0.5 + 0.5 * Math.sin(time * 2 + star.twinklePhase);
    const alpha = star.brightness * twinkle;
    drawSprite({
      color: COL_STAR,
      x: star.x - 1,
      y: star.y - 1,
      w: 2,
      h: 2,
      layer: -5,
      opacity: alpha,
    });
  }

  // Particles (additive blending + opacity fade)
  for (const p of particles) {
    drawSprite({
      color: p.color,
      x: p.x - p.size / 2,
      y: p.y - p.size / 2,
      w: p.size,
      h: p.size,
      layer: 5,
      opacity: p.life / p.maxLife,
      blendMode: "additive",
    });
  }

  // Asteroids as polygons (random N-gon shapes with rotation)
  for (const a of s.asteroids) {
    const baseR = ASTEROID_SIZES[a.size];
    const verts = a.radii.map((radius, i): [number, number] => {
      const vertAngle = a.angle + a.spin * ahead + (i / a.radii.length) * Math.PI * 2;
      const r = baseR * radius;
      return [a.x + a.vx * ahead + Math.cos(vertAngle) * r, a.y + a.vy * ahead + Math.sin(vertAngle) * r];
    });
    drawPolygon(verts, { color: COL_ASTEROID, layer: 2 });
  }

  // Bullets as small circles
  for (const b of s.bullets) {
    const alpha = Math.min(b.life / 0.3, 1);
    drawCircle(b.x + b.vx * ahead, b.y + b.vy * ahead, BULLET_SIZE / 2, {
      color: { ...COL_BULLET, a: alpha },
      layer: 3,
    });
  }

  // Ship as a triangle
  if (ship.alive) {
    const [x, y] = [ship.x + ship.vx * ahead, ship.y + ship.vy * ahead];
    // Invulnerability blink
    const visible =
      ship.timer <= 0 ||
      Math.floor(time * 8) % 2 === 0;

    if (visible) {
      // Thrust glow behind ship (additive sprite)
      if (thrusting) {
        const backAngle = ship.angle + Math.PI;
        const glowX = x + Math.cos(backAngle) * SHIP_SIZE * 0.5;
        const glowY = y + Math.sin(backAngle) * SHIP_SIZE * 0.5;
        const glowSize = SHIP_SIZE * (0.8 + Math.sin(time * 20) * 0.2);
        drawSprite({
          color: COL_THRUST,
          x: glowX - glowSize / 2,
          y: glowY - glowSize / 2,
          w: glowSize,
          h: glowSize,
          layer: 4,
          blendMode: "additive",
          opacity: 0.7,
          rotation: ship.angle,
          originX: 0.5,
          originY: 0.5,
        });
      }

      // Ship body as a triangle pointing in its direction
      const nose = SHIP_SIZE * 0.6;
      const wing = SHIP_SIZE * 0.45;
      const tail = SHIP_SIZE * 0.35;
      const nx = x + Math.cos(ship.angle) * nose;
      const ny = y + Math.sin(ship.angle) * nose;
      const lx = x + Math.cos(ship.angle + 2.5) * wing;
      const ly = y + Math.sin(ship.angle + 2.5) * wing;
      const rx = x + Math.cos(ship.angle - 2.5) * wing;
      const ry = y + Math.sin(ship.angle - 2.5) * wing;
      drawTriangle(nx, ny, lx, ly, rx, ry, { color: COL_SHIP, layer: 10 });

      // Tail notch (smaller darker triangle for detail)
      const tx = x - Math.cos(ship.angle) * tail;
      const ty = y - Math.sin(ship.angle) * tail;
      drawTriangle(lx, ly, rx, ry, tx, ty, { color: { r: 0.67, g: 0.74, b: 0.8, a: 1 }, layer: 9 });
    }
  }

  // HUD
  const hudY = 8;
  drawHudLabel("Score: " + s.score, 10, hudY);
  drawHudLabel("Lives: " + s.lives, fw - 110, hudY);
  drawHudLabel("Level: " + s.level, fw / 2 - 40, hudY);

  drawHudLabel(`CRT: ${effects.length > 0 ? "ON" : "OFF"}`, fw - 110, fh - 24);

  if (s.gameOver) {
    drawText("GAME OVER", fw / 2 - 72, fh / 2 - 20, {
      scale: 2,
      tint: { r: 1, g: 0.58, b: 0.58, a: 1 },
    });
    drawText("Press R to restart", fw / 2 - 72, fh / 2 + 10);
  }

  if (!ship.alive && !s.gameOver) {
    drawText("Destroyed!", fw / 2 - 40, fh / 2 - 10, {
      tint: { r: 1, g: 0.74, b: 0.48, a: 1 },
    });
  }
}

function drawHudLabel(text: string, x: number, y: number): void {
  drawText(text, x, y, { tint: { r: 0.91, g: 0.91, b: 0.95, a: 1 } });
}

// --- Game loop ---
const held: [keys: string[], action: ActionOf<typeof asteroids>][] = [
  [["ArrowLeft", "a"], { type: "turn", direction: "left" }],
  [["ArrowRight", "d"], { type: "turn", direction: "right" }],
  [["ArrowUp", "w"], { type: "thrust" }],
  [["Space"], { type: "shoot" }],
];

const game = createGame();

game.onFrame(({ dt }) => {
  if (isKeyPressed("p")) togglePostProcess();
  if (isKeyPressed("r")) ticker.queue({ type: "restart" });
  ticker.advance(dt, (once) => {
    const actions = held.filter(([keys]) => keys.some(isKeyDown)).map(([, action]) => action);
    commit(step(asteroids, world, [...actions, ...once]));
  });
  for (const p of particles) {
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.life -= dt;
  }
  particles = particles.filter(({ life }) => life > 0);
  render(world.state, world.tick / TICK_RATE);
});
