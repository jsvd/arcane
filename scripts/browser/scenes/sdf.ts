/** SDF shapes with every fill, between the layers of sprites and shapes, and in a mask. */
import { drawSprite, drawText, onFrame, setBackgroundColor, setCamera, withMask } from "../../../runtime/rendering/index.ts";
import {
  clearSdfEntities, cosinePalette, flushSdfEntities, glow, gradient, outlineFill, sdfBox, sdfCircle, sdfEntity, sdfHeart, sdfHexagon,
  sdfOffset, sdfSmoothUnion, sdfStar, sdfSubtract, solid, solidOutline,
} from "../../../runtime/rendering/sdf.ts";
import type { SdfFill, SdfNode } from "../../../runtime/rendering/sdf.ts";
import { drawCircle, rgb } from "../../../runtime/ui/index.ts";

const ring = sdfSubtract(sdfCircle(40), sdfCircle(20));
const blob = sdfSmoothUnion(12, sdfOffset(sdfCircle(24), { x: -14, y: 0 }), sdfOffset(sdfBox(20, 14), { x: 18, y: 12 }));

/** A shape, and what else sdfEntity() takes. */
type Placed = [shape: SdfNode, fill: SdfFill, more?: object];
const row: Placed[] = [
  [ring, solid("#e05040")],
  [sdfStar(42, 5, 0.45), outlineFill("#ffe070", 3)],
  [sdfHexagon(36), solidOutline("#4070e0", "#ffffff", 4)],
  [blob, gradient("#40c080", "#203080", 45, 1.4)],
  [sdfHeart(36), glow("#ff5080", 12)],
  [sdfCircle(44), cosinePalette([0.5, 0.5, 0.5], [0.5, 0.5, 0.5], [1, 1, 1], [0, 0.33, 0.67])],
];

onFrame(() => {
  setBackgroundColor(rgb(60, 60, 80));
  setCamera(-20, -20, 1);
  clearSdfEntities();
  row.forEach(([shape, fill], i) => {
    sdfEntity({ shape, fill, position: { x: 60 + i * 125, y: 60 } });
    sdfEntity({ shape, fill, position: { x: 60 + i * 125, y: 190 }, rotation: 25, scale: 0.7 + i * 0.12, opacity: 0.8 });
  });
  // Two with one shader, and in the same layer over the sprite and the circle
  drawSprite({ color: rgb(120, 60, 60), x: 0, y: 300, w: 300, h: 80, layer: 2 });
  for (const x of [60, 200]) sdfEntity({ shape: ring, fill: solid("#e0e0e0"), position: { x, y: 340 }, layer: 2 });
  drawCircle(130, 340, 40, { color: rgb(80, 200, 100), layer: 2 });
  drawSprite({ color: rgb(60, 60, 160), x: 0, y: 330, w: 300, h: 16, layer: 3 });
  flushSdfEntities();

  withMask(() => drawCircle(480, 380, 90), () => {
    sdfEntity({ shape: sdfBox(80, 60), fill: gradient("#ffffff", "#c04000", 0, 1), position: { x: 480, y: 380 }, layer: 1 });
    sdfEntity({ shape: ring, fill: solid("#40e0e0"), position: { x: 540, y: 340 }, layer: 2, scale: 2 });
    flushSdfEntities();
    drawText("in a mask", 400, 370, { scale: 2, layer: 3 });
  });
});
