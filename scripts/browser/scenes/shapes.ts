/** The edges of shapes: at an angle, thin, half-transparent, side by side, zoomed, in masks and in a render target.
 * check-browser.mjs also looks at the first row pixel by pixel. */
import {
  beginRenderTarget, createRenderTarget, drawSprite, endRenderTarget, onFrame, setBackgroundColor, setCamera, withMask,
} from "../../../runtime/rendering/index.ts";
import {
  drawArc, drawCapsule, drawCircle, drawEllipse, drawLine, drawPolygon, drawRectangle, drawRing, drawSector, drawTriangle, rgb,
} from "../../../runtime/ui/index.ts";

const target = createRenderTarget(100, 100);
const white = rgb(255, 255, 255), red = rgb(230, 70, 60), green = rgb(70, 200, 110);
const half = { ...white, a: 0.5 };

onFrame(() => {
  setBackgroundColor(rgb(0, 0, 0));
  setCamera(0, 0, 4);

  // Two halves of a disc for each opacity, a line, a triangle and a rectangle, at places that the check knows
  const screenSpace = true;
  for (const [x, color] of [[60, white], [180, half]] as const) {
    drawSector(x, 60, 50, 0.3, 0.3 + Math.PI, { color, screenSpace });
    drawSector(x, 60, 50, 0.3 + Math.PI, 0.3 + Math.PI * 2, { color, screenSpace });
  }
  drawLine(260, 20, 380, 100, { color: half, thickness: 20, screenSpace });
  drawTriangle(420, 10, 520, 30, 440, 110, { color: white, screenSpace });
  drawRectangle(560, 10, 80, 100, { color: white, screenSpace });

  // In the world, four times as large
  drawCircle(20, 50, 15, { color: red });
  drawRing(55, 50, 10, 15, { color: { ...green, a: 0.5 } });
  drawArc(90, 50, 12, -2, 1.5, { color: { ...white, a: 0.5 }, thickness: 4 });
  drawEllipse(125, 50, 15, 8, { color: red });
  drawCapsule(150, 42, 185, 58, 6, { color: half });
  drawPolygon([[10, 75], [40, 80], [28, 90], [38, 105], [12, 100], [20, 88]], { color: green });
  for (let i = 0; i < 6; i++) drawLine(50, 75 + i * 5, 90, 78 + i * 6, { color: white, thickness: 0.1 + i * 0.2 });

  // Between sprites, and with a mask around them
  drawSprite({ color: rgb(60, 70, 160), x: 100, y: 72, w: 40, h: 40 });
  drawCircle(120, 92, 24, { color: { ...red, a: 0.6 }, layer: 1 });
  drawSprite({ color: rgb(60, 160, 170), x: 110, y: 82, w: 20, h: 20, layer: 2 });
  withMask(() => drawRectangle(100, 72, 20, 40), () => drawCircle(120, 92, 12, { color: white, layer: 3 }));

  // Lines alone, which need no layer, and then a curve of lines that touch. Nothing else is drawn with either of them
  drawSprite({ color: rgb(40, 40, 80), x: 10, y: 115, w: 180, h: 30, layer: 4 });
  for (let i = 0; i < 12; i++) drawLine(14 + i * 7, 118, 22 + i * 5, 142, { color: i % 2 ? half : white, thickness: 0.1 + i * 0.15, layer: 5 });
  drawCircle(100, 130, 6, { color: { ...red, a: 0.6 }, layer: 5 });
  drawSprite({ color: rgb(60, 70, 160), x: 110, y: 117, w: 78, h: 26, layer: 6 });
  const curve = (i: number) => [115 + i * 3, 130 + Math.sin(i / 3) * 9] as const;
  for (let i = 0; i < 23; i++) drawLine(...curve(i), ...curve(i + 1), { color: half, thickness: 4, layer: 7 });

  beginRenderTarget(target);
  drawCircle(50, 50, 45, { color: { ...green, a: 0.7 } });
  drawTriangle(50, 10, 85, 80, 15, 70, { color: red });
  endRenderTarget();
  drawSprite({ textureId: target, x: 150, y: 75, w: 25, h: 25 });
});
