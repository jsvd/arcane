/** Global illumination: emission, occluders, point and spot lights, a sun, with a zoom, materials, a mask, a box in space and the screen. */
import {
  addDirectionalLight, addEmissive, addOccluder, addPointLight, addSpotLight, createMaterial, drawSprite, drawText, enableGlobalIllumination,
  lightSpace, onFrame, setAmbientLight, setBackgroundColor, setCamera, setGIIntensity, withMask,
} from "../../../runtime/rendering/index.ts";
import { drawCircle, drawRect, rgb } from "../../../runtime/ui/index.ts";

enableGlobalIllumination();
setGIIntensity(0.6);
const glowing = createMaterial({ emissive: { name: "all of it", width: 1, height: 1, pixels: new Uint8Array([255, 120, 40, 255]) }, emissiveIntensity: 0.5 });

onFrame(() => {
  setBackgroundColor(rgb(30, 30, 40));
  setAmbientLight(0.25, 0.25, 0.3);
  setCamera(30, 20, 1.25);

  drawSprite({ color: rgb(150, 140, 130), x: 0, y: 0, w: 700, h: 520 });
  const lamps = [[80, 80, 1, 0.5, 0.2], [540, 300, 0.2, 0.6, 1]] as const;
  for (const [x, y, r, g, b] of lamps) {
    addEmissive({ x, y, width: 40, height: 40, r, g, b, intensity: 1.5 });
    drawSprite({ color: { r, g, b, a: 1 }, x, y, w: 40, h: 40, layer: 1, materialId: glowing });
  }
  for (const [x, y, w, h] of [[180, 40, 24, 160], [300, 260, 160, 24], [500, 120, 60, 60]]) {
    addOccluder({ x, y, width: w, height: h });
    drawSprite({ color: rgb(70, 70, 90), x, y, w, h, layer: 1 });
  }
  addPointLight(360, 140, 120, 0.6, 1, 0.6, 1);
  addSpotLight({ x: 200, y: 380, angle: 0, b: 0.8 });
  addDirectionalLight({ angle: 1, intensity: 0.05 });
  withMask(() => drawCircle(420, 420, 40), () => drawSprite({ color: rgb(240, 240, 240), x: 380, y: 380, w: 80, h: 80, layer: 2 }));

  // A floor of one tile, seen from above at an angle, that glows a little under a lamp of its own
  const inSpace = { area: { x0: 896, y0: 768, x1: 960, y1: 832 }, bottom: -8, top: 0 };
  drawSprite({ color: rgb(200, 200, 200), x: 32, y: 400, w: 64, h: 40, layer: 3, inSpace, materialId: glowing });
  lightSpace({
    solids: [], view: { tileW: 64, tileH: 32, tileZ: 32 }, ambient: { r: 0.1, g: 0.1, b: 0.1 }, shadows: "rays",
    lights: [{ x: 964, y: 786, z: 60, radius: 200 }],
  });

  drawRect(20, 520, 260, 60, { color: { r: 0.2, g: 0.2, b: 0.5, a: 0.8 }, screenSpace: true });
  drawText("Not lit", 40, 535, { scale: 3, screenSpace: true, layer: 1 });
});
