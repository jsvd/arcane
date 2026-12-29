/**
 * Parallax Scroller Demo — Phase 13: Camera Polish
 *
 * Showcases all Phase 13 camera features:
 * - 3-layer parallax background (far/mid/near)
 * - Camera bounds (stops at map edges)
 * - Camera deadzone (player can move in center without camera following)
 * - Smooth camera follow (exponential lerp)
 * - Smooth zoom (Z/X keys)
 * - HUD showing camera state, deadzone indicator
 *
 * It also shows a real-time game without `defineGame`. The rules in `rules.ts` run 60 times a second on every
 * screen. The player, the birds and the camera are drawn between the last two ticks, and dust comes from ticks,
 * so that a screen with 120 pictures a second does not show twice as much.
 *
 * Controls:
 * - Left/Right: Move player
 * - Up: Jump
 * - Z: Zoom in (smooth)
 * - X: Zoom out (smooth)
 * - F: Toggle deadzone
 * - B: Toggle bounds
 * - S: Toggle smooth follow (instant vs smooth)
 * - R: Start again
 */

import { registerAgent } from "../../runtime/agent/index.ts";
import {
  drawSprite,
  getCamera,
  isKeyDown,
  isKeyPressed,
  createSolidTexture,
  drawText,
  setCamera,
  setCameraBounds,
  getCameraBounds,
  setCameraDeadzone,
  getCameraDeadzone,
  followTarget,
  followTargetSmooth,
  zoomTo,
} from "../../runtime/rendering/index.ts";
import { easeOutCubic } from "../../runtime/tweening/index.ts";
import { createGame } from "../../runtime/game/index.ts";
import { burstParticles, clearEmitters, drawAllParticles } from "../../runtime/particles/index.ts";
import { createTicker, mixPlaces } from "../../runtime/sim/index.ts";
import { rgb } from "../../runtime/ui/types.ts";
import {
  createState, GROUND_Y, JUMP, MAP_HEIGHT, MAP_WIDTH, placesOf, PLATFORMS, PLAYER_H, PLAYER_W, tick, TICK_RATE,
} from "./rules.ts";
import type { Happened } from "./rules.ts";

// --- Textures (solid colors for prototyping) ---
// Textures used by drawSprite with parallax (require real textureId)
const TEX_SKY_FAR = createSolidTexture("sky_far", rgb(20, 10, 60));
const TEX_MOUNTAINS = createSolidTexture("mountains", rgb(40, 30, 80));
const TEX_TREES = createSolidTexture("trees", rgb(20, 60, 30));
const TEX_STAR = createSolidTexture("star", rgb(255, 255, 200));

// Inline colors for drawSprite-only objects
const COL_GROUND = rgb(80, 60, 40);
const COL_PLATFORM = rgb(100, 80, 60);
const COL_PLAYER = rgb(80, 180, 255);
const COL_COIN = rgb(255, 220, 50);
const COL_BIRD = rgb(210, 215, 235);
const COL_DUST = rgb(150, 125, 100);

// --- State ---
let state = createState();
const newTicker = () => createTicker({ tickRate: TICK_RATE, actions: ["jump"] });
let ticker = newTicker();
/** Where everybody was one tick earlier. */
let before = placesOf(state);
/** Bursts of particles so far. */
let bursts = 0;

// Toggle states
let useSmoothFollow = true;
let useDeadzone = true;
let useBounds = true;
let currentZoom = 1.0;

// Stars (decorative, scattered across far background)
const stars: Array<{ x: number; y: number; size: number; brightness: number }> = [];
for (let i = 0; i < 80; i++) {
  stars.push({
    x: Math.random() * MAP_WIDTH * 2 - MAP_WIDTH * 0.5,
    y: Math.random() * (MAP_HEIGHT * 0.6),
    size: 1 + Math.random() * 3,
    brightness: 0.3 + Math.random() * 0.7,
  });
}

// Mountain silhouettes (decorative shapes at different depths)
const mountains: Array<{ x: number; y: number; w: number; h: number }> = [];
for (let i = 0; i < 12; i++) {
  const w = 200 + Math.random() * 300;
  mountains.push({
    x: i * 500 - 400 + Math.random() * 200,
    y: MAP_HEIGHT - 200 - Math.random() * 200,
    w,
    h: 100 + Math.random() * 200,
  });
}

// Tree silhouettes (closer than mountains)
const trees: Array<{ x: number; y: number; w: number; h: number }> = [];
for (let i = 0; i < 30; i++) {
  const w = 30 + Math.random() * 60;
  trees.push({
    x: i * 120 - 200 + Math.random() * 80,
    y: GROUND_Y - 40 - Math.random() * 80,
    w,
    h: 40 + Math.random() * 80,
  });
}

