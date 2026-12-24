/**
 * Pictures for scripts/check-character.mjs: a character of two bones behind a wall with two openings, in the light of a
 * lamp that moves. The held keys "1", "2" and "3" choose the time.
 */
import { registerAgent } from "../../runtime/agent/index.ts";
import {
  addPointLight, createMaterial, drawMesh, drawSprite, isKeyDown, onFrame, setAmbientLight, setBackgroundColor, setCamera,
  uploadRgbaTexture, withMask,
} from "../../runtime/rendering/index.ts";
import { compileClip, compileMesh, compileSkeleton, deformMesh, placeBones, samplePose } from "../../runtime/rig/index.ts";
import { drawCircle, drawRect, rgb } from "../../runtime/ui/index.ts";

const skeleton = compileSkeleton({
  id: "guard",
  bones: [{ id: "body", x: 0, y: 0 }, { id: "arm", parent: "body", x: 0, y: -100 }],
});
/** A rectangle that hangs on one bone. */
const limb = (bone: string, x: number, y: number, w: number, h: number) => compileMesh({
  id: bone,
  positions: [[x, y], [x + w, y], [x, y + h], [x + w, y + h]],
  uvs: [[0, 0], [1, 0], [0, 1], [1, 1]],
  triangles: [[0, 1, 2], [2, 1, 3]],
  weights: Array.from({ length: 4 }, () => ({ [bone]: 1 })),
}, { skeleton });
const body = limb("body", -24, -120, 48, 120);
const arm = limb("arm", 0, -110, 110, 20);
const wave = compileClip({ id: "wave", duration: 1, bones: { arm: { rotation: [[0, 0.9], [1, -1.2]] } } }, skeleton);

const paint = (name: string, r: number, g: number, b: number) => uploadRgbaTexture(name, 1, 1, new Uint8Array([r, g, b, 255]));
const cloth = paint("cloth", 90, 200, 120);
const brass = paint("brass", 240, 200, 80);
/** Leans to the right of the picture and up, so it shows whether relief turns with the arm. */
const relief = createMaterial({ normal: { name: "lean", width: 1, height: 1, pixels: new Uint8Array([204, 166, 217, 255]) } });

let time = 0;
registerAgent({ name: "character-window", probes: { time: () => time } });
onFrame(() => {
  time = ["1", "2", "3"].findIndex((key) => isKeyDown(key)) / 2;
  setBackgroundColor(rgb(0, 0, 0));
  setCamera(0, 0, 1);
  if (time < 0) return;
  setAmbientLight(0.2, 0.2, 0.2);
  addPointLight(280 + 240 * time, 260, 420, 1, 0.8, 0.6, 0.7);

  const bones = placeBones(skeleton, samplePose(wave, time));
  const at = { materialId: relief, x: 340 + 100 * time, y: 440 };
  // The wall is drawn first and is still in front, because of its depth
  withMask(() => {
    drawCircle(400, 340, 70);
    drawRect(500, 280, 60, 120);
  }, () => drawSprite({ color: rgb(150, 160, 170), x: 240, y: 240, w: 380, h: 220, depth: 3 }), { invert: true });
  drawMesh(arm, { ...at, textureId: brass, vertices: deformMesh(arm, bones), depth: 2 });
  drawMesh(body, { ...at, textureId: cloth, vertices: deformMesh(body, bones), depth: 1 });
});
