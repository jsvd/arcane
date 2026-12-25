/**
 * What a look is, and what all of them are told.
 *
 * A look is a function of the last turn and the time since then. It keeps nothing for itself, so another one can take
 * over in the middle of a jump. To add one, write a file in `looks/` and put it into the list in `five-looks.ts`.
 */
import type { Color } from "../../runtime/ui/index.ts";
import { drawMesh } from "../../runtime/rendering/index.ts";
import type { MeshOptions } from "../../runtime/rendering/index.ts";
import type { MeshGeometry } from "../../runtime/rig/index.ts";
import { HERO, WIDE, HIGH } from "./game.ts";
import type { Cell, Direction, Happened, State } from "./game.ts";

export type Box = Readonly<{ x: number; y: number; w: number; h: number }>;
export type Button = Box & Readonly<{ id: string; label: string; on: boolean; held: boolean }>;

/** Where to draw, in pixels of the screen. The picture is a column in the middle, as wide as an upright phone shows it. */
export type View = Readonly<{
  width: number; height: number;
  /** Everything between the upper edge and the buttons. */
  area: Box;
  buttons: readonly Button[];
}>;

export type Scene = Readonly<{
  before: State; now: State; events: readonly Happened[];
  turn: number;
  /** Seconds since the turn, and since the start. */
  since: number; time: number;
  /** Where everybody looks, by id. The rules do not know it. */
  facing: ReadonlyMap<number, Direction>;
  /** What to do next, in a few words. */
  hint: string;
  /** The player asked for less movement: no shakes and flashes. */
  calm: boolean;
  view: View;
}>;

export type Look = Readonly<{
  id: string; name: string;
  /** Around the picture, and behind the clock of the phone. */
  background: Color;
  /** The sounds of the look are `<id>-<name>.wav`. */
  draw(scene: Scene): void;
  /** The tile at a point of the screen, also one outside of the room. Null for none. */
  cellAt(x: number, y: number, view: View): Cell | null;
  /** The middle of a tile on the screen, for effects between two looks and for tests. */
  placeOf(cell: Cell, view: View): Readonly<{ x: number; y: number }>;
}>;

// --- When things happen in a turn. A look decides how they happen ---

/** Seconds: a step takes `step`, a blow lands after `hit`, and the foes begin after `foes`. */
export type Tempo = Readonly<{ step: number; hit: number; foes: number }>;

export type Actor = Readonly<{
  id: number; kind: "hero" | "hunter" | "shooter";
  /** What to show now. A blow counts when it lands. */
  hp: number;
  /** What it loses in this turn. */
  amount: number;
  from: Cell; to: Cell;
  /** From 0 to 1 on the way between the two. 1 for whoever stands. */
  step: number;
  facing: Direction;
  /** Seconds since these began. Undefined if they did not happen, and below 0 if they are still to come. */
  attack?: number; hurt?: number; died?: number; aimed?: number;
  /** Where the attack goes, and whether it is a blow or a shot. */
  target?: Cell; shot?: boolean;
  aim: Direction | null;
}>;

export type Told = Readonly<{
  actors: readonly Actor[];
  hero: Actor;
  /** Seconds since these happened, or undefined. */
  potion?: number; sword?: number; key?: number; lamp?: number; ended?: number;
  /** What lies there now. */
  shows: Readonly<{ potion: boolean; sword: boolean; chestOpen: boolean; lit: boolean }>;
}>;

export function tell({ before, now, events, since, facing }: Scene, tempo: Tempo): Told {
  type Notes = { moved?: number; attack?: number; hurt?: number; amount: number; died?: number; aimed?: number; target?: Cell; shot?: boolean };
  const notes = new Map<number, Notes>();
  const noteOf = (id: number): Notes => notes.get(id) ?? notes.set(id, { amount: 0 }).get(id)!;
  const items: { potion?: number; sword?: number; key?: number; lamp?: number; ended?: number } = {};
  /** When the last thing that somebody did shows its effect. */
  let lands = 0;
  for (const event of events) {
    const begins = "id" in event && event.id !== HERO ? tempo.foes : 0;
    if (event.type === "moved") { noteOf(event.id).moved = begins; lands = begins + tempo.step; }
    else if (event.type === "struck" || event.type === "shot") {
      Object.assign(noteOf(event.id), { attack: begins, target: { x: event.x, y: event.y }, shot: event.type === "shot" });
      lands = begins + tempo.hit;
    } else if (event.type === "hurt") { const note = noteOf(event.id); note.hurt = Math.min(note.hurt ?? Infinity, lands); note.amount += event.amount; }
    else if (event.type === "died") noteOf(event.id).died = lands;
    else if (event.type === "aimed") noteOf(event.id).aimed = begins;
    else if (event.type === "took") items[event.item] = lands;
    else if (event.type === "lamp") items.lamp = lands;
    else items.ended = lands;
  }
  const ago = (at: number | undefined): number | undefined => (at === undefined ? undefined : since - at);
  const actorOf = (id: number, kind: Actor["kind"], was: Cell & { hp: number }, is: (Cell & { hp: number }) | undefined, aimBefore: Direction | null, aimNow: Direction | null): Actor => {
    const { moved, attack, hurt, amount, died, aimed, target, shot } = notes.get(id) ?? { amount: 0 };
    const landed = hurt !== undefined && since >= hurt;
    return {
      id, kind, amount, hp: hurt === undefined ? (is ?? was).hp : landed ? is?.hp ?? 0 : is ? is.hp + amount : was.hp,
      from: was, to: is ?? was, step: moved === undefined ? 1 : Math.min(1, Math.max(0, (since - moved) / tempo.step)),
      facing: facing.get(id) ?? "down", target, shot,
      attack: ago(attack), hurt: ago(hurt), died: ago(died), aimed: ago(aimed),
      aim: attack !== undefined && since < attack ? aimBefore : aimed !== undefined && since < aimed ? null : aimNow,
    };
  };
  const hero = actorOf(HERO, "hero", before.hero, now.hero, null, null);
  const actors = [hero, ...before.foes.map((foe) => {
    const is = now.foes.find(({ id }) => id === foe.id);
    return actorOf(foe.id, foe.kind, foe, is, foe.aim, is?.aim ?? null);
  })];
  const later = (at: number | undefined): boolean => at !== undefined && since < at;
  const { potion, sword, key, lamp, ended } = items;
  return {
    actors, hero,
    potion: ago(potion), sword: ago(sword), key: ago(key), lamp: ago(lamp), ended: ago(ended),
    shows: {
      potion: now.potion !== null || later(potion), sword: now.sword !== null || later(sword),
      chestOpen: now.chest.open && !later(key), lit: later(lamp) ? before.lamp.lit : now.lamp.lit,
    },
  };
}