// --- Initialize camera ---
setCameraBounds({ minX: 0, minY: 0, maxX: MAP_WIDTH, maxY: MAP_HEIGHT });
setCameraDeadzone({ width: 200, height: 100 });

// --- Game logic ---
/** Show what happened in a tick. Called from ticks only, so there is as much of it on every screen. */
function show(happened: readonly Happened[]): void {
  for (const { type, x, y } of happened) {
    bursts++;
    if (type === "coin") burstParticles(x, y, { color: COL_COIN, count: 14 });
    else burstParticles(x, y, { preset: "dust", color: COL_DUST, count: 3 });
  }
}

function runTicks(dt: number): void {
  if (isKeyPressed("ArrowUp") || isKeyPressed("w") || isKeyPressed("Space")) ticker.queue("jump");
  ticker.advance(dt, (once) => {
    const left = isKeyDown("ArrowLeft") || isKeyDown("a");
    const right = isKeyDown("ArrowRight") || isKeyDown("d");
    before = placesOf(state);
    show(tick(state, { direction: right ? 1 : left ? -1 : 0, once }));
  });
}

function startAgain(): void {
  state = createState();
  ticker = newTicker();
  before = placesOf(state);
  bursts = 0;
  clearEmitters();
  setCamera(0, 0, getCamera().zoom);
}

function handleInput(): void {
  if (isKeyPressed("r")) startAgain();

  // Zoom controls
  if (isKeyPressed("z")) {
    currentZoom = Math.min(currentZoom * 1.5, 4.0);
    zoomTo(currentZoom, 0.4, easeOutCubic);
  }
  if (isKeyPressed("x")) {
    currentZoom = Math.max(currentZoom / 1.5, 0.5);
    zoomTo(currentZoom, 0.4, easeOutCubic);
  }

  // Toggle deadzone
  if (isKeyPressed("f")) {
    useDeadzone = !useDeadzone;
    setCameraDeadzone(useDeadzone ? { width: 200, height: 100 } : null);
  }

  // Toggle bounds
  if (isKeyPressed("b")) {
    useBounds = !useBounds;
    setCameraBounds(
      useBounds ? { minX: 0, minY: 0, maxX: MAP_WIDTH, maxY: MAP_HEIGHT } : null,
    );
  }

  // Toggle smooth follow
  if (isKeyPressed("s")) {
    useSmoothFollow = !useSmoothFollow;
  }
}

/** Follow the place where the player is drawn. The smooth one uses the time of the frame, so it is as quick on every screen. */
function updateCamera(player: { x: number; y: number }): void {
  const cam = getCamera();
  const targetZoom = cam.zoom; // zoom is managed by zoomTo tween

  if (useSmoothFollow) {
    followTargetSmooth(
      player.x + PLAYER_W / 2,
      player.y + PLAYER_H / 2,
      targetZoom,
      0.05,
      { disableRounding: true },
    );
  } else {
    followTarget(
      player.x + PLAYER_W / 2,
      player.y + PLAYER_H / 2,
      targetZoom,
    );
  }
}

