/** One color, drawn by every call that takes one, each in a cell of its own. C takes the next color, and E sends the
 * picture through an effect that changes nothing. check-colors.mjs reads each cell. */
import { registerAgent } from "../../../runtime/agent/index.ts";
import {
  addPostProcessEffect, beginRenderTarget, clearFloatingTexts, createMaterial, createRenderTarget, createShaderFromSource, createSolidTexture, createTrail,
  dissolveEffect, drawFloatingTexts, drawMesh, drawNineSlice, drawScreenTransition, drawSprite, drawText, drawTrail, endRenderTarget,
  flashEffect, getDefaultFont, isKeyPressed, lightSpace, onFrame, outlineEffect, placeholder, setBackgroundColor, setEffectParam, setShaderParam,
  spawnFloatingText, startScreenTransition, updateScreenTransition, updateTrail, uploadRgbaTexture, withMask,
} from "../../../runtime/rendering/index.ts";
import {
  clearSdfEntities, cosinePalette, flushSdfEntities, glow, gradient, outlineFill, sdfBox, sdfEntity, solid, solidOutline,
} from "../../../runtime/rendering/sdf.ts";
import type { SdfFill } from "../../../runtime/rendering/sdf.ts";
import { clearEmitters, drawAllParticles, drawBurst, spawnEmitter, updateParticles } from "../../../runtime/particles/index.ts";
import { drawScreenFlash, flashScreen, stopScreenFlash } from "../../../runtime/tweening/index.ts";
import {
  createButton, createCheckbox, createSlider, createTextInput, drawArc, drawBar, drawButton, drawCapsule, drawCheckbox, drawCircle, drawEllipse,
  drawLabel, drawLine, drawPanel, drawPolygon, drawRect, drawRing, drawSector, drawSlider, drawTextInput, drawTriangle, rgb,
} from "../../../runtime/ui/index.ts";
import type { Color } from "../../../runtime/ui/index.ts";

export const COLORS = [[100, 100, 100], [230, 90, 40]] as const;
export const CELL = 40;
const STEP = 50;
const COLUMNS = 15;
/** Where the cell of a call is. */
export const cellAt = (index: number) => ({ x: 30 + index % COLUMNS * STEP, y: 40 + Math.floor(index / COLUMNS) * STEP });

const BLACK = rgb(0, 0, 0);
const WHITE = rgb(255, 255, 255);
const white = createSolidTexture("white", WHITE);
const sand = createSolidTexture("sand", rgb(200, 160, 60));
const dot = uploadRgbaTexture("dot", 8, 8, new Uint8Array(Array.from({ length: 64 }, (_, i) =>
  [0, 0, 0, [2, 3, 4, 5].includes(i % 8) && [2, 3, 4, 5].includes(i >> 3) ? 255 : 0]).flat()));
const target = createRenderTarget(CELL, CELL);
const quad = { positions: new Float32Array([0, 0, 40, 0, 40, 40, 0, 40]), uvs: new Float32Array([0, 0, 1, 0, 1, 1, 0, 1]), indices: new Uint16Array([0, 1, 2, 0, 2, 3]) };
const flat = createMaterial({ normal: { name: "flat", width: 1, height: 1, pixels: new Uint8Array([128, 128, 255, 255]) } });
const shader = (name: string, color: string) => createShaderFromSource(name, `
@fragment
fn fs_main(in: VertexOutput) -> @location(0) vec4<f32> { return vec4<f32>(${color}, 1.0); }`);
const tinted = shader("tinted", "in.tint.rgb");
const own = shader("own", "to_linear(shader_params.values[0].rgb)");
/** Made once for each color, as a game would. */
const once = COLORS.map(([r, g, b]) => {
  const color = [r / 255, g / 255, b / 255] as [number, number, number];
  const outline = outlineEffect({ color: [...color, 1], width: 1 });
  const flash = flashEffect({ color, intensity: 1 });
  const dissolve = dissolveEffect({ edgeColor: color });
  dissolve.set("edgeWidth", 1000);
  const glows = createMaterial({ emissive: { name: `lamp ${r}`, width: 1, height: 1, pixels: new Uint8Array([r, g, b, 255]) } });
  const picture = uploadRgbaTexture(`picture ${r}`, 1, 1, new Uint8Array([r, g, b, 255]));
  return { outline, flash, dissolve, glows, picture };
});

type Draw = (x: number, y: number, color: Color, made: typeof once[number]) => void;
const box = (x: number, y: number) => ({ x, y, w: CELL, h: CELL });
/** Not beyond the cell, whatever it draws. */
const within = (draw: Draw): Draw => (x, y, color, made) =>
  withMask(() => drawSprite({ ...box(x, y), textureId: white, screenSpace: true }), () => draw(x, y, color, made));
