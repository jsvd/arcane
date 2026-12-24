/** All post-processing effects, one after the other: three with the parameters that they start with, one with others. */
import {
  addPostProcessEffect, beginRenderTarget, createRenderTarget, drawSprite, drawText, endRenderTarget, onFrame, removeEffect,
  setBackgroundColor, setEffectParam, withMask,
} from "../../../runtime/rendering/index.ts";
import { drawCircle, drawRect, rgb } from "../../../runtime/ui/index.ts";

const target = createRenderTarget(128, 128);
removeEffect(addPostProcessEffect("blur")); // This one is gone
addPostProcessEffect("bloom");
addPostProcessEffect("vignette");
const crt = addPostProcessEffect("crt");
addPostProcessEffect("blur");
setEffectParam(crt, 0, 400, 0.3, 1.2);

onFrame(() => {
  setBackgroundColor(rgb(120, 110, 90));
  // Effects are for the window only
  beginRenderTarget(target);
  drawSprite({ color: rgb(255, 255, 255), x: 16, y: 16, w: 96, h: 96 });
  endRenderTarget();

  for (let i = 0; i < 10; i++) drawSprite({ color: rgb(25 * i, 255 - 25 * i, 200), x: i * 80, y: 40, w: 70, h: 200 });
  withMask(() => drawCircle(200, 400, 120), () => drawSprite({ color: rgb(255, 250, 180), x: 80, y: 280, w: 240, h: 240 }));
  drawSprite({ textureId: target, x: 400, y: 300, w: 200, h: 200 });
  drawRect(600, 420, 160, 120, { color: rgb(255, 80, 80), screenSpace: true });
  drawText("BRIGHT", 420, 60, { scale: 6, screenSpace: true, layer: 1 });
});
