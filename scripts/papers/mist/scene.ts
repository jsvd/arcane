/**
 * The ground floor of the gatehouse, with a hero that can be walked freely. Everything here is drawn by the engine.
 * The rules of the real game are not used: its figures step from tile to tile, and here they have to move smoothly.
 */
import { drawFigure } from "../../../demos/two-storey-encounter/art.ts";
import type { Figure } from "../../../demos/two-storey-encounter/art.ts";
import { gatehouse } from "../../../demos/two-storey-encounter/level.ts";
import { drawBox } from "../../../demos/two-storey-ruin/box-sprites.ts";
import { RUIN_VIEW as VIEW } from "../../../demos/two-storey-ruin/ruin.ts";
import { lightSpace, setBackgroundColor, setCamera } from "../../../runtime/rendering/index.ts";
import type { SpaceLight } from "../../../runtime/rendering/index.ts";
import { drawOrder, pixelsToSpace, spaceToPixels, tileArea, tileParts } from "../../../runtime/spatial/index.ts";
import type { Box } from "../../../runtime/spatial/index.ts";
import { rgb } from "../../../runtime/ui/index.ts";

/** Units of space along each side of the floor. */
export const FLOOR = 320;
/** What has to fit on the screen, in the pixels of the art. */
export const PICTURE = { x: -162, y: -64, w: 324, h: 220 };

export type Point = { x: number; y: number };
/** Something that moves through the mist. `push` from 0 to 1 says how much of the air it takes along. */
export type Body = Point & { vx: number; vy: number; radius: number; push: number };
/**
 * A picture that can hide mist: the middle of its lower edge, the size of its dots, and x + y of the place where it
 * stands. The mist needs its pixels to see through the gaps.
 */
export type Cover = { image: string; x: number; y: number; dot: number; along: number };

const isSeen = (id: string) => id !== "upper" && id !== "east-wall";
/** Without the floor upstairs and the wall in front. Both still keep the light off. */
const SEEN = gatehouse.space.solids.filter(({ id }) => isSeen(id));
const GATE = tileArea(gatehouse.places.gate.gx, gatehouse.places.gate.gy);
const POSTS: Box[] = [GATE.x0 - 8, GATE.x1].map((x0) => ({ area: { x0, y0: FLOOR, x1: x0 + 8, y1: FLOOR + 8 }, bottom: -16, top: 144 }));
const BARS: Box = { area: { x0: GATE.x0, y0: FLOOR, x1: GATE.x1, y1: FLOOR + 8 }, bottom: 0, top: 128 };
const BARS_COVER: Cover = {
  image: "box 64 8 128 true", dot: 1, along: 1e5,
  x: (spaceToPixels(GATE.x0, FLOOR + 8, 0, VIEW).x + spaceToPixels(GATE.x1, FLOOR, 0, VIEW).x) / 2, y: spaceToPixels(GATE.x1, FLOOR + 8, 0, VIEW).y,
};

/** What stands on the floor: air and people go around it. */
export const WALLS: readonly Box[] = SEEN.filter(({ top }) => top > 0).map(({ area, bottom, top }) => ({ area, bottom, top }));
/** What hides mist that is behind it. The floor itself is not in the list. */
export const BLOCKS: readonly Box[] = [...WALLS, ...POSTS];

/** One lamp hangs above the broken terrace and shines through it. The other is behind the low wall. */
const LAMPS: readonly SpaceLight[] = [
  { x: 262, y: 226, z: 330, radius: 620, r: 1, g: 0.72, b: 0.42, intensity: 17 },
  { x: 60, y: 120, z: 84, radius: 420, r: 0.42, g: 0.72, b: 1, intensity: 1.5 },
];
const AMBIENT = { r: 0.13, g: 0.14, b: 0.21 };
/** Darker than in the game, so that mist stands out from the floor. */
const [STONE, DARKER, IRON] = [rgb(132, 137, 147), rgb(126, 131, 141), rgb(233, 212, 162)];

const SPEED = 112;
/** Of a figure for the walls, and of the air that it takes along. */
const RADIUS = 14, AIR = 21;
/** Where the hero walks until someone takes over, and where the guard always walks. */
const STROLL: readonly Point[] = [{ x: 96, y: 288 }, { x: 288, y: 288 }, { x: 200, y: 200 }, { x: 200, y: 96 }, { x: 288, y: 112 }, { x: 232, y: 232 }, { x: 96, y: 228 }, { x: 40, y: 160 }];
const PATROL: readonly Point[] = [{ x: 60, y: 210 }, { x: 60, y: 96 }, { x: 100, y: 96 }, { x: 100, y: 210 }];

type Walker = Body & { next: number; body: number };
const walker = ({ x, y }: Point, body: number): Walker => ({ x, y, vx: 0, vy: 0, radius: AIR, push: 1, next: 1, body });

/** Out of all walls and on the floor. */
export function keepOut({ x, y }: Point, radius: number): Point {
  for (const { area } of WALLS) {
    const near = { x: Math.min(Math.max(x, area.x0), area.x1), y: Math.min(Math.max(y, area.y0), area.y1) };
    const [dx, dy] = [x - near.x, y - near.y];
    const distance = Math.hypot(dx, dy);
    if (distance >= radius || distance === 0) continue;
    x = near.x + dx / distance * radius;
    y = near.y + dy / distance * radius;
  }
  const inside = (at: number) => Math.min(Math.max(at, radius), FLOOR - radius);
  return { x: inside(x), y: inside(y) };
}

