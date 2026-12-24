/**
 * Arrow keys walk, Space attacks, H shows the pivot, the hand and the collision boxes.
 */
import { createGame, hud } from "../../runtime/game/index.ts";
import { isKeyDown, isKeyPressed, loadAtlasFromDef, placeSprite } from "../../runtime/rendering/index.ts";
import { drawCircle, drawRect } from "../../runtime/ui/index.ts";
import { poseOf, SCALE, sheet, strikes, updateHero } from "./knight.ts";
import type { Hero } from "./knight.ts";

const GROUND = 420;
const DUMMY = { x: 560, y: GROUND - 120, w: 40, h: 120 };

const atlas = loadAtlasFromDef(sheet, { basePath: "assets/built/" });
const game = createGame({ name: "knight", zoom: 1 });
let hero: Hero = { x: 300, y: GROUND, facesLeft: false, action: "idle", time: 0 };
let showShapes = false;

game.state<{ hero: Hero }>({
  get: () => ({ hero }),
  set: (state) => { hero = state.hero; },
  describe: ({ hero: { x, action, facesLeft } }) => `Knight at ${x.toFixed(0)}, ${action}, facing ${facesLeft ? "left" : "right"}`,
});

game.onFrame(({ dt }) => {
  if (isKeyPressed("h")) showShapes = !showShapes;
  const move = Number(isKeyDown("ArrowRight")) - Number(isKeyDown("ArrowLeft"));
  hero = updateHero(hero, { move, attack: isKeyPressed("Space") }, dt);
  const pose = poseOf(hero);

  drawRect(0, GROUND, 800, 180, { color: { r: 0.25, g: 0.3, b: 0.25, a: 1 }, layer: 0 });
  const hit = strikes(hero, DUMMY);
  const color = hit ? { r: 1, g: 0.4, b: 0.3, a: 1 } : { r: 0.5, g: 0.4, b: 0.3, a: 1 };
  drawRect(DUMMY.x, DUMMY.y, DUMMY.w, DUMMY.h, { color, layer: 0 });
  atlas.draw(hero.action, { ...pose, layer: 1 });

  if (showShapes) {
    const { points, shapes } = placeSprite(sheet, hero.action, pose);
    for (const shape of Object.values(shapes)) {
      if ("w" in shape) drawRect(shape.x, shape.y, shape.w, shape.h, { color: { r: 0.3, g: 1, b: 0.4, a: 0.3 }, layer: 2 });
    }
    drawCircle(points.hand.x, points.hand.y, SCALE / 2, { color: { r: 1, g: 1, b: 0, a: 1 }, layer: 3 });
    drawCircle(hero.x, hero.y, SCALE / 2, { color: { r: 1, g: 0, b: 1, a: 1 }, layer: 3 });
  }
  hud.text("Arrows: walk  Space: attack  H: boxes", 10, 10);
});
