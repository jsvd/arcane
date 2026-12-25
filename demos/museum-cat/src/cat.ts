/** Rules of the cat: walking, paw, voice and sleep. How it jumps is in `jump.ts`. */
import { CAT, CUSHION_REACH, LIGHT, MEOW, PACES, PAW, TICK_RATE, VASE } from "./config.ts";
import type { Pace } from "./config.ts";
import { canStand, isFree, topAt } from "./footing.ts";
import type { Context } from "./game.ts";
import { flyOn } from "./jump.ts";
import { lampSpot, levelOf } from "./level.ts";
import type { Area, Direction, Level, Point } from "./level.ts";
import { distance, towards } from "./state.ts";
import type { Cat, State, Vase } from "./state.ts";

export const onCushion = (level: Level, cat: Point & { readonly z: number }): boolean => cat.z === 0 && distance(cat, level.cushion) <= CUSHION_REACH;

/** The player asks for a way to walk, each part from -100 to 100. The cat turns that way and walks at its pace. */
export function wishToWalk(state: State, x: number, y: number, pace: Pace): State {
  if (x === 0 && y === 0) return state;
  const { dx, dy } = towards({ x: 0, y: 0 }, { x, y }, state.cat);
  return { ...state, cat: { ...state.cat, wish: { dx, dy, pace } } };
}

/** Beside the corner of a thing, it goes around it by itself instead of standing there. */
function aroundCorner(fits: (x: number, y: number) => boolean, cat: Cat, { dx, dy }: Direction, way: number): Point {
  for (const [sideX, sideY] of [[-dy, dx], [dy, -dx]]) {
    const free = fits(cat.x + sideX * CAT.slip + dx * way, cat.y + sideY * CAT.slip + dy * way);
    const x = cat.x + sideX * way, y = cat.y + sideY * way;
    if (free && fits(x, y)) return { x, y };
  }
  return { x: cat.x, y: cat.y };
}

/** One tick of the cat. It slides along what it walks into, and along the edge of what it stands on. */
export function moveCat(state: State, ctx: Context): State {
  if (state.phase !== "playing") return state;
  const level = levelOf(state);
  const cat: Cat = {
    ...state.cat, wish: null, pace: "still", idle: state.cat.idle + 1,
    paw: Math.max(0, state.cat.paw - 1), voice: Math.max(0, state.cat.voice - 1),
  };
  if (cat.jump) return { ...state, cat: flyOn({ ...cat, idle: 0 }, cat.jump, ctx) };
  const { wish } = state.cat;
  if (!wish) {
    const asleep = cat.asleep || (cat.idle >= CAT.dozeOff && onCushion(level, cat));
    if (asleep && !cat.asleep) ctx.emit("dozed");
    return { ...state, cat: { ...cat, asleep, stride: 0 } };
  }

  const { speed, heard } = PACES[wish.pace];
  const way = speed / TICK_RATE;
  const x = cat.x + wish.dx * way;
  const y = cat.y + wish.dy * way;
  const fits = (px: number, py: number): boolean => canStand(level, state.vases, px, py, cat.z);
  const place = fits(x, y) ? { x, y }
    : wish.dx !== 0 && fits(x, cat.y) ? { x, y: cat.y }
    : wish.dy !== 0 && fits(cat.x, y) ? { x: cat.x, y }
    : aroundCorner(fits, cat, wish, way);
  const walked = distance(cat, place);
  const awake = { ...cat, dx: wish.dx, dy: wish.dy, asleep: false, idle: 0 };
  if (walked < 0.01) return { ...state, cat: awake };

  let stride = cat.stride + walked;
  if (stride >= CAT.stride) {
    stride -= CAT.stride;
    if (heard > 0) ctx.emit("noise", { what: "steps", ...place, reach: heard });
  }
  return { ...state, cat: { ...awake, ...place, pace: wish.pace, stride } };
}

const toEdge = (cat: Point, area: Area): number =>
  distance(cat, { x: Math.min(Math.max(cat.x, area.x0), area.x1), y: Math.min(Math.max(cat.y, area.y0), area.y1) });

/** The number of the light whose lamp the cat can get its paw on, or -1. It pats a vase first, if there is one too. */
export function lampInReach(state: State): number {
  const { cat } = state;
  if (cat.jump || cat.z > PAW.height || vaseInReach(state)) return -1;
  return levelOf(state).lights.findIndex(({ lamp }) => lamp !== null && toEdge(cat, lamp.area) <= PAW.reach);
}

