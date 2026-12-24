// A sprite-heavy frame with its stages exposed, for `host_bench --stages`.
// `globalThis.__sprites` sets the count. Install scripts/host/sprites-10000.ts for ten thousand.
import { createSolidTexture, drawSprite, onFrame } from "../../runtime/rendering/index.ts";
import { _flushSpriteBatch } from "../../runtime/rendering/sprites.ts";

const count: number = (globalThis as any).__sprites ?? 1000;
const textures = [0.2, 0.5, 0.8].map((c, i) => createSolidTexture(`scene-${i}`, { r: c, g: 1 - c, b: 0.5, a: 1 }));
const sprites = Array.from({ length: count }, (_, i) => ({
  x: (i * 37) % 800, y: (i * 91) % 600, vx: (i % 7) - 3, vy: (i % 5) - 2, texture: textures[i % 3],
}));

function simulate(): void {
  for (const s of sprites) {
    s.x += s.vx;
    s.y += s.vy;
    if (s.x < 0 || s.x > 800) s.vx = -s.vx;
    if (s.y < 0 || s.y > 600) s.vy = -s.vy;
  }
}

function draw(): void {
  for (const s of sprites) drawSprite({ textureId: s.texture, x: s.x, y: s.y, w: 8, h: 8 });
}

/** What submission would cost without the engine's batch: one crossing per sprite. */
function drawUnbatched(): void {
  for (const s of sprites) {
    drawSprite({ textureId: s.texture, x: s.x, y: s.y, w: 8, h: 8 });
    _flushSpriteBatch();
  }
}

Object.assign(globalThis, { simulate, draw, flush: _flushSpriteBatch, drawUnbatched });
onFrame(() => { simulate(); draw(); });
