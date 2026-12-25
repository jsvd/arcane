/** Draws the museum: the painted room, the light of the lamps, and everything that stands in it, nearest last. */
import { drawSprite, uploadRgbaTexture, withMask } from "../../../runtime/rendering/index.ts";
import type { World } from "../../../runtime/sim/index.ts";
import { cutaway, drawOrder, spaceToPixels } from "../../../runtime/spatial/index.ts";
import type { Box } from "../../../runtime/spatial/index.ts";
import { drawPolygon, rgb } from "../../../runtime/ui/index.ts";
import type { Color } from "../../../runtime/ui/index.ts";
import type { Bounds } from "./camera.ts";
import { CAT, GUARD, T, VASE, VIEW } from "./config.ts";
import { drawDust } from "./dust.ts";
import { drawBits, drawPuffs, drawRings } from "./effects.ts";
import type { Effects } from "./effects.ts";
import { catPicture, dogPicture, drawEyes, guardPicture } from "./figures.ts";
import { RES } from "./frames.ts";
import { drawBubble, drawDogBubble, drawEars, drawLoudness, drawMarkers, isLoud } from "./signs.ts";
import { drawGuardLight, drawHalo, drawLamplight, drawLantern, lampOn } from "./lamplight.ts";
import { FLOOR, levelOf } from "./level.ts";
import type { Area, Level, Point } from "./level.ts";
import { lampsOf } from "./levels/lamps.ts";
import { drawFrame, frameOf } from "./pictures.ts";
import { drawRoomLights, roomLightAt, updateBrightness } from "./roomlight.ts";
import type { Brightness } from "./roomlight.ts";
import { castBy, castsAt, CAT_SHAPE, drawCast, MAN } from "./shadows.ts";
import { onCushion, restOf } from "./cat.ts";
import { topAt } from "./footing.ts";
import { distance } from "./state.ts";
import type { Cat, Guard, State, Vase } from "./state.ts";

const LAYER = { room: -4, gloom: -3, lamps: -2, shade: 0, light: 1, floor: 2, things: 3, glow: 4, signs: 6 } as const;

/** What the picture remembers between frames. None of it matters to the rules. */
export type Stage = {
  effects: Effects;
  /** Way that each guard and dog has walked, for the legs, and how bright each figure is drawn. */
  walked: Map<string, number>;
  bright: Map<string, number>;
  /** How far each thing in front of the cat has faded, from 1 down. */
  faded: Map<string, number>;
  rooms: Brightness;
  time: number;
};

export const roomBounds = (level: Level): Bounds => {
  const [, , , w, h, left, top] = frameOf(`room.${level.data.id}`);
  const { x, y } = spaceToPixels(0, 0, 0, VIEW);
  return { x0: x + left, y0: y + top, x1: x + left + w / RES, y1: y + top + h / RES };
};

// --- Light on figures ---

/** The room where no lamp shines. It is painted a little brighter, for the list of rooms and for the lamps to have something to light. */
const DUSK: Color = rgb(206, 208, 226);
const NIGHT: Color = rgb(142, 156, 208);
const LIT: Color = { r: 1.12, g: 1.04, b: 0.88, a: 1 };
const tints = Array.from({ length: 33 }, (_, i): Color => {
  const t = i / 32;
  return { r: NIGHT.r + (LIT.r - NIGHT.r) * t, g: NIGHT.g + (LIT.g - NIGHT.g) * t, b: NIGHT.b + (LIT.b - NIGHT.b) * t, a: 1 };
});

/** The color of something at a place: blue in the dark, warm under a lamp or in the light of a guard. */
function tintAt(stage: Stage, id: string, level: Level, guards: readonly Guard[], at: Point, half: number, dt: number, z = 0): Color {
  let light = 0;
  for (const lamp of lampsOf(level.data)) light = Math.max(light, 0.8 * Math.min(1, Math.max(0, (lamp.radius - distance(at, lamp)) / (0.4 * T))));
  for (const guard of guards) if (guard.id !== id) light = Math.max(light, lampOn(level, guard, at, half, z));
  const room = roomLightAt(stage.rooms, level, at);
  light = Math.max(light, 0.62 * room);
  const before = stage.bright.get(id) ?? light;
  const now = before + (light - before) * Math.min(1, dt * 12);
  stage.bright.set(id, now);
  const tint = tints[Math.round(now * 32)];
  // In a room without light, whatever no lantern falls on is hardly there.
  const gloom = Math.max(0, -room) * 0.5 * (1 - now);
  return gloom === 0 ? tint : { r: tint.r * (1 - gloom), g: tint.g * (1 - gloom), b: tint.b * (1 - gloom * 0.7), a: 1 };
}