export function createScene() {
  const hero = walker(STROLL[0], 96), guard = walker(PATROL[0], 104);
  const bat: Body = { x: 0, y: 0, vx: 0, vy: 0, radius: 13, push: 0.55 };
  let time = 0;
  /** Null while the hero strolls alone. */
  let goal: Point | null = null;
  let steered: Point = { x: 0, y: 0 };
  let playing = false;

  /** Walk towards a point. The speed is that of the real movement, so a wall makes it 0. */
  const walk = (who: Walker, to: Point | null, speed: number, dt: number) => {
    const [dx, dy] = to ? [to.x - who.x, to.y - who.y] : [0, 0];
    const left = Math.hypot(dx, dy), step = Math.min(speed * dt, left);
    const at = left > 0.5 ? keepOut({ x: who.x + dx / left * step, y: who.y + dy / left * step }, RADIUS) : { x: who.x, y: who.y };
    Object.assign(who, { vx: (at.x - who.x) / dt, vy: (at.y - who.y) / dt, ...at });
    return left < 6;
  };
  const patrol = (who: Walker, way: readonly Point[], speed: number, dt: number) => {
    if (walk(who, way[who.next], speed, dt)) who.next = (who.next + 1) % way.length;
  };

  return {
    hero,
    get bodies(): Body[] { return [hero, guard, bat]; },
    /** Walk to a pixel of the art. Null stops. */
    goTo(pixel: Point | null) {
      playing = true;
      goal = pixel && pixelsToSpace(pixel.x, pixel.y, 0, VIEW);
    },
    /** Walk in a direction of the screen. */
    steer({ x, y }: Point) {
      if (x || y) playing = true;
      // Right on the screen is east and north, down is east and south, twice as far for each pixel
      steered = { x: x + 2 * y, y: 2 * y - x };
    },
    get playing() { return playing; },
    step(dt: number) {
      time += dt;
      const steering = steered.x || steered.y ? { x: hero.x + steered.x * 50, y: hero.y + steered.y * 50 } : null;
      if (playing) walk(hero, steering ?? goal, SPEED, dt);
      else patrol(hero, STROLL, SPEED, dt);
      patrol(guard, PATROL, 62, dt);
      const at = { x: 236 + 58 * Math.cos(time * 1.1), y: 150 + 74 * Math.sin(time * 0.83) };
      Object.assign(bat, time > dt ? { vx: (at.x - bat.x) / dt, vy: (at.y - bat.y) / dt } : {}, at);
    },
    /** Draw with the engine. Returns the pictures that can hide mist. */
    draw(camera: Point & { zoom: number }): Cover[] {
      setBackgroundColor({ r: 0.075, g: 0.085, b: 0.125 });
      setCamera(camera.x, camera.y, camera.zoom, { disableRounding: true });
      const covers: Cover[] = [BARS_COVER];
      const pieces: (Box & { draw: (depth: number) => void })[] = [];
      const add = (box: Box, tint = STONE, gaps = false) => pieces.push({ ...box, draw: (depth) => drawBox(box, { tint, layer: 0, depth, gaps }) });
      const stand = (box: Box, figures: [name: Figure, dx: number, dy: number][]) => {
        const middle = { x: (box.area.x0 + box.area.x1) / 2, y: (box.area.y0 + box.area.y1) / 2 };
        const { x, y } = spaceToPixels(middle.x, middle.y, box.bottom, VIEW);
        for (const [name, dx, dy] of figures) covers.push({ image: `gatehouse ${name}`, dot: 2, x: x + dx, y: y + 3 + dy, along: middle.x + middle.y });
        pieces.push({ ...box, draw: (depth) => figures.forEach(([name, dx, dy]) => drawFigure(name, x + dx, y + 3 + dy, { layer: 0, depth, inSpace: { ...box, upright: true } })) });
      };
      const boxOf = ({ x, y }: Point, half: number, bottom: number, top: number): Box => ({ area: { x0: x - half, y0: y - half, x1: x + half, y1: y + half }, bottom, top });

      for (const part of SEEN.flatMap(tileParts)) add(part, (part.area.x0 + part.area.y0) / 64 % 2 ? DARKER : STONE);
      for (const post of POSTS) add(post);
      add(BARS, IRON, true);
      const heroBox = boxOf(hero, 14, 0, hero.body), guardBox = boxOf(guard, 14, 0, guard.body);
      const batBox = boxOf(bat, 12, 40 + 5 * Math.sin(time * 9), 64);
      stand(heroBox, [["hero", 0, 0], ["sword", 13, -14]]);
      stand(guardBox, [["guard", 0, 0]]);
      stand(batBox, [["bat", 0, 0]]);
      drawOrder(pieces, VIEW).forEach((depth, i) => pieces[i].draw(depth));

      const casters = [["hero", heroBox], ["guard", guardBox], ["bat", batBox]] as const;
      lightSpace({ solids: [...gatehouse.space.solids, ...casters.map(([id, box]) => ({ id, ...box }))], view: VIEW, lights: LAMPS, ambient: AMBIENT, shadows: "rays" });
      return covers;
    },
  };
}
export type Scene = ReturnType<typeof createScene>;
