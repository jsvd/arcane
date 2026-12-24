/** Materials: relief under point lights, turned and flipped, and pixels that glow without light. */
import {
  addPointLight, createMaterial, drawSprite, drawTilemap, createTilemap, onFrame, setAmbientLight, setBackgroundColor, setCamera, setTile,
  uploadRgbaTexture, withMask,
} from "../../../runtime/rendering/index.ts";
import { drawCircle, rgb } from "../../../runtime/ui/index.ts";

/** Sprites are a multiple of this, so that no edge of a pixel lies in the middle of one on the screen. */
const SIZE = 16;
/** Pixels from a function of their place, from -1 to 1. */
const image = (pixel: (x: number, y: number) => number[]) => new Uint8Array(Array.from({ length: SIZE * SIZE }, (_, i) =>
  pixel((i % SIZE + 0.5) / SIZE * 2 - 1, (Math.floor(i / SIZE) + 0.5) / SIZE * 2 - 1)).flat());

const stone = uploadRgbaTexture("stone", SIZE, SIZE, image((x, y) => [200, 190 + 40 * x, 180 + 40 * y, x * x + y * y < 1 ? 255 : 0]));
const dome = {
  name: "dome", width: SIZE, height: SIZE,
  pixels: image((x, y) => {
    const z = Math.sqrt(Math.max(1 - x * x - y * y, 0));
    return [x, -y, z].map((value) => Math.round(value * 127 + 128)).concat(255);
  }),
};
const rune = { name: "rune", width: SIZE, height: SIZE, pixels: image((x, y) => [40, 255, 200, Math.abs(x - y) < 0.3 ? 255 : 0]) };
const bumpy = createMaterial({ normal: dome });
const glowing = createMaterial({ emissive: rune, emissiveIntensity: 0.8 });
const both = createMaterial({ normal: dome, emissive: rune, emissiveIntensity: 1.5 });
const tiles = createTilemap({ textureId: stone, width: 8, height: 2, tileSize: 48, atlasColumns: 1, atlasRows: 1, materialId: both });
for (let i = 0; i < 16; i++) setTile(tiles, i % 8, i >> 3, i % 3 ? 1 : 0);

onFrame(() => {
  setBackgroundColor(rgb(20, 20, 30));
  setAmbientLight(0.15, 0.15, 0.25);
  setCamera(-20, -20, 1);
  addPointLight(200, 120, 260, 1, 0.8, 0.5, 1);
  addPointLight(620, 300, 220, 0.4, 0.6, 1, 1.4);

  const box = { textureId: stone, w: 96, h: 96 };
  [undefined, bumpy, glowing, both].forEach((materialId, i) => drawSprite({ ...box, x: i * 120, y: 0, materialId }));
  drawSprite({ ...box, x: 480, y: 0, materialId: bumpy, rotation: 1 });
  drawSprite({ ...box, x: 600, y: 0, materialId: both, tint: { r: 1, g: 0.5, b: 0.5, a: 1 }, opacity: 0.6 });
  drawSprite({ ...box, x: 0, y: 120, materialId: both, flipX: true });
  drawSprite({ ...box, x: 120, y: 120, materialId: both, flipY: true, rotation: -0.5 });
  (["additive", "multiply", "screen"] as const).forEach((blendMode, i) => drawSprite({ ...box, x: 240 + i * 120, y: 120, materialId: both, blendMode }));

  // Cut out by depth, and in a mask
  drawSprite({ ...box, x: 600, y: 120, materialId: both, depth: 1 });
  drawSprite({ ...box, x: 650, y: 150, materialId: bumpy, depth: 2 });
  withMask(() => drawCircle(80, 330, 60), () => drawSprite({ ...box, x: 0, y: 250, w: 160, h: 160, materialId: both }));
  drawTilemap(tiles, 200, 260);
  // The screen is not lit, and has no lights that could show a relief
  drawSprite({ ...box, x: 40, y: 480, materialId: both, screenSpace: true });
});