// --- Small things that several looks need ---

export const clamp = (n: number, low = 0, high = 1): number => Math.min(high, Math.max(low, n));
export const mix = (a: number, b: number, t: number): number => a + (b - a) * t;
/** Slow at both ends. */
export const smooth = (t: number): number => { const s = clamp(t); return s * s * (3 - 2 * s); };
/** The same number from 0 to 1 for the same numbers. For things that look like chance. */
export function noise(a: number, b = 0, c = 0): number {
  let h = Math.imul(Math.floor(a) + 374761393, 668265263) ^ Math.imul(Math.floor(b) + 1274126177, 461845907) ^ Math.imul(Math.floor(c) + 97, 1103515245);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
/** Where somebody is between two tiles. */
export const between = ({ from, to }: Actor, t: number): Cell => ({ x: mix(from.x, to.x, t), y: mix(from.y, to.y, t) });
export const TURN: Readonly<Record<Direction, number>> = { right: 0, down: Math.PI / 2, left: Math.PI, up: -Math.PI / 2 };
export const isInRoom = ({ x, y }: Cell): boolean => x >= 0 && y >= 0 && x < WIDE && y < HIGH;
export const isOver = ({ x, y, w, h }: Box, px: number, py: number): boolean => px >= x && py >= y && px < x + w && py < y + h;
/** What a look writes when the game is over. */
export const isEnd = (told: Told): boolean => told.ended !== undefined && told.ended > 0.5;

/** The tile whose middle is nearest to a point. It works for every way to show the room. */
export function nearestCell(look: Pick<Look, "placeOf">, x: number, y: number, view: View): Cell | null {
  let best: Cell | null = null, least = 60;
  for (let cy = 0; cy < HIGH; cy++) for (let cx = 0; cx < WIDE; cx++) {
    const place = look.placeOf({ x: cx, y: cy }, view);
    const far = Math.hypot(place.x - x, place.y - y);
    if (far < least) [best, least] = [{ x: cx, y: cy }, far];
  }
  return best;
}

/**
 * Draws many small shapes of one kind as a single mesh whose vertices are new in every frame. A mesh always has all of its
 * vertices, so there is one in each of a few sizes, and the smallest that has room is used.
 *
 * `uv` gives those of one shape, and `triangles` its corners.
 */
export function createSwarm(uvs: readonly number[], triangles: readonly number[], most: number) {
  const size = uvs.length, corners = size / 2;
  const meshes: { count: number; mesh: MeshGeometry }[] = [];
  for (let count = most; count >= 6; count = Math.floor(count / 3)) {
    const indices = new Uint16Array(count * triangles.length), all = new Float32Array(count * size);
    for (let n = 0; n < count; n++) {
      all.set(uvs, n * size);
      triangles.forEach((corner, i) => { indices[n * triangles.length + i] = n * corners + corner; });
    }
    meshes.unshift({ count, mesh: { positions: new Float32Array(count * size), uvs: all, indices } });
  }
  return {
    most, size,
    /** `vertices` has room for `most` shapes, and the first `count` are drawn. */
    draw(vertices: Float32Array, count: number, options: Omit<MeshOptions, "x" | "y" | "vertices">): void {
      const fit = meshes.find((each) => each.count >= count)!;
      vertices.fill(0, count * size, fit.count * size);
      drawMesh(fit.mesh, { ...options, x: 0, y: 0, vertices: vertices.subarray(0, fit.count * size) });
    },
  };
}