// --- Figures ---

const bodyOf = ({ x, y }: Point, half: number, bottom: number, height: number): Box =>
  ({ area: { x0: x - half, y0: y - half, x1: x + half, y1: y + half }, bottom, top: bottom + height });

let blot: number | null = null;
/** A soft shadow under a figure. On top of a thing it needs the depth of the figure, to be over the thing. */
function drawShadow(at: Point, size: number, strength: number, z = 0, depth?: number): void {
  blot ??= uploadRgbaTexture("blot", 64, 64, Uint8Array.from({ length: 64 * 64 * 4 }, (_, i) => {
    if (i % 4 !== 3) return 8;
    const p = i >> 2;
    const r = Math.sqrt(((p % 64) - 31.5) ** 2 + (Math.floor(p / 64) - 31.5) ** 2) / 32;
    return Math.round(255 * Math.max(0, 1 - r) ** 0.8 * (r < 1 ? 1 : 0));
  }), { filtering: "linear" });
  const { x, y } = spaceToPixels(at.x, at.y, z, VIEW);
  drawSprite({
    textureId: blot, x: x - size, y: y - size / 2, w: size * 2, h: size, opacity: strength,
    ...(depth === undefined ? { layer: LAYER.floor } : { layer: LAYER.things, depth: depth - 0.2 }),
  });
}

const between = (a: Point, b: Point, t: number): Point => (distance(a, b) > T ? b : { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });

/** The part of the world that the window shows, in pixels at zoom 1. */
export type View = Bounds;
type Thing = Readonly<{ box: Box; draw: (depth: number) => void }>;

function vaseThing(stage: Stage, level: Level, vase: Vase, tint: Color): Thing {
  if (vase.phase === "broken") {
    const { x, y } = spaceToPixels(vase.x, vase.y, vase.z, VIEW);
    return { box: bodyOf(vase, 20, vase.z, 8), draw: (depth) => drawFrame("shards", x, y, { layer: LAYER.things, depth, tint }) };
  }
  const t = vase.fall / VASE.fall;
  // It tips over the edge first, and then drops faster and faster.
  const z = t === 0 ? vase.z : vase.z - (vase.z - restOf(level, vase).z) * t ** 2.4;
  const { x, y } = spaceToPixels(vase.x, vase.y, z, VIEW);
  const { wobble } = stage.effects;
  const shaking = wobble.vase === vase.id && wobble.age < 0.6 ? Math.sin(wobble.age * 34) * 0.16 * (1 - wobble.age / 0.6) : 0;
  const falls = (vase.dx - vase.dy >= 0 ? 1 : -1) * t * 2.6;
  const [, , , w, h, left, top] = frameOf("vase");
  return {
    box: bodyOf(vase, 12, z, 34),
    draw: (depth) => {
      // Turned around its foot while it wobbles, and around its middle in the air.
      const angle = shaking + falls;
      const pivot = vase.phase === "falls" ? top + h / RES / 2 : -2;
      const middle = { x: left + w / RES / 2, y: top + h / RES / 2 - pivot };
      const turnedX = middle.x * Math.cos(angle) - middle.y * Math.sin(angle), turnedY = middle.x * Math.sin(angle) + middle.y * Math.cos(angle);
      drawFrame("vase", x + turnedX - middle.x, y + turnedY - middle.y, { layer: LAYER.things, depth, tint, rotation: angle });
    },
  };
}

