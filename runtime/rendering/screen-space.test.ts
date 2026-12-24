/**
 * What the renderer receives for each screen-space helper. The render ops are
 * replaced with recorders before the modules load, so their real draw paths run.
 */
import { describe, it, assert } from "../testing/harness.ts";

type Submitted = { x: number; y: number; w: number; h: number; layer: number; screenSpace: boolean };

const CAMERA = [100, 50, 2];
const SPRITE_STRIDE = 21;
const FLAGS_SLOT = 17;
const FLAG_SCREEN_SPACE = 4;

let submitted: Submitted[] = [];

const g = globalThis as any;
g.Deno ??= {};
g.Deno.core ??= {};
g.Deno.core.ops ??= {};
Object.assign(g.Deno.core.ops, {
  op_submit_sprite_batch(bytes: Uint8Array) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    for (let at = 0; at < bytes.byteLength; at += SPRITE_STRIDE * 4) {
      const f32 = (slot: number) => view.getFloat32(at + slot * 4, true);
      submitted.push({
        x: f32(1), y: f32(2), w: f32(3), h: f32(4),
        layer: view.getInt32(at + 20, true),
        screenSpace: (view.getUint32(at + FLAGS_SLOT * 4, true) & FLAG_SCREEN_SPACE) !== 0,
      });
    }
  },
  op_geo_triangle(
    x: number, y: number, _x2: number, _y2: number, _x3: number, _y3: number,
    _r: number, _g: number, _b: number, _a: number, layer: number, screenSpace: boolean,
  ) {
    submitted.push({ x, y, w: 0, h: 0, layer, screenSpace });
  },
  op_geo_line(
    x: number, y: number, _x2: number, _y2: number, thickness: number,
    _r: number, _g: number, _b: number, _a: number, layer: number, screenSpace: boolean,
  ) {
    submitted.push({ x, y, w: thickness, h: 0, layer, screenSpace });
  },
  op_get_camera: () => CAMERA,
  op_get_viewport_size: () => [800, 600],
  op_create_solid_texture: () => 1,
  op_load_texture: () => 1,
  op_create_font_texture: () => 2,
  op_create_msdf_builtin_font: () => JSON.stringify({ fontId: 1, textureId: 3, shaderId: 7, shaderPool: [7, 8] }),
  op_get_msdf_font_info: () => JSON.stringify({ fontSize: 8, lineHeight: 8, distanceRange: 4 }),
  op_get_msdf_glyphs: (_font: number, chars: string) =>
    JSON.stringify([...chars].map((c) => ({
      char: c.charCodeAt(0), uv: [0, 0, 1, 1], advance: 8, width: 8, height: 8, offsetX: 0, offsetY: 0,
    }))),
  op_set_shader_param: () => {},
});

const R = await import("./index.ts");
const S = await import("./sprites.ts");
const UI = await import("../ui/index.ts");
const { hud } = await import("../game/hud.ts");
const { flashScreen } = await import("../tweening/helpers.ts");

function submit(draw: () => void): Submitted[] {
  submitted = [];
  draw();
  S._flushSpriteBatch();
  return submitted;
}

function assertAll(items: Submitted[], screenSpace: boolean): void {
  assert.ok(items.length > 0, "nothing was submitted");
  assert.equal(items.filter((i) => i.screenSpace !== screenSpace).length, 0);
}

const atlas = R.loadAtlasFromDef({
  id: "test", primarySheet: "sheet.png", sheetWidth: 64, sheetHeight: 64,
  sprites: { hero: { x: 0, y: 0, w: 16, h: 16 } },
});
const typewriter = R.createTypewriter("hi");
R.updateTypewriter(typewriter, 10);

