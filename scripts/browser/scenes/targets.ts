/** Render targets: with a camera of their own, in each other, and with depth, masks and see-through parts. */
import {
  addPointLight, beginRenderTarget, createRenderTarget, drawSprite, drawText, endRenderTarget, onFrame, setAmbientLight, setBackgroundColor,
  setCamera, withMask,
} from "../../../runtime/rendering/index.ts";
import { drawCircle, rgb } from "../../../runtime/ui/index.ts";

const map = createRenderTarget(160, 120);
const badge = createRenderTarget(64, 64);
/** Every pixel of it is a hard square on the screen. */
const crisp = createRenderTarget(16, 16, { filtering: "nearest" });
const red = rgb(230, 80, 60), green = rgb(80, 200, 110), blue = rgb(70, 110, 230);

onFrame(() => {
  setBackgroundColor(rgb(50, 40, 60));
  setAmbientLight(0.7, 0.7, 0.8);
  setCamera(-20, -20, 1);
  // Lights are in units of what is drawn into, so this one is in all three
  addPointLight(60, 60, 80, 1, 0.8, 0.3, 0.8);

  beginRenderTarget(badge);
  withMask(() => drawCircle(32, 32, 30), () => {
    drawSprite({ color: red, x: 0, y: 0, w: 64, h: 32, depth: 2 });
    drawSprite({ color: blue, x: 0, y: 16, w: 64, h: 48, depth: 1 });
  });
  drawText("Hi", 16, 24, { scale: 2, layer: 1 });
  endRenderTarget();

  beginRenderTarget(crisp);
  drawSprite({ color: blue, x: 0, y: 0, w: 16, h: 16 });
  drawSprite({ color: red, x: 3, y: 2, w: 7, h: 5 });
  drawSprite({ color: green, x: 8, y: 9, w: 1, h: 4 });
  endRenderTarget();

  beginRenderTarget(map);
  drawSprite({ color: green, x: 0, y: 0, w: 140, h: 100 });
  drawSprite({ color: red, x: 100, y: 60, w: 100, h: 100, opacity: 0.5, layer: 1 });
  drawSprite({ textureId: badge, x: 8, y: 8, w: 64, h: 64, layer: 2 });
  drawText("on top", 60, 90, { screenSpace: true });
  endRenderTarget();

  drawSprite({ textureId: map, x: 0, y: 0, w: 320, h: 240 });
  drawSprite({ textureId: map, x: 360, y: 0, w: 160, h: 120, flipX: true, tint: { r: 0.7, g: 1, b: 1, a: 1 } });
  drawSprite({ textureId: crisp, x: 360, y: 250, w: 96, h: 96 });
  drawSprite({ textureId: badge, x: 560, y: 40, w: 128, h: 128, rotation: 0.4 });
  drawSprite({ textureId: badge, x: 360, y: 160, w: 128, h: 64, tileW: 32, tileH: 32 });
  drawSprite({ textureId: map, x: 500, y: 420, w: 240, h: 150, screenSpace: true, opacity: 0.8 });
});
