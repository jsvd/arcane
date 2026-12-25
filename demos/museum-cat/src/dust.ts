/** Dust in the air, which one sees only where light falls through it: under the windows, and in the lamp of a guard. */
import { drawSprite, uploadRgbaTexture } from "../../../runtime/rendering/index.ts";
import { spaceToPixels } from "../../../runtime/spatial/index.ts";
import { rgb } from "../../../runtime/ui/index.ts";
import type { Color } from "../../../runtime/ui/index.ts";
import { GUARD, T, VIEW } from "./config.ts";
import { lampOn } from "./lamplight.ts";
import type { Level } from "./level.ts";
import type { Guard } from "./state.ts";

/** The same number for the same dust every time, from 0 to 1. */
const chance = (a: number, b: number): number => { const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return s - Math.floor(s); };

const MOONLIGHT: Color = rgb(186, 214, 255);
const LAMPLIGHT: Color = rgb(255, 226, 170);
/** The way to the moon, as in tools/room.ts, where its light is painted into the picture of the room. */
const TO_MOON = { x: -0.79, y: -0.2, z: 0.58 };

let speck: number | null = null;
function drawSpeck(x: number, y: number, size: number, tint: Color, opacity: number, layer: number): void {
  if (opacity < 0.03) return;
  speck ??= uploadRgbaTexture("speck", 16, 16, Uint8Array.from({ length: 16 * 16 * 4 }, (_, i) => {
    if (i % 4 !== 3) return 255;
    const p = i >> 2, r = Math.sqrt(((p % 16) - 7.5) ** 2 + (Math.floor(p / 16) - 7.5) ** 2) / 8;
    return Math.round(255 * Math.max(0, 1 - r) ** 0.8);
  }), { filtering: "linear" });
  drawSprite({ textureId: speck, x: x - size, y: y - size, w: size * 2, h: size * 2, layer, blendMode: "additive", tint, opacity });
}

/** The windows that the moon shines through, by their middle along the wall to the upper left. */
const windowsOf = ({ data }: Level): number[] => data.pictures.filter(({ what, at: [column], wall }) => what === "window" && wall === "west" && column === 1).map(({ at: [, row] }) => (row + 0.5) * T);

/** Dust for each window, and for each tile that a guard shines on. */
const MOTES = { window: 9, tile: 2 };

export function drawDust(level: Level, guards: readonly Guard[], time: number, layer: number): void {
  windowsOf(level).forEach((along, i) => {
    for (let k = 0; k < MOTES.window; k++) {
      const a = chance(i, k), b = chance(k, i + 7), c = chance(k + 3, i);
      const way = ((a + time * 0.012 * (0.6 + b)) % 1) * 150;
      const aside = (b * 2 - 1) * 16 + Math.sin(time * 0.5 + k) * 4, high = 56 + c * 48 + Math.sin(time * 0.31 + k * 2) * 5;
      const z = high - TO_MOON.z * way;
      if (z < 2) continue;
      const { x, y } = spaceToPixels(T - TO_MOON.x * way, along + aside - TO_MOON.y * way, z, VIEW);
      drawSpeck(x, y, 0.9 + c * 0.8, MOONLIGHT, (0.35 + 0.35 * Math.sin(time * (0.7 + b) + k * 3)) * Math.min(1, way / 20, (150 - way) / 30), layer);
    }
  });
  for (const guard of guards) {
    if (guard.doing === "carry") continue;
    const around = Math.ceil(GUARD.sight / T), column = Math.floor(guard.x / T), row = Math.floor(guard.y / T);
    for (let u = column - around; u <= column + around; u++) for (let v = row - around; v <= row + around; v++) for (let k = 0; k < MOTES.tile; k++) {
      const a = chance(u * 3 + k, v), b = chance(v, u * 5 + k), c = chance(u + v * 2, k);
      const at = { x: (u + a) * T + Math.sin(time * 0.4 + a * 9) * 9, y: (v + b) * T + Math.cos(time * 0.33 + b * 9) * 9 };
      const wayX = at.x - guard.x, wayY = at.y - guard.y, ahead = wayX * guard.dx + wayY * guard.dy;
      // Most of them are behind him or too far away. Only for the others is it worth to ask what stands between.
      if (ahead < 30 || ahead * ahead < 0.72 * (wayX * wayX + wayY * wayY)) continue;
      const light = lampOn(level, guard, at, 2);
      if (light <= 0) continue;
      const { x, y } = spaceToPixels(at.x, at.y, 14 + c * 62 + Math.sin(time * 0.5 + c * 20) * 6, VIEW);
      drawSpeck(x, y, 0.9 + a * 0.8, LAMPLIGHT, light * (0.4 + 0.35 * Math.sin(time * (0.8 + b) + a * 20)), layer);
    }
  }
}

/** A cloud of dust that gets larger and thinner. `age` from 0 to 1. */
export function drawPuff(at: { x: number; y: number; z: number }, size: number, age: number, layer: number, depth?: number): void {
  puff ??= uploadRgbaTexture("puff", 32, 32, Uint8Array.from({ length: 32 * 32 * 4 }, (_, i) => {
    if (i % 4 !== 3) return 255;
    const p = i >> 2, r = Math.sqrt(((p % 32) - 15.5) ** 2 + (Math.floor(p / 32) - 15.5) ** 2) / 16;
    return Math.round(255 * Math.max(0, 1 - r * r) ** 1.5);
  }), { filtering: "linear" });
  const { x, y } = spaceToPixels(at.x, at.y, at.z, VIEW), r = size * (0.45 + 0.85 * Math.sqrt(age));
  drawSprite({ textureId: puff, x: x - r, y: y - r * 0.75, w: r * 2, h: r * 1.5, layer, depth, tint: DUST, opacity: 0.3 * (1 - age) ** 1.3 });
}
const DUST: Color = rgb(214, 208, 224);
let puff: number | null = null;