const hex = ({ r, g, b }: Color) => `#${[r, g, b].map((channel) => Math.round(channel * 255).toString(16).padStart(2, "0")).join("")}`;
const sdf = (fill: (color: Color) => SdfFill): Draw => (x, y, color) => {
  clearSdfEntities();
  sdfEntity({ shape: sdfBox(16, 16), fill: fill(color), position: { x: x + 20, y: y + 20 }, layer: 1, bounds: 20 });
  flushSdfEntities();
};
const text = (options: (color: Color) => Parameters<typeof drawText>[3]): Draw => within((x, y, color) => drawText("H", x, y, { scale: 5, layer: 1, screenSpace: true, ...options(color) }));

export const CALLS: Record<string, Draw> = {
  "a texture": (x, y, _, { picture }) => drawSprite({ ...box(x, y), textureId: picture }),
  "drawSprite({ color })": (x, y, color) => drawSprite({ ...box(x, y), color }),
  "drawSprite({ tint })": (x, y, tint) => drawSprite({ ...box(x, y), textureId: white, tint }),
  "drawSprite({ shadow })": within((x, y, color) =>
    drawSprite({ x, y: y - 60, w: CELL, h: CELL, textureId: white, layer: 2, shadow: { color, offsetX: 0, offsetY: 60, scaleY: 1 } })),
  "drawSprite({ materialId, tint })": (x, y, tint) => drawSprite({ ...box(x, y), textureId: white, tint, materialId: flat }),
  "emission of a material": (x, y, _, { glows }) => drawSprite({ ...box(x, y), color: BLACK, materialId: glows }),
  "drawMesh({ tint })": (x, y, tint) => drawMesh(quad, { x, y, textureId: white, tint }),
  "drawNineSlice({ tint })": (x, y, tint) => drawNineSlice(white, x, y, CELL, CELL, { border: 4, textureWidth: 16, textureHeight: 16, tint }),
  "a render target": (x, y) => drawSprite({ ...box(x, y), textureId: target }),
  "in.tint of a shader": (x, y, tint) => drawSprite({ ...box(x, y), textureId: white, tint, shaderId: tinted }),
  "to_linear() in a shader": (x, y, { r, g, b }) => {
    setShaderParam(own, 0, r, g, b);
    drawSprite({ ...box(x, y), textureId: white, shaderId: own });
  },
  "outlineEffect()": (x, y, _, { outline }) => drawSprite({ ...box(x, y), textureId: dot, shaderId: outline.shaderId }),
  "flashEffect()": (x, y, _, { flash }) => drawSprite({ ...box(x, y), textureId: white, shaderId: flash.shaderId }),
  "dissolveEffect()": (x, y, _, { dissolve }) => drawSprite({ ...box(x, y), color: BLACK, shaderId: dissolve.shaderId }),
  "placeholder()": (x, y, { r, g, b }) => drawSprite({ ...box(x, y), textureId: placeholder("cell", { color: [r, g, b], shape: "square" }) }),

  "drawRect()": (x, y, color) => drawRect(x, y, CELL, CELL, { color, layer: 1 }),
  "drawPanel(), fill": (x, y, fillColor) => drawPanel(x, y, CELL, CELL, { fillColor, borderColor: BLACK, layer: 1 }),
  "drawPanel(), border": (x, y, borderColor) => drawPanel(x, y, CELL, CELL, { fillColor: BLACK, borderColor, layer: 1 }),
  "drawBar()": (x, y, fillColor) => drawBar(x, y, CELL, CELL, 1, { fillColor, bgColor: BLACK, layer: 1 }),
  "drawCircle()": (x, y, color) => drawCircle(x + 20, y + 20, 18, { color, layer: 1 }),
  "drawEllipse()": (x, y, color) => drawEllipse(x + 20, y + 20, 18, 12, { color, layer: 1 }),
  "drawRing()": (x, y, color) => drawRing(x + 20, y + 20, 10, 18, { color, layer: 1 }),
  "drawLine()": (x, y, color) => drawLine(x, y + 20, x + 40, y + 20, { color, thickness: 12, layer: 1 }),
  "drawTriangle()": (x, y, color) => drawTriangle(x, y + 40, x + 20, y, x + 40, y + 40, { color, layer: 1 }),
  "drawArc()": (x, y, color) => drawArc(x + 20, y + 20, 14, 0, 4, { color, thickness: 8, layer: 1 }),
  "drawSector()": (x, y, color) => drawSector(x + 20, y + 20, 18, 0, 4, { color, layer: 1 }),
  "drawCapsule()": (x, y, color) => drawCapsule(x + 12, y + 20, x + 28, y + 20, 10, { color, layer: 1 }),
  "drawPolygon()": (x, y, color) => drawPolygon([[x, y + 20], [x + 20, y], [x + 40, y + 20], [x + 20, y + 40]], { color, layer: 1 }),

  "drawText({ tint })": text((tint) => ({ tint })),
  "drawText({ outline })": text((color) => ({ tint: BLACK, outline: { width: 6, color } })),
  "drawText({ shadow })": text((color) => ({ tint: BLACK, shadow: { offsetX: 6, offsetY: 6, softness: 0, color } })),
  "drawText({ tint }), bitmap font": text((tint) => ({ tint, font: getDefaultFont() })),
  "drawLabel()": within((x, y, textColor) => drawLabel("H", x - 4, y - 4, { textColor, bgColor: BLACK, borderColor: BLACK, scale: 5, layer: 1 })),
  "spawnFloatingText()": within((x, y, color) => {
    clearFloatingTexts();
    spawnFloatingText(x, y, "H", { color, scale: 5, layer: 1 });
    drawFloatingTexts();
  }),
  "drawButton(), text": within((x, y, textColor) => drawButton(createButton(x, y, CELL, CELL, "H", {
    textColor, normalColor: BLACK, borderColor: BLACK, textScale: 5 }))),
  "drawSlider(), fill": within((x, y, fillColor) => drawSlider(createSlider(x - 100, y + 10, 200, 0, 1, 1, "", {
    fillColor, trackHeight: 20, borderColor: BLACK }))),
  "drawCheckbox(), mark": within((x, y, markColor) => drawCheckbox(createCheckbox(x, y, "", true, {
    markColor, checkedColor: BLACK, borderColor: BLACK, boxSize: CELL }))),
  "drawTextInput(), text": within((x, y, textColor) => drawTextInput({ ...createTextInput(x - 6, y, 200, "", {
    textColor, bgColor: BLACK, borderColor: BLACK, textScale: 4, height: CELL }), text: "HHH" })),

  "drawBurst(), circles": (x, y, c) => drawBurst(x + 20, y + 20, { count: 1, velocityX: [0, 0], velocityY: [0, 0], startColor: c, endColor: c, radius: 16 }),
  "drawBurst(), sprites": (x, y, c) => drawBurst(x + 20, y + 20, { count: 1, velocityX: [0, 0], velocityY: [0, 0], startColor: c, endColor: c, textureId: white, size: 32 }),
  "drawTrail()": (x, y, color) => {
    const trail = createTrail({ color, width: 24, layer: 1 });
    updateTrail(trail, x, y + 20, 0);
    updateTrail(trail, x + 40, y + 20, 0);
    drawTrail(trail);
  },
  "drawScreenFlash()": within((_x, _y, { r, g, b }) => {
    flashScreen(r, g, b, 1, 1);
    drawScreenFlash();
    stopScreenFlash();
  }),
  "drawScreenTransition()": within((_x, _y, color) => {
    startScreenTransition("fade", 1, { color, layer: 1 });
    updateScreenTransition(0.5);
    drawScreenTransition();
    updateScreenTransition(1);
  }),

  "solid()": sdf((color) => solid(hex(color))),
  "outlineFill()": sdf((color) => outlineFill(hex(color), 6)),
  "solidOutline(), fill": sdf((color) => solidOutline(hex(color), "#000000", 3)),
  "solidOutline(), outline": sdf((color) => solidOutline("#000000", hex(color), 8)),
  "gradient()": sdf((color) => gradient(hex(color), hex(color), 0, 1)),
  "glow()": sdf((color) => glow(hex(color), 1)),
  "cosinePalette()": sdf(({ r, g, b }) => cosinePalette([r, g, b], [0, 0, 0], [0, 0, 0], [0, 0, 0])),

  // Not the color itself. check-colors.mjs says what each of these shows
  "tint on a colored texture": (x, y, tint) => drawSprite({ ...box(x, y), textureId: sand, tint }),
  "opacity 0.5 over black": (x, y, color) => drawSprite({ ...box(x, y), color, opacity: 0.5 }),
  "gradient() from black, halfway": sdf((color) => gradient("#000000", hex(color), 0, 0)),
  "a particle from black, halfway": (x, y, endColor) => {
    clearEmitters();
    spawnEmitter({
      shape: "point", x: x + 20, y: y + 20, mode: "burst", burstCount: 1, lifetime: [1, 1], velocityX: [0, 0], velocityY: [0, 0],
      startColor: BLACK, endColor,
    });
    updateParticles(0.5);
    drawAllParticles({ radius: 16 });
    clearEmitters();
  },
  "lightSpace(), ambient 0.5 on white": (x, y) => {
    lightSpace({ solids: [], lights: [], shadows: "floors", ambient: { r: 0.5, g: 0.5, b: 0.5 }, view: { tileW: 64, tileH: 32, tileZ: 32 } });
    drawSprite({ ...box(x, y), textureId: white, inSpace: { area: { x0: 0, y0: 0, x1: 64, y1: 64 }, bottom: 0, top: 0 } });
  },
};

let shown = 0;
let through = false;
registerAgent({ name: "colors", probes: { shown: () => shown } }); // So that keys can be played
onFrame(() => {
  if (isKeyPressed("c")) shown = (shown + 1) % COLORS.length;
  if (isKeyPressed("e") && !through) {
    through = true;
    setEffectParam(addPostProcessEffect("blur"), 0, 0);
  }
  const [r, g, b] = COLORS[shown];
  const color = rgb(r, g, b);
  setBackgroundColor(color);

  beginRenderTarget(target);
  drawCircle(20, 20, 18, { color });
  endRenderTarget();

  Object.values(CALLS).forEach((draw, i) => {
    const { x, y } = cellAt(i);
    drawSprite({ ...box(x, y), color: BLACK, layer: -1 });
    draw(x, y, color, once[shown]);
  });
});
