// Draws one frame of everything for core/tests/frame_ops.rs.
import {
  addDirectionalLight, addEmissive, addOccluder, addPointLight, addPostProcessEffect, addSpotLight, beginRenderTarget, createMaterial,
  createRenderTarget, createShaderFromSource, createSolidTexture, drawSprite, enableGlobalIllumination,
  drawMist, endRenderTarget, flushSdfEntities, isKeyDown, lightSpace, loadTexture, onFrame, playSound, loadSound, sdfCircle, sdfEntity,
  setAmbientLight, setBackgroundColor, setCamera, setEffectParam, setGIQuality, setShaderParam, withMask,
} from "../../../runtime/rendering/index.ts";
import { drawLine } from "../../../runtime/ui/index.ts";
import { frameInput } from "../../../runtime/host/frame.ts";
import { headless } from "../../../runtime/host/index.ts";

if (headless) throw new Error("this test needs the native host");
const red = createSolidTexture("red", { r: 1, g: 0, b: 0, a: 0.5 });
const image = loadTexture("hero.png");
const target = createRenderTarget(32, 16);
const shader = createShaderFromSource("glow", "source");
const effect = addPostProcessEffect("crt");
const pixels = new Uint8Array([1, 2, 3, 4]);
const material = createMaterial({
  normal: "hero-normal.png", emissive: { name: "glow", width: 1, height: 1, pixels }, emissiveIntensity: 0.5,
});
loadTexture("hero.png", { filtering: "linear" });
const sound = loadSound("no-such-file.ogg");
sdfEntity({ shape: sdfCircle(5), fill: { type: "glow", color: "#0000ff", spread: 15 }, position: { x: 1, y: 2 }, layer: 9 });

onFrame(() => {
  (globalThis as any).seen = JSON.stringify([frameInput(), isKeyDown("a")]);
  setCamera(10, 20, 2);
  setBackgroundColor({ r: 0.25, g: 0.5, b: 0.75 });
  setAmbientLight(0.5, 0.25, 0.125);
  addPointLight(1, 2, 3, 0.5, 0.25, 1, 4);
  addDirectionalLight({ angle: 1.5, r: 0.5 });
  addSpotLight({ x: 1, y: 2, angle: 3, spread: 4, range: 5, g: 0.5, intensity: 6 });
  addEmissive({ x: 1, y: 2, width: 3, height: 4, b: 0.5, intensity: 7 });
  addOccluder({ x: 5, y: 6, width: 7, height: 8 });
  const area = { x0: 1, y0: 2, x1: 3, y1: 4 };
  const lamp = { x: 1, y: 2, z: 3, radius: 100, r: 0.5, g: 0.25, b: 1, intensity: 4 };
  lightSpace({
    solids: [{ id: "wall", area, bottom: 5, top: 6 }], view: { tileW: 64, tileH: 32, tileZ: 16 },
    ambient: { r: 0.5, g: 0.25, b: 0.125 }, lights: [lamp], shadows: "rays",
  });
  drawMist({ view: { tileW: 64, tileH: 32, tileZ: 16 }, area: { x0: 0, y0: 0, x1: 16, y1: 8 }, movers: [{ id: "hero", x: 5, y: 6, radius: 7 }], layer: 9, thickness: 0.5 });
  enableGlobalIllumination();
  setGIQuality({ probeSpacing: 16 });
  setShaderParam(shader, 3, 1, 2, 3, 4);
  setEffectParam(effect, 1, 0.5);

  drawSprite({ textureId: red, x: 1, y: 2, w: 3, h: 4, layer: -5, screenSpace: true, flipY: true });
  drawSprite({ textureId: image, x: 5, y: 6, w: 7, h: 8, shaderId: shader, blendMode: "additive" });
  drawSprite({ textureId: image, x: 0, y: 0, w: 1, h: 1, tileW: 0.5, flipX: true, materialId: material, inSpace: { area, bottom: 7, top: 8 } });
  drawLine(1, 2, 3, 4, { thickness: 5, layer: 6, color: { r: 0, g: 1, b: 0, a: 1 } });
  withMask(() => drawSprite({ textureId: red, x: 0, y: 0, w: 9, h: 9 }), () => {
    withMask(() => drawLine(0, 0, 9, 9, { screenSpace: true }), () => {
      drawSprite({ textureId: image, x: 0, y: 0, w: 2, h: 2, depth: 1.5, inSpace: { area, bottom: 9, top: 10, upright: true } });
      drawLine(5, 6, 7, 8, { layer: 7 });
      flushSdfEntities();
    }, { invert: true });
  });
  beginRenderTarget(target);
  drawSprite({ textureId: red, x: 0, y: 0, w: 32, h: 16 });
  endRenderTarget();
  playSound(sound, { bus: "music", pan: -1 });
});
