/** Lights with a direction: a sun and lamps with a cone, on flat sprites and on relief, over more than a few lamps. */
import {
  addDirectionalLight, addPointLight, addSpotLight, createMaterial, drawSprite, onFrame, setAmbientLight, setBackgroundColor, setCamera,
} from "../../../runtime/rendering/index.ts";
import { rgb } from "../../../runtime/ui/index.ts";

const SIZE = 16;
/** A dome: its red goes up to the right, its green up to the top. */
const pixels = new Uint8Array(Array.from({ length: SIZE * SIZE }, (_, i) => {
  const [x, y] = [(i % SIZE + 0.5) / SIZE * 2 - 1, (Math.floor(i / SIZE) + 0.5) / SIZE * 2 - 1];
  return [x, -y, Math.sqrt(Math.max(1 - x * x - y * y, 0))].map((value) => Math.round(value * 127 + 128)).concat(255);
}).flat());
const bumpy = createMaterial({ normal: { name: "dome", width: SIZE, height: SIZE, pixels } });

onFrame(() => {
  setBackgroundColor(rgb(20, 20, 30));
  setAmbientLight(0.05, 0.05, 0.1);
  setCamera(-20, -20, 1);
  // From the upper left
  addDirectionalLight({ angle: Math.PI / 4, r: 1, g: 0.9, b: 0.7, intensity: 0.25 });
  addSpotLight({ x: 20, y: 160, angle: 0, spread: 0.4, range: 400, r: 0.4, g: 0.7, b: 1 });
  addSpotLight({ x: 640, y: 40, angle: 2.2, range: 450, g: 0.5, b: 0.3 });
  // A wide one is a point light
  addSpotLight({ x: 660, y: 440, angle: 1, spread: Math.PI, range: 90 });
  for (let i = 0; i < 11; i++) addPointLight(30 + i * 50, 520, 40, 1, 0.5 + i * 0.05, 0.3, 0.8);

  drawSprite({ color: rgb(200, 200, 200), x: 0, y: 0, w: 740, h: 540 });
  for (let i = 0; i < 6; i++) {
    const place = { color: rgb(200, 200, 200), materialId: bumpy, x: 40 + i * 112, w: 80, h: 80, layer: 1 };
    drawSprite({ ...place, y: 16, rotation: i * 0.5 });
    drawSprite({ ...place, y: 128, flipX: i % 2 === 1 });
    drawSprite({ ...place, y: 256 });
  }
  drawSprite({ color: rgb(200, 200, 200), x: 40, y: 380, w: 80, h: 80, screenSpace: true });
});