// --- Rendering ---
function render(vpW: number, vpH: number, [player, ...birds]: ReturnType<typeof placesOf>): void {
  const cam = getCamera();

  // Layer 0: Far sky (fixed)
  drawSprite({
    textureId: TEX_SKY_FAR,
    x: -MAP_WIDTH,
    y: -MAP_HEIGHT,
    w: MAP_WIDTH * 4,
    h: MAP_HEIGHT * 3,
    parallax: 0,
    layer: 0,
  });

  // Layer 1: Stars (very slow parallax)
  for (const star of stars) {
    drawSprite({
      textureId: TEX_STAR,
      x: star.x,
      y: star.y,
      w: star.size,
      h: star.size,
      parallax: 0.1,
      layer: 1,
      tint: { r: 1, g: 1, b: 0.95, a: star.brightness },
    });
  }

  // Layer 2: Mountains (slow parallax)
  for (const m of mountains) {
    drawSprite({
      textureId: TEX_MOUNTAINS,
      x: m.x,
      y: m.y,
      w: m.w,
      h: m.h,
      parallax: 0.3,
      layer: 2,
    });
  }

  // Layer 3: Trees (medium parallax)
  for (const t of trees) {
    drawSprite({
      textureId: TEX_TREES,
      x: t.x,
      y: t.y,
      w: t.w,
      h: t.h,
      parallax: 0.6,
      layer: 3,
    });
  }

  // Layer 4: Ground (moves with camera — factor 1.0, use normal drawSprite)
  drawSprite({
    color: COL_GROUND,
    x: 0,
    y: GROUND_Y,
    w: MAP_WIDTH,
    h: MAP_HEIGHT - GROUND_Y,
    layer: 4,
  });

  // Layer 5: Platforms
  for (const p of PLATFORMS) {
    drawSprite({
      color: COL_PLATFORM,
      x: p.x,
      y: p.y,
      w: p.w,
      h: p.h,
      layer: 5,
    });
  }

  // Layer 6: Coins
  const time = Date.now() / 1000;
  for (const coin of state.coins) {
    if (coin.collected) continue;
    const bobY = Math.sin(time * 3 + coin.x * 0.1) * 4;
    drawSprite({
      color: COL_COIN,
      x: coin.x,
      y: coin.y + bobY,
      w: coin.w,
      h: coin.h,
      layer: 6,
    });
  }

  // Layer 6: Birds
  for (const bird of birds) {
    drawSprite({ color: COL_BIRD, x: bird.x, y: bird.y, w: 22, h: 6, layer: 6 });
  }

  // Layer 7: Player
  drawSprite({
    color: COL_PLAYER,
    x: player.x,
    y: player.y,
    w: PLAYER_W,
    h: PLAYER_H,
    layer: 7,
  });

  drawAllParticles({ radius: 2, layer: 8 });

  // --- HUD (layer 100+, screen space) ---
  // Use screenSpace: true to avoid sub-pixel jitter from camera interpolation

  // Info panel background
  drawSprite({
    textureId: TEX_SKY_FAR,
    x: 4,
    y: 4,
    w: 320,
    h: 120,
    layer: 100,
    screenSpace: true,
    tint: { r: 0, g: 0, b: 0, a: 0.6 },
  });

  drawText(`Coins: ${state.coins.filter((coin) => coin.collected).length}/${state.coins.length}`, 10, 10, {
    scale: 1,
    layer: 101,
    screenSpace: true,
  });
  drawText(
    `Camera: (${cam.x.toFixed(0)}, ${cam.y.toFixed(0)}) zoom=${cam.zoom.toFixed(2)}`,
    10,
    24,
    { scale: 1, layer: 101, screenSpace: true },
  );
  drawText(
    `Smooth: ${useSmoothFollow ? "ON" : "OFF"}  Deadzone: ${useDeadzone ? "ON" : "OFF"}  Bounds: ${useBounds ? "ON" : "OFF"}`,
    10,
    38,
    { scale: 1, layer: 101, screenSpace: true },
  );
  drawText("Arrows=Move  Z/X=Zoom  S=Smooth  F=Deadzone  B=Bounds  R=Again", 10, 52, {
    scale: 0.9,
    layer: 101,
    screenSpace: true,
    tint: { r: 0.85, g: 0.85, b: 0.85, a: 1 },
  });

  // Deadzone indicator (subtle rectangle in center of screen)
  if (useDeadzone) {
    const dz = getCameraDeadzone();
    if (dz) {
      // Viewport center in world space = cam.x + vpW/(2*zoom)
      const centerX = cam.x + (vpW / 2) / cam.zoom;
      const centerY = cam.y + (vpH / 2) / cam.zoom;
      const dzX = centerX - dz.width / 2;
      const dzY = centerY - dz.height / 2;
      drawSprite({
        textureId: TEX_STAR,
        x: dzX,
        y: dzY,
        w: dz.width,
        h: dz.height,
        layer: 99,
        tint: { r: 1, g: 1, b: 0, a: 0.08 },
      });
    }
  }
}

// --- Game bootstrap ---
const app = createGame();

// --- Frame loop ---
app.onFrame((ctx) => {
  const { vpW, vpH } = ctx;
  handleInput();
  runTicks(ctx.dt);
  const places = mixPlaces(before, placesOf(state), ticker.fraction, { jump: JUMP });
  updateCamera(places[0]);
  render(vpW, vpH, places);
});

registerAgent({
  name: "parallax-scroller",
  probes: {
    player: () => ({ x: state.player.x, y: state.player.y, coins: state.coins.filter((coin) => coin.collected).length }),
    bursts: () => bursts,
    camera: getCamera,
    bounds: getCameraBounds,
    deadzone: getCameraDeadzone,
    settings: () => ({ useSmoothFollow, useDeadzone, useBounds, currentZoom }),
  },
});