/** Draws one frame between two ticks. `t` is how far the time is from the one to the other. */
export function drawMuseum(stage: Stage, before: World<State>, world: World<State>, t: number, dt: number, view: View): void {
  const { state } = world;
  const level = levelOf(state);
  const same = before.state.level === state.level && before.state.tries === state.tries && before.state.clock <= state.clock;
  const old = same ? before.state : state;
  stage.time += dt;

  const corner = spaceToPixels(0, 0, 0, VIEW);
  drawFrame(`room.${level.data.id}`, corner.x, corner.y, { layer: LAYER.room, tint: DUSK });

  updateBrightness(stage.rooms, level, state, dt);
  drawRoomLights(stage.rooms, level, LAYER.gloom, LAYER.lamps);

  const guards = state.guards.map((guard, i): Guard => ({ ...guard, ...between(old.guards[i], guard, t) }));
  const at = between(old.cat, state.cat, t);
  const z = same ? old.cat.z + (state.cat.z - old.cat.z) * t : state.cat.z;
  const cat: Cat = { ...state.cat, ...at, z };
  const held = guards.some(({ doing }) => doing === "carry");

  const lamps = guards.filter(({ doing }) => doing !== "carry");
  guards.forEach((guard) => { if (guard.doing !== "carry") drawGuardLight(level, guard, stage.time, LAYER.light); });
  const { area } = level.space.solids.find(({ id }) => id === FLOOR)!, floor = { x0: area.x0 + T, y0: area.y0 + T, x1: area.x1 - T, y1: area.y1 - T };
  for (const guard of guards) for (const cast of castsAt(level, guard, GUARD.height)) drawCast(floor, guard, MAN, cast, 1, LAYER.shade);
  // In the light of a guard the cat throws a shadow as large as its fears. A colleague throws none: he hides nobody, and it would look as if he did.
  if (cat.z === 0 && !cat.asleep && !held) for (const lamp of lamps) drawCast(floor, cat, CAT_SHAPE, castBy(lamp, cat, 46, 78), Math.min(1, 2 * lampOn(level, lamp, cat, CAT.half)), LAYER.floor);
  // Rings go on behind the walls. A mask costs, so there is one only while there is something to cut off.
  if (stage.effects.rings.length > 0 || isLoud(state)) withMask(() => drawFloor(floor), () => { drawRings(stage.effects, LAYER.floor); drawLoudness(state, LAYER.floor); });
  drawMarkers(state, stage.time, LAYER.floor);
  drawEars(state, stage.time, LAYER.floor);

  const catBody = bodyOf(cat, CAT.half, cat.z, CAT.height);
  const inFront = new Set(cutaway(level.space.solids, [catBody], VIEW).cut.map(({ id }) => id));
  // A guard behind a high shelf can be seen too, or nobody could tell why he comes.
  const veiled = new Set(cutaway(level.space.solids, guards.map((guard) => bodyOf(guard, 8, GUARD.height * 0.6, GUARD.height * 0.4)), VIEW).cut.map(({ id }) => id));
  const things: Thing[] = level.data.things.map(({ id, look, size: [w, d], height }): Thing => {
    const { solid } = level.things[id];
    const middle = { x: (solid.area.x0 + solid.area.x1) / 2, y: (solid.area.y0 + solid.area.y1) / 2 };
    const { x, y } = spaceToPixels(middle.x, middle.y, solid.bottom, VIEW);
    const burns = look === "lamp" && level.lights.some(({ lamp }, i) => lamp === solid && state.lights[i]);
    const tint = burns ? tints[32] : tintAt(stage, id, level, guards, middle, (Math.min(w, d) * T) / 2, dt);
    const name = `${look === "lamp" && !burns ? "lamp-off" : look}.${w * T}x${d * T}x${height}`;
    const clear = stage.faded.get(id) ?? 1;
    const opacity = clear + ((inFront.has(id) ? 0.4 : veiled.has(id) ? 0.62 : 1) - clear) * Math.min(1, dt * 9);
    stage.faded.set(id, opacity);
    return {
      box: solid,
      draw: (depth) => {
        if (burns) drawHalo(middle, height - 18, 62, 0.5, depth - 0.1, LAYER.things);
        drawFrame(name, x, y, { layer: LAYER.things, depth, tint, opacity: opacity > 0.98 ? 1 : opacity });
        if (level.tops.has(id)) for (const guard of guards) if (guard.doing !== "carry") drawLamplight(level, guard, LAYER.things, solid, depth + 0.3);
      },
    };
  });
  state.vases.forEach((vase, i) => {
    const now = { ...vase, ...between(old.vases[i], vase, t) };
    if (vase.phase === "falls") drawShadow(now, 16, 0.4);
    things.push(vaseThing(stage, level, now, tintAt(stage, vase.id, level, guards, now, 10, dt, vase.z)));
  });
  guards.forEach((guard, i) => {
    const way = distance(old.guards[i], state.guards[i]);
    const walked = (stage.walked.get(guard.id) ?? 0) + way * Math.min(1, dt * 60);
    stage.walked.set(guard.id, walked);
    const { x, y } = spaceToPixels(guard.x, guard.y, 0, VIEW);
    drawShadow(guard, 30, 0.6);
    // His own lamp shines on him.
    things.push({
      box: bodyOf(guard, GUARD.width / 2, 0, GUARD.height),
      draw: (depth) => {
        const moves = way > 0.01;
        // He breathes: his cap goes up and down by a pixel, and his feet stay.
        const breath = moves ? 1 : 1 + 0.007 * Math.sin(stage.time * 2.1 + i * 2);
        drawFrame(guardPicture(guard, walked, moves), x, y, { layer: LAYER.things, depth, tint: tints[22], high: breath });
        if (guard.doing !== "carry") drawLantern(guard, depth, LAYER.things);
      },
    });
  });
  state.dogs.forEach((dog, i) => {
    const at = between(old.dogs[i], dog, t), way = distance(old.dogs[i], dog);
    const walked = (stage.walked.get(dog.id) ?? 0) + way * Math.min(1, dt * 60);
    stage.walked.set(dog.id, walked);
    const { x, y } = spaceToPixels(at.x, at.y, dog.doing === "sleeps" || dog.doing === "wakes" ? 3 : 0, VIEW);
    const tint = tintAt(stage, dog.id, level, guards, at, 20, dt);
    drawShadow(at, 34, 0.6);
    things.push({ box: bodyOf(at, 17, 0, 34), draw: (depth) => drawFrame(dogPicture(dog, walked, way > 0.01, stage.time), x, y, { layer: LAYER.things, depth, tint }) });
  });
  if (!held) {
    const lift = cat.asleep || (!cat.jump && onCushion(level, cat)) ? 8 : cat.z;
    const { x, y } = spaceToPixels(cat.x, cat.y, lift, VIEW);
    const ground = topAt(level, cat.x, cat.y, cat.z);
    const tint = tintAt(stage, "cat", level, guards, cat, CAT.half, dt, cat.z);
    const picture = catPicture(state, stage.time);
    if (ground === 0 && lift !== 8) drawShadow(cat, 20, 0.6);
    things.push({
      // In the air it is thin, so that it is never inside of the thing that it jumps onto.
      box: bodyOf(cat, cat.jump ? 3 : CAT.half, lift, CAT.height),
      draw: (depth) => {
        if (ground > 0) drawShadow(cat, 20, 0.6, ground, depth);
        drawFrame(picture, x, y, { layer: LAYER.things, depth, tint });
        drawEyes(cat, picture, Math.min(1, 1.15 - 1.6 * (stage.bright.get("cat") ?? 1)) * (roomLightAt(stage.rooms, level, cat) < 0 ? 1 : 0.45), depth, LAYER.things);
      },
    });
  }
  const depths = drawOrder(things.map(({ box }) => box), VIEW);
  things.forEach(({ draw }, i) => draw(depths[i]));

  drawPuffs(stage.effects, LAYER.glow);
  drawBits(stage.effects, LAYER.glow);
  drawDust(level, lamps, stage.time, LAYER.glow);
  for (const dog of state.dogs) drawDogBubble(dog, stage.time, LAYER.signs);
  for (const guard of guards) drawBubble(guard, stage.effects.surprised.get(guard.id) ?? 9, stage.time, LAYER.signs, view);
}

/** The floor of the level, to cut off what goes on beyond the walls. */
function drawFloor({ x0, y0, x1, y1 }: Area): void {
  const corner = (x: number, y: number): [number, number] => { const p = spaceToPixels(x, y, 0, VIEW); return [p.x, p.y]; };
  drawPolygon([corner(x0, y0), corner(x1, y0), corner(x1, y1), corner(x0, y1)]);
}