type Space = { screenSpace?: boolean };
const helpers: Record<string, (o: Space) => void> = {
  drawSprite: (o) => R.drawSprite({ textureId: 1, x: 10, y: 20, w: 8, h: 8, ...o }),
  "drawSprite with a shadow": (o) => R.drawSprite({ textureId: 1, x: 10, y: 20, w: 8, h: 8, shadow: {}, ...o }),
  "atlas.draw": (o) => atlas.draw("hero", { x: 10, y: 20, ...o }),
  drawNineSlice: (o) => R.drawNineSlice(1, 10, 20, 100, 50, { border: 4, ...o }),
  "drawText (MSDF)": (o) => R.drawText("hi", 10, 20, o),
  "drawText (bitmap)": (o) => R.drawText("hi", 10, 20, { font: R.getDefaultFont(), ...o }),
  drawTextWrapped: (o) => R.drawTextWrapped("hi there", 10, 20, { maxWidth: 30, ...o }),
  drawTextAligned: (o) => R.drawTextAligned("hi", 10, 20, 100, o),
  drawTypewriter: (o) => R.drawTypewriter(typewriter, 10, 20, o),
  drawRect: (o) => UI.drawRect(10, 20, 30, 40, o),
  drawPanel: (o) => UI.drawPanel(10, 20, 30, 40, o),
  drawBar: (o) => UI.drawBar(10, 20, 30, 40, 0.5, { borderColor: { r: 1, g: 1, b: 1, a: 1 }, borderWidth: 1, ...o }),
  drawLabel: (o) => UI.drawLabel("hi", 10, 20, o),
  drawCircle: (o) => UI.drawCircle(10, 20, 5, o),
  drawEllipse: (o) => UI.drawEllipse(10, 20, 5, 6, o),
  drawRing: (o) => UI.drawRing(10, 20, 5, 6, o),
  drawLine: (o) => UI.drawLine(10, 20, 30, 40, o),
  drawTriangle: (o) => UI.drawTriangle(10, 20, 30, 40, 50, 60, o),
  drawArc: (o) => UI.drawArc(10, 20, 5, 0, 1, o),
  drawSector: (o) => UI.drawSector(10, 20, 5, 0, 1, o),
  drawCapsule: (o) => UI.drawCapsule(10, 20, 30, 40, 5, o),
  drawRectangle: (o) => UI.drawRectangle(10, 20, 30, 40, o),
  drawPolygon: (o) => UI.drawPolygon([[10, 20], [30, 40], [10, 40]], o),
};

describe("screenSpace reaches the renderer", () => {
  for (const [name, draw] of Object.entries(helpers)) {
    it(`${name} submits the space it was asked for`, () => {
      assertAll(submit(() => draw({ screenSpace: true })), true);
      assertAll(submit(() => draw({})), false);
      assertAll(submit(() => R.withScreenSpace(() => draw({}))), true);
      assertAll(submit(() => R.withScreenSpace(() => draw({ screenSpace: false }))), false);
    });
  }

  const alwaysScreenSpace: Record<string, () => void> = {
    "hud.text": () => hud.text("hi", 10, 20),
    "hud.bar": () => hud.bar(10, 20, 0.5),
    "hud.label": () => hud.label("hi", 10, 20),
    "hud.overlay": () => hud.overlay({ r: 0, g: 0, b: 0, a: 0.5 }),
    drawButton: () => UI.drawButton(UI.createButton(10, 20, 80, 20, "Go")),
    drawCheckbox: () => UI.drawCheckbox({ ...UI.createCheckbox(10, 20, "On", true), focused: true }),
    drawRadioGroup: () => UI.drawRadioGroup(UI.createRadioGroup(10, 20, ["A", "B"], 1)),
    drawSlider: () => UI.drawSlider(UI.createSlider(10, 20, 100, 0, 1, 0.5, "Volume")),
    drawTextInput: () => UI.drawTextInput({ ...UI.createTextInput(10, 20, 100), text: "hi", focused: true }),
    drawScreenFlash: () => {
      flashScreen(1, 0, 0, 1);
      R.drawScreenFlash();
    },
  };
  for (const [name, draw] of Object.entries(alwaysScreenSpace)) {
    it(`${name} is always in screen space`, () => assertAll(submit(draw), true));
  }

  for (const type of ["fade", "wipe", "circleIris", "diamond", "pixelate"] as const) {
    it(`the ${type} transition is always in screen space`, () => {
      R.startScreenTransition(type, 1);
      R.updateScreenTransition(0.2);
      assertAll(submit(R.drawScreenTransition), true);
    });
  }

  it("spawned floating text keeps its space", () => {
    R.spawnFloatingText(10, 20, "+1", { screenSpace: true });
    assertAll(submit(R.drawFloatingTexts), true);
  });
});

describe("screen-space coordinates", () => {
  it("submits screen pixels, whatever the camera shows", () => {
    const at = (draw: () => void) => {
      const { x, y, w, h } = submit(draw)[0];
      return [x, y, w, h];
    };
    const o = { screenSpace: true };
    assert.deepEqual(at(() => R.drawSprite({ textureId: 1, x: 10, y: 20, w: 8, h: 9, ...o })), [10, 20, 8, 9]);
    assert.deepEqual(at(() => UI.drawRect(10, 20, 30, 40, o)), [10, 20, 30, 40]);
    // A built-in glyph has 4 px of distance field on each side of its 8 px cell
    assert.deepEqual(at(() => R.drawText("h", 10, 20, { scale: 2, ...o })), [2, 12, 32, 32]);
    assert.deepEqual(at(() => UI.drawLine(10, 20, 30, 40, { thickness: 3, ...o })), [10, 20, 3, 0]);
  });

  it("keeps bitmap glyphs on whole pixels", () => {
    const [glyph] = submit(() => R.drawText("h", 10.4, 20.6, { font: R.getDefaultFont(), screenSpace: true }));
    assert.deepEqual([glyph.x, glyph.y, glyph.w, glyph.h], [10, 21, 8, 8]);
  });
});
