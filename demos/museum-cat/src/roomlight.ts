/** The light of a whole room, on and off: warm where it burns, and much darker than the night outside where it does not. */
import { spaceToPixels } from "../../../runtime/spatial/index.ts";
import { drawPolygon, rgb, withAlpha } from "../../../runtime/ui/index.ts";
import { T, VIEW } from "./config.ts";
import { lampSpot } from "./level.ts";
import type { Level, Point } from "./level.ts";
import { relight } from "./relight.ts";
import type { Lamp } from "./relight.ts";
import type { State } from "./state.ts";

/** How much brighter than at night the room gets under its lamp. */
const GAIN = [3.7, 2.7, 1.4] as const;
const GLOOM = rgb(6, 6, 24);
/** Height of the walls behind a room, in units. */
const WALL = 2 * T;

/** How bright each light of the level is drawn, from 0 to 1. It follows the switch in a quarter of a second. */
export type Brightness = Map<string, number>;

export function updateBrightness(bright: Brightness, level: Level, { lights }: State, dt: number): void {
  level.lights.forEach(({ id }, i) => {
    const wanted = lights[i] ? 1 : 0, now = bright.get(id) ?? wanted;
    bright.set(id, now + Math.max(-dt * 5, Math.min(dt * 5, wanted - now)));
  });
}

/** How light it is at a point: 1 under a light that burns, -1 in a room without, 0 in the rest of the museum. */
export function roomLightAt(bright: Brightness, level: Level, { x, y }: Point): number {
  const light = level.lights.find(({ area }) => x >= area.x0 && x <= area.x1 && y >= area.y0 && y <= area.y1);
  return light ? 2 * (bright.get(light.id) ?? 1) - 1 : 0;
}

type Outline = [number, number][];
/** The floor of a room with the walls behind it. */
function outlineOf({ data: { map } }: Level, { x0, y0, x1, y1 }: Level["lights"][number]["area"]): Outline {
  const at = (x: number, y: number, z = 0): [number, number] => { const p = spaceToPixels(x, y, z, VIEW); return [p.x, p.y]; };
  const north = y0 === T && map[0][x0 / T] === "#", west = x0 === T && map[y0 / T]?.[0] === "#";
  return [
    at(x1, y1), at(x0, y1), ...(west ? [at(x0, y1, WALL)] : []), at(x0, y0, north || west ? WALL : 0),
    // Where only one of the two walls is behind it, the outline comes down to the corner of the floor.
    ...(west && !north ? [at(x0, y0)] : []), ...(north ? [at(x1, y0, WALL)] : []), at(x1, y0),
  ];
}

export function drawRoomLights(bright: Brightness, level: Level, gloom: number, layer: number): void {
  level.lights.forEach((light) => {
    const on = bright.get(light.id) ?? 1;
    if (on < 1) drawPolygon(outlineOf(level, light.area), { color: withAlpha(GLOOM, 0.76 * (1 - on)), layer: gloom });
    if (on <= 0) return;
    const { x0, y0, x1, y1 } = light.area;
    const from = lampSpot(light) ?? { x: (x0 + x1) / 2, y: (y0 + y1) / 2 };
    // Where a wall ends the room, the light does not end before it.
    const within = { x0: x0 === T ? -T : x0, y0: y0 === T ? -T : y0, x1: x1 + (level.data.map[0].length * T - x1 <= T ? T : 0), y1: y1 + (level.data.map.length * T - y1 <= T ? T : 0) };
    const lamp: Lamp = { ...from, z: 104, reach: 9 * T, gain: GAIN, near: 0.9, far: 0.4, fill: 0.42, within };
    relight(level.data.id, lamp, on, layer);
  });
}
