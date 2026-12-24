/** Masks: nested, inverted, around everything, with an area on the screen, and together with depth. */
import {
  drawSprite, drawText, getDefaultFont, onFrame, setBackgroundColor, setCamera, uploadRgbaTexture, withMask,
} from "../../../runtime/rendering/index.ts";
import { drawCircle, drawLine, drawRect, rgb } from "../../../runtime/ui/index.ts";

/** The lower left half is there, one pixel of it only half, and one a little less. */
const steps = uploadRgbaTexture("steps", 4, 4, new Uint8Array([
  0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0,
  9, 9, 9, 255, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0,
  9, 9, 9, 255, 9, 9, 9, 255, 0, 0, 0, 0, 0, 0, 0, 0,
  9, 9, 9, 255, 9, 9, 9, 255, 9, 9, 9, 128, 9, 9, 9, 127,
]));
const red = rgb(230, 70, 60), green = rgb(70, 200, 110), blue = rgb(70, 120, 240), white = rgb(240, 240, 240);

/** Stripes of all layers that masks can limit, so that order and limits show. */
function pattern(x: number, y: number): void {
  drawSprite({ color: blue, x, y, w: 160, h: 160 });
  drawSprite({ color: red, x: x + 40, y, w: 40, h: 160, rotation: 0.3, layer: 2 });
  drawCircle(x + 110, y + 60, 40, { color: green, layer: 1 });
  drawText("MASK", x + 10, y + 100, { scale: 4, layer: 3 });
}

onFrame(() => {
  setBackgroundColor(rgb(40, 40, 50));
  setCamera(-20, -20, 1);

  withMask(() => drawCircle(80, 80, 70), () => pattern(0, 0));
  withMask(() => drawSprite({ textureId: steps, x: 200, y: 0, w: 160, h: 160 }), () => pattern(200, 0));
  withMask(() => drawText("Aa", 400, 10, { font: getDefaultFont(), scale: 9 }), () => pattern(400, 0));
  withMask(() => drawCircle(660, 80, 50), () => pattern(580, 0), { invert: true });

  // A mask in a mask, and in it a hole
  withMask(() => drawRect(0, 200, 160, 120, { color: white }), () => {
    withMask(() => drawCircle(80, 200, 100), () => {
      drawSprite({ color: green, x: 0, y: 200, w: 160, h: 160, layer: 1 });
      withMask(() => drawLine(0, 200, 160, 320, { thickness: 24, color: white }), () => pattern(0, 200), { invert: true });
      drawText("over", 20, 210, { scale: 2, layer: 5 });
    });
    drawSprite({ color: red, x: 0, y: 290, w: 160, h: 60 });
  });

  // Two masks that take turns by layer, with draws of no mask between them
  withMask(() => drawRect(200, 200, 100, 160, { color: white }), () => {
    for (const layer of [0, 4]) drawSprite({ color: blue, x: 200, y: 200 + layer * 20, w: 160, h: 60, layer });
  });
  drawSprite({ color: white, x: 190, y: 250, w: 180, h: 20, layer: 1 });
  withMask(() => drawRect(260, 200, 100, 160, { color: white }), () => {
    for (const layer of [2, 6]) drawSprite({ color: green, x: 200, y: 200 + layer * 15, w: 160, h: 40, layer });
  });

  // Depth in a mask: the order of drawing does not matter, and holes show what is behind
  withMask(() => drawCircle(480, 280, 80), () => {
    drawSprite({ color: red, x: 400, y: 200, w: 100, h: 100, depth: 2 });
    drawSprite({ textureId: steps, x: 440, y: 220, w: 100, h: 100, depth: 3 });
    drawSprite({ color: green, x: 420, y: 260, w: 140, h: 60, depth: 1 });
    drawSprite({ color: blue, x: 400, y: 240, w: 160, h: 40, depth: 2.5, opacity: 0.5 });
  });
  drawSprite({ color: white, x: 380, y: 270, w: 200, h: 10, depth: 2.2 });

  // On the screen, with a part of the area in the world
  withMask(() => {
    drawRect(20, 420, 300, 60, { color: white, screenSpace: true });
    drawCircle(400, 450, 60, { color: white });
  }, () => {
    drawRect(0, 400, 800, 120, { color: { ...red, a: 0.6 }, screenSpace: true });
    drawText("Screen space", 40, 440, { scale: 3, screenSpace: true, layer: 1 });
  });
});
