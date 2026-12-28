/**
 * One painting that walks, runs, jumps, sits and sniffs. `arcane cut` cut it into layers, and bones bend them while the game
 * runs. Its motions are in fox.ts, and the painting with its bones is in art/.
 *
 *   arcane dev demos/painted-fox/painted-fox.ts
 */
import { createGame, hud } from "../../runtime/game/index.ts";
import { createInputMap, setTouchControls } from "../../runtime/input/index.ts";
import { isKeyDown, isKeyPressed, setCamera } from "../../runtime/rendering/index.ts";
import { drawPuppet, loadPuppet, placePuppet } from "../../runtime/rig/index.ts";
import { drawCircle, drawEllipse, drawLine, drawRectangle, rgb } from "../../runtime/ui/index.ts";
import { moveFox, newFox } from "./fox.ts";

const puppet = loadPuppet("assets/fox.json");
setTouchControls(createInputMap({ left: ["ArrowLeft"], right: ["ArrowRight"], jump: ["ArrowUp"], down: ["ArrowDown"], run: ["Shift"], bones: ["b"] }),
  { directions: { left: "left", right: "right" }, buttons: { jump: "Jump", down: "Crouch", run: "Run", bones: "Bones" } });

const SKY = rgb(236, 201, 160), SUN = rgb(250, 232, 200), HILLS = [rgb(214, 158, 132), rgb(170, 112, 112), rgb(118, 80, 98)], GROUND = rgb(62, 48, 72), GRASS = rgb(88, 66, 88);
const VIEW = 520;
const app = createGame();
let fox = newFox(0);
let camera = 0;
let showsBones = false;

app.onFrame(({ dt, viewport: { width, height } }) => {
  if (isKeyPressed("b")) showsBones = !showsBones;
  const right = Number(isKeyDown("ArrowRight") || isKeyDown("d")) - Number(isKeyDown("ArrowLeft") || isKeyDown("a"));
  const keys = { right, run: isKeyDown("Shift"), jump: isKeyDown("ArrowUp") || isKeyDown("Space"), down: isKeyDown("ArrowDown") || isKeyDown("s") };
  fox = moveFox(fox, keys, Math.min(dt, 0.05));

  const zoom = Math.min(width, height * 1.2) / VIEW;
  const [w, h] = [width / zoom, height / zoom];
  camera += (fox.x + fox.vx * 0.3 - camera) * Math.min(1, dt * 4);
  const [left, top] = [camera - w / 2, -h * 0.72];
  setCamera(left, top, zoom);

  drawRectangle(left, top, w, h, { color: SKY, layer: 0 });
  drawCircle(camera + w * 0.24, -h * 0.5, 46, { color: SUN, layer: 0 });
  HILLS.forEach((color, i) => { // Farther ones move less
    const slow = [0.9, 0.72, 0.45][i], wide = 300 - i * 50;
    const first = Math.floor((left - camera * slow) / wide) - 1;
    for (let k = first; k < first + w / wide + 4; k++) {
      const x = k * wide + camera * slow, size = 1 + 0.35 * Math.sin(k * 2.4 + i * 1.7);
      drawEllipse(x, 30, wide * 0.8, (150 - i * 38) * size, { color, layer: 1 });
    }
  });
  drawRectangle(left, 0, w, h, { color: GROUND, layer: 2 });
  for (let k = Math.floor(left / 38) - 1; k < (left + w) / 38 + 1; k++) { // To see that no foot slides
    const x = k * 38 + 9 * Math.sin(k * 5.1);
    drawLine(x, 3, x + 5 * Math.sin(k * 3), -7 - 5 * Math.sin(k * 1.9) ** 2, { color: GRASS, thickness: 3, layer: 2 });
  }

  const bones = placePuppet(puppet, fox.motion.stance);
  const at = { x: fox.x, y: -fox.up + 4, flipX: fox.faces < 0 };
  drawEllipse(fox.x, 6, 96 - fox.up * 0.2, 7, { color: rgb(30, 22, 40, 90), layer: 3 });
  drawPuppet(puppet, bones, { ...at, layer: 4, opacity: showsBones ? 0.45 : 1 });
  if (showsBones) {
    bones.bones.forEach(({ x, y }, i) => {
      const { parent } = bones.skeleton.bones[i];
      const [px, py] = [at.x + x * fox.faces, at.y + y];
      if (parent >= 0) drawLine(at.x + bones.bones[parent].x * fox.faces, at.y + bones.bones[parent].y, px, py, { color: rgb(255, 255, 255), thickness: 2, layer: 5 });
      drawCircle(px, py, 3.5, { color: rgb(230, 0, 90), layer: 5 });
    });
  }
  hud.text("Arrows: walk, jump, crouch.  Shift: run.  B: bones", 14, 12, { scale: 1 });
});
