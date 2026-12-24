/**
 * A hall seen from above and in front, drawn with depth and masks. What stands further down is nearer.
 *
 * - Walls and the hero have the y of their feet as depth, so the hero walks behind and in front of
 *   walls and shows through the windows.
 * - Two windows have glass, which is blended over what is behind.
 * - A mask cuts a hole into the walls in front of the hero.
 * - A well shows another place: a mask, with a second one inside it.
 */
import { drawSprite, withMask, type MaterialId, type TextureId } from "../../runtime/rendering/index.ts";
import { drawCircle, drawEllipse, rgb } from "../../runtime/ui/index.ts";
import { WALL_SIZE, WINDOW } from "./stone-wall.ts";

export type HallWall = { textureId: TextureId; windowsId: TextureId; materialId: MaterialId };

/** Everything that stands in the hall is on this layer. Only the depth orders it. */
const STANDING = 0;
const HERO = { w: 20, h: 44 };

/** Places of the walls in a view of this size: the left edge and the y of the feet. */
export function hallWalls(width: number, height: number): { x: number; feet: number; glass: boolean }[] {
  const middle = width / 2 - WALL_SIZE;
  return [0.45, 0.7, 0.95].flatMap((part, row) => [0, 1].map((column) => ({
    x: middle + column * WALL_SIZE + (row - 1) * 150, feet: Math.round(height * part), glass: row === 1 && column === 1,
  })));
}

/** `feet` is the middle of the hero at the bottom. `time` is in seconds. */
export function drawHall(
  wall: HallWall, feet: { x: number; y: number }, view: { width: number; height: number }, cutaway: boolean, time: number,
): void {
  for (let y = 0; y < view.height; y += WALL_SIZE) {
    for (let x = 0; x < view.width; x += WALL_SIZE) {
      drawSprite({ textureId: wall.textureId, x, y, w: WALL_SIZE, h: WALL_SIZE, tint: rgb(143, 148, 164), layer: STANDING - 2 });
    }
  }
  drawWell(110, view.height * 0.55, time);

  const { w, h } = HERO;
  drawSprite({ color: rgb(230, 190, 70), x: feet.x - w / 2, y: feet.y - h + 14, w, h: h - 14, layer: STANDING, depth: feet.y });
  drawSprite({ color: rgb(240, 215, 180), x: feet.x - 7, y: feet.y - h, w: 14, h: 14, layer: STANDING, depth: feet.y });

  const walls = hallWalls(view.width, view.height);
  const inFront = walls.filter((each) => each.feet > feet.y);
  for (const each of walls) if (!inFront.includes(each)) drawWall(wall, each);
  const drawFront = () => { for (const each of inFront) drawWall(wall, each); };
  if (cutaway) withMask(() => drawCircle(feet.x, feet.y - h / 2, 46), drawFront, { invert: true });
  else drawFront();
}

function drawWall(wall: HallWall, { x, feet, glass }: { x: number; feet: number; glass: boolean }): void {
  const y = feet - WALL_SIZE;
  drawSprite({
    textureId: wall.windowsId, materialId: wall.materialId, x, y, w: WALL_SIZE, h: WALL_SIZE, layer: STANDING, depth: feet,
  });
  if (!glass) return;
  for (const [offset, color] of [[0, rgb(210, 60, 60)], [64, rgb(60, 110, 230)]] as const) {
    // Behind its own wall, which hides the corners. An opacity below 1 makes it translucent.
    drawSprite({ color, x: x + WINDOW.x + offset, y: y + WINDOW.y, w: WINDOW.w, h: WINDOW.h, layer: STANDING, depth: feet - 1, opacity: 0.45 });
  }
}

function drawWell(x: number, y: number, time: number): void {
  const [rx, ry] = [70, 44];
  withMask(() => drawEllipse(x, y, rx, ry), () => {
    drawSprite({ color: rgb(18, 24, 60), x: x - rx, y: y - ry, w: 2 * rx, h: 2 * ry, layer: STANDING - 1 });
    for (let i = 0; i < 40; i++) {
      const across = (i * 53 + time * (6 + i % 5)) % (2 * rx);
      drawSprite({ color: rgb(220, 230, 255), x: x - rx + across, y: y - ry + (i * 37) % (2 * ry), w: 2, h: 2, layer: STANDING - 1 });
    }
    // The second mask is a disc without its middle, and the first one still cuts it off at the edge
    const moon = x - rx + (time * 14) % (2 * rx);
    withMask(() => drawCircle(moon + 8, y - 6, 16), () => {
      drawCircle(moon, y, 18, { color: rgb(253, 248, 229), layer: STANDING - 1 });
    }, { invert: true });
  });
}