/** The nearest vase that the cat can get its paw on. */
export function vaseInReach(state: State): Vase | null {
  const { things, data } = levelOf(state);
  const { cat } = state;
  if (cat.jump) return null;
  let nearest: Vase | null = null;
  let least: number = PAW.reach;
  for (const vase of state.vases) {
    if (vase.phase !== "stands" || vase.z - cat.z > PAW.height || cat.z - vase.z > PAW.down) continue;
    const { area } = things[data.vases.find(({ id }) => id === vase.id)!.on].solid;
    // On top beside the vase, it has to get to the vase itself.
    const far = vase.z === cat.z ? distance(cat, vase) - VASE.half : toEdge(cat, area);
    if (far <= least) {
      nearest = vase;
      least = far;
    }
  }
  return nearest;
}

/** Where a vase that falls from here comes to rest: on the floor, or on a thing that is in the way. */
export function restOf(level: Level, { x, y, z, dx, dy, fall }: Vase): { x: number; y: number; z: number } {
  const way = VASE.lands * (1 - fall / VASE.fall);
  const at = { x: x + dx * way, y: y + dy * way };
  return { ...at, z: topAt(level, at.x, at.y, z) };
}

/**
 * One pat. The vase moves away from the cat, and falls when its middle is past the edge of the stand, if there is room
 * for it to fall. A cat on top goes along with it. A lamp goes off, or on.
 */
export function pat(state: State, ctx: Context): State {
  const target = vaseInReach(state);
  if (!target) return patLamp(state, ctx);
  const level = levelOf(state);
  const { area } = level.things[level.data.vases.find(({ id }) => id === target.id)!.on].solid;
  const { cat } = state;
  const { dx, dy } = towards(cat, target, cat);
  let x = target.x + dx * PAW.push;
  let y = target.y + dy * PAW.push;
  let over = x < area.x0 || x >= area.x1 || y < area.y0 || y >= area.y1;
  if (over && !isFree(level, x + dx * VASE.lands, y + dy * VASE.lands, target.z, 1, VASE.height)) {
    // It is against a wall.
    over = false;
    ({ x, y } = target);
  }
  ctx.emit("patted", { vase: target.id, x, y });
  if (over) ctx.emit("fell", { vase: target.id });
  else ctx.emit("noise", { what: "scrape", x: target.x, y: target.y, reach: PAW.heard });
  const moved: Vase = { ...target, x, y, dx, dy, phase: over ? "falls" : "stands" };
  const vases = state.vases.map((vase) => (vase.id === target.id ? moved : vase));
  const after = { x: cat.x + x - target.x, y: cat.y + y - target.y };
  const along = cat.z === target.z && !over && canStand(level, vases, after.x, after.y, cat.z);
  return { ...state, cat: { ...cat, ...(along ? after : {}), dx, dy, paw: PAW.rest, idle: 0, asleep: false }, vases };
}

function patLamp(state: State, ctx: Context): State {
  const which = lampInReach(state);
  if (which < 0) return state;
  const { cat } = state;
  const light = levelOf(state).lights[which], lamp = lampSpot(light)!;
  const on = !state.lights[which];
  ctx.emit("switched", { light: light.id, on });
  ctx.emit("noise", { what: "click", ...lamp, reach: LIGHT.heard });
  return {
    ...state, lights: state.lights.map((was, i) => (i === which ? on : was)),
    cat: { ...cat, ...towards(cat, lamp, cat), paw: LIGHT.rest, idle: 0, asleep: false },
  };
}

export function meow(state: State, ctx: Context): State {
  const { cat } = state;
  ctx.emit("noise", { what: "meow", x: cat.x, y: cat.y, reach: MEOW.heard });
  return { ...state, cat: { ...cat, voice: MEOW.rest, idle: 0, asleep: false } };
}

/** Vases on their way to the floor. The crash is where it lands. */
export function dropVases(state: State, ctx: Context): State {
  if (!state.vases.some(({ phase }) => phase === "falls")) return state;
  const level = levelOf(state);
  return {
    ...state,
    vases: state.vases.map((vase): Vase => {
      if (vase.phase !== "falls") return vase;
      const fall = vase.fall + 1;
      const x = vase.x + (vase.dx * VASE.lands) / VASE.fall;
      const y = vase.y + (vase.dy * VASE.lands) / VASE.fall;
      if (fall < VASE.fall) return { ...vase, fall, x, y };
      const { z } = restOf(level, vase);
      ctx.emit("broke", { vase: vase.id, x, y, z });
      ctx.emit("noise", { what: "crash", x, y, reach: VASE.heard });
      return { ...vase, fall, x, y, z, phase: "broken" };
    }),
  };
}
