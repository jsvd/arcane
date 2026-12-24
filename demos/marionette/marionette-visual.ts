/**
 * Arrow keys walk, Space attacks, E changes the sword for a torch, B shows the bones.
 * Walk up and down to pass behind and in front of the posts and the other puppet.
 */
import { createGame, hud } from "../../runtime/game/index.ts";
import {
  createAnimation, drawAnimatedSprite, drawMesh, drawSprite, isKeyDown, isKeyPressed, playAnimation,
  updateAnimation, uploadRgbaTexture,
} from "../../runtime/rendering/index.ts";
import { deformMesh } from "../../runtime/rig/index.ts";
import { drawCircle, drawLine, drawRect } from "../../runtime/ui/index.ts";
import { HELD_BEFORE, newPuppet, parts, placementOf, standOf, tools, updatePuppet } from "./marionette.ts";
import type { Puppet } from "./marionette.ts";
import { FLAME, paintFlame, paintSheet, SHEET, TOOLS } from "./paint.ts";

const HORIZON = 330;
const POSTS = [{ x: 330, y: 470 }, { x: 620, y: 470 }];

const sheet = uploadRgbaTexture("marionette", SHEET.width, SHEET.height, paintSheet());
// The flame is an ordinary animation of frames
const flames = uploadRgbaTexture("flame", FLAME.width * FLAME.frames, FLAME.height, paintFlame());
let flame = playAnimation(createAnimation(flames, FLAME.width, FLAME.height, FLAME.frames, 9));

const game = createGame({ name: "marionette", zoom: 1, background: { r: 0.16, g: 0.13, b: 0.22 } });
let hero = newPuppet(230, 520);
let rival = newPuppet(520, 440, { facesLeft: true, holds: "torch" });
let clock = 0;
let showBones = false;

game.state<{ hero: Puppet; rival: Puppet }>({
  get: () => ({ hero, rival }),
  set: (state) => { ({ hero, rival } = state); },
  describe: ({ hero: { x, y, motion, holds } }) => `Puppet at ${x.toFixed(0)}, ${y.toFixed(0)}: ${motion.clip}, with a ${holds}`,
});

/** The feet decide who is in front. The parts of one puppet keep their order between its feet and the next pixel. */
function drawPuppet(puppet: Puppet): void {
  const at = placementOf(puppet);
  const { bones, hand } = standOf(puppet);
  const depth = (order: number) => puppet.y + order / 100;
  drawRect(at.x - 34, at.y - 4, 68, 9, { color: { r: 0, g: 0, b: 0, a: 0.25 }, layer: 0 });
  parts.forEach((mesh, i) => {
    drawMesh(mesh, { textureId: sheet, ...at, vertices: deformMesh(mesh, bones), layer: 1, depth: depth(i) });
  });
  drawMesh(tools[puppet.holds], { textureId: sheet, ...hand, layer: 1, depth: depth(HELD_BEFORE - 0.5) });
  if (puppet.holds === "torch") {
    const reach = TOOLS.torch.w - TOOLS.torch.pivot.x - 6;
    const x = hand.x + Math.cos(hand.rotation) * (hand.flipX ? -reach : reach);
    const y = hand.y + Math.sin(hand.rotation) * (hand.flipX ? -reach : reach);
    drawAnimatedSprite(flame, x - FLAME.width / 2, y - FLAME.height + 8, FLAME.width, FLAME.height, { layer: 1, depth: depth(HELD_BEFORE - 0.4) });
  }
  if (!showBones) return;
  const mirror = at.flipX ? -1 : 1;
  bones.bones.forEach((bone, i) => {
    const { parent } = bones.skeleton.bones[i];
    const point = (b: typeof bone) => [at.x + b.x * mirror, at.y + b.y] as const;
    if (parent >= 0) drawLine(...point(bones.bones[parent]), ...point(bone), { thickness: 2, color: { r: 1, g: 1, b: 0.3, a: 1 }, layer: 3 });
    drawCircle(...point(bone), 3, { color: { r: 1, g: 0.3, b: 0.8, a: 1 }, layer: 3 });
  });
  drawCircle(hand.x, hand.y, 4, { color: { r: 0.3, g: 1, b: 0.5, a: 1 }, layer: 3 });
}

game.onFrame(({ dt }) => {
  if (isKeyPressed("b")) showBones = !showBones;
  const axis = (more: "ArrowRight" | "ArrowDown", less: "ArrowLeft" | "ArrowUp") => Number(isKeyDown(more)) - Number(isKeyDown(less));
  hero = updatePuppet(hero, {
    dx: axis("ArrowRight", "ArrowLeft"), dy: axis("ArrowDown", "ArrowUp"), attack: isKeyPressed("Space"), swap: isKeyPressed("e"),
  }, dt);
  hero = { ...hero, x: Math.max(60, Math.min(740, hero.x)), y: Math.max(HORIZON + 40, Math.min(580, hero.y)) };
  // The rival strikes the air every three seconds
  const strikes = Math.floor((clock + dt) / 3) > Math.floor(clock / 3);
  rival = updatePuppet(rival, { dx: 0, dy: 0, attack: strikes, swap: false }, dt);
  clock += dt;
  flame = updateAnimation(flame, dt);

  drawRect(0, HORIZON, 800, 600 - HORIZON, { color: { r: 0.33, g: 0.27, b: 0.3, a: 1 }, layer: -1 });
  for (const { x, y } of POSTS) {
    drawSprite({ color: { r: 0.45, g: 0.33, b: 0.3, a: 1 }, x: x - 12, y: y - 170, w: 24, h: 170, layer: 1, depth: y });
  }
  drawPuppet(rival);
  drawPuppet(hero);
  hud.text("Arrows: walk  Space: attack  E: swap  B: bones", 10, 10);
});
