/** Sprites, blend modes, depth, shapes, text and a custom shader. Each file here is one still picture that
 * check-browser.mjs --native compares with the native window. */
import {
  addPointLight, createShaderFromSource, drawSprite, drawText, getDefaultFont, loadTexture, onFrame, setAmbientLight,
  setBackgroundColor, setCamera, setShaderParam, uploadRgbaTexture,
} from "../../../runtime/rendering/index.ts";
import { drawCircle, drawLine, drawRect, rgb } from "../../../runtime/ui/index.ts";

/** Four different corners, half of one see-through, so that flips and blending show. */
const corners = uploadRgbaTexture("corners", 2, 2, new Uint8Array([
  255, 60, 60, 255, 60, 255, 60, 255, 60, 60, 255, 255, 255, 255, 60, 128,
]));
/** The same pixels, blended. */
const blended = uploadRgbaTexture("corners", 2, 2, new Uint8Array([
  255, 60, 60, 255, 60, 255, 60, 255, 60, 60, 255, 255, 255, 255, 60, 128,
]), { filtering: "linear" });
const soft = loadTexture("soft.png", { filtering: "linear" });
/** Its edge fades over three pixels. */
const disk = loadTexture("disk.png");
const stripes = createShaderFromSource("stripes", `
@fragment
fn fs_main(in: VertexOutput) -> @location(0) vec4<f32> {
  let on = step(0.5, fract(in.tex_coords.x * shader_params.values[1].y));
  return vec4<f32>(in.tint.rgb * on, 1.0);
}`);

const patches = createShaderFromSource("patches", `
@fragment
fn fs_main(in: VertexOutput) -> @location(0) vec4<f32> { return vec4<f32>(random_at(in.tex_coords * vec2<f32>(10.0, 5.0)), 0.2, 1.0); }`);

onFrame(() => {
  setBackgroundColor(rgb(40, 50, 70));
  setAmbientLight(0.6, 0.6, 0.7);
  setCamera(-20, -10, 1.25);
  addPointLight(150, 120, 140, 1, 0.8, 0.4, 0.8);

  // World: flips, rotation, part of a texture, tiles, blend modes on a grey floor
  drawSprite({ color: rgb(128, 128, 128), x: 0, y: 0, w: 600, h: 240, layer: -1 });
  drawSprite({ textureId: corners, x: 20, y: 20, w: 60, h: 60 });
  drawSprite({ textureId: corners, x: 100, y: 20, w: 60, h: 60, flipX: true });
  drawSprite({ textureId: corners, x: 180, y: 20, w: 60, h: 40, flipY: true, rotation: 0.5 });
  drawSprite({ textureId: corners, x: 260, y: 20, w: 60, h: 60, uv: { x: 0.5, y: 0, w: 0.5, h: 1 }, tint: rgb(255, 200, 200) });
  drawSprite({ textureId: corners, x: 480, y: 22, w: 60, h: 60, tileW: 32, tileH: 24 });
  drawSprite({ textureId: soft, x: 480, y: 110, w: 60, h: 60 });
  (["alpha", "additive", "multiply", "screen"] as const).forEach((blendMode, i) =>
    drawSprite({ color: { r: 0.8, g: 0.4, b: 0.2, a: 1 }, x: 20 + i * 80, y: 110, w: 60, h: 60, blendMode, opacity: 0.7 }));

  // Depth goes against the order of drawing. A texture with soft pixels blends, like an opacity
  drawSprite({ textureId: disk, x: 372, y: 66, w: 57.6, h: 57.6, layer: 2, depth: 3.5 });
  drawSprite({ color: rgb(80, 200, 120), x: 380, y: 40, w: 60, h: 60, layer: 2, depth: 3 });
  drawSprite({ textureId: corners, x: 400, y: 60, w: 60, h: 60, layer: 2, depth: 2 });
  drawSprite({ color: rgb(230, 80, 200), x: 420, y: 30, w: 60, h: 60, layer: 2, depth: 4, opacity: 0.5 });

  // Shapes lie over the sprites of their layer and under those of the next
  drawCircle(400, 180, 40, { color: rgb(255, 220, 80), layer: 1 });
  drawLine(20, 200, 500, 230, { color: { r: 1, g: 1, b: 1, a: 0.5 }, thickness: 6, layer: 1 });
  drawText("World text", 180, 180, { scale: 2, layer: 3 });

  setShaderParam(stripes, 1, 0, 4);
  drawSprite({ color: rgb(255, 255, 255), x: 20, y: 260, w: 120, h: 40, shaderId: stripes, tint: { r: 0.2, g: 0.9, b: 0.9, a: 1 } });
  // The same shader with other numbers, one of them on the grey floor
  setShaderParam(stripes, 1, 0, 7);
  drawSprite({ color: rgb(255, 255, 255), x: 160, y: 260, w: 120, h: 40, shaderId: stripes, tint: { r: 0.9, g: 0.2, b: 0.4, a: 1 } });
  // Its cells end between two pixels, and not in the middle of one
  drawSprite({ color: rgb(255, 255, 255), x: 300, y: 262, w: 120, h: 40, shaderId: patches });
  setShaderParam(stripes, 1, 0, 2);
  drawSprite({ color: rgb(255, 255, 255), x: 340, y: 180, w: 30, h: 50, shaderId: stripes, blendMode: "additive", tint: { r: 0.3, g: 0.3, b: 0.9, a: 1 } });

  // Screen space is not lit and ignores the camera
  drawRect(20, 420, 300, 120, { color: { r: 0.1, g: 0.1, b: 0.2, a: 0.8 }, layer: 10, screenSpace: true });
  drawText("Outline & shadow", 30, 430, {
    scale: 2, layer: 11, screenSpace: true, tint: rgb(255, 230, 120),
    outline: { width: 1, color: { r: 0.8, g: 0.1, b: 0.1, a: 1 } },
    shadow: { offsetX: 3, offsetY: 3, color: { r: 0, g: 0, b: 0, a: 0.8 }, softness: 2 },
  });
  drawText("Bitmap font 0123", 30, 480, { font: getDefaultFont(), scale: 2, layer: 11, screenSpace: true });
  drawText("small text, 8 pixels", 30, 515, { layer: 11, screenSpace: true });

  drawSprite({ textureId: blended, x: 500, y: 430, w: 90, h: 90, layer: 12, screenSpace: true });

  // On one layer the last call is on top. Sorted by texture and shader, the text would be, and then the disk
  drawSprite({ textureId: disk, x: 360, y: 420, w: 64, h: 64, layer: 12, screenSpace: true });
  drawText("covered", 366, 440, { scale: 2, layer: 12, screenSpace: true });
  drawSprite({ textureId: corners, x: 400, y: 440, w: 60, h: 60, layer: 12, screenSpace: true });
});
