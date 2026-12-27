/**
 * Frame sheets: large drawn figures with many frames, packed by `arcane frames`. Each frame is cut to what is drawn, in
 * strips that lie wherever there is room, and a texture holds the numbers of 256 colors, three pictures in the place of one.
 */

import { cos, sin } from "../sim/trig.ts";
import { loadJson } from "./data.ts";
import { createShaderFromSource } from "./shader.ts";
import type { ShaderId } from "./shader.ts";
import { drawSprite } from "./sprites.ts";
import { _isLoading, _loadPage, unloadTexture } from "./texture.ts";
import type { SpriteOptions, TextureId } from "./types.ts";

/** What `arcane frames` writes. */
export type FrameSheetFile = Readonly<{
  format: "arcane.frames";
  version: 1;
  /** The pages hold numbers of colors, in red, green and blue. */
  colors: 256;
  /** Width of all pages in pixels. */
  width: number;
  /** The pages, in the folder of this file. */
  pages: readonly Readonly<{ file: string; height: number }>[];
  /** Pixels of the pages for one pixel of the drawings. */
  scale: number;
  clips: Readonly<Record<string, FrameSheetClip>>;
}>;

export type FrameSheetClip = Readonly<{
  /** Each frame is a list of strips with eight numbers: page, channel, x, y, w, h, and the place from the pivot. */
  frames: readonly (readonly number[])[];
  fps: number;
  loop: boolean;
  /** Named places for each frame, x and y from the pivot in pixels of the drawings. null where a frame does not have it. */
  points?: Readonly<Record<string, readonly (readonly [number, number] | null)[]>>;
}>;

/** A figure that can be drawn. From {@link loadFrameSheet}. */
export type FrameSheet = Readonly<{
  /** The path that it was loaded from. */
  path: string;
  clips: Readonly<Record<string, FrameSheetClip>>;
  /** @internal */
  _file: FrameSheetFile;
  /** @internal */
  _pages: readonly TextureId[];
}>;

/** Where a frame is drawn. */
export type SheetFrameOptions = Pick<SpriteOptions, "layer" | "depth" | "tint" | "opacity" | "blendMode" | "screenSpace" | "parallax"> & {
  /** Where the pivot of the drawings is, such as the ground between the feet. */
  x: number;
  y: number;
  /** World units for one pixel of the drawings, as they were before `arcane frames --scale`. Default: 1. */
  scale?: number;
  /** Mirror it around the pivot. */
  flipX?: boolean;
  /** Turn it around the pivot, in radians. */
  rotation?: number;
};

// The number of a color is the same in all places of a pixel, so numbers cannot be blended. The colors around a place are.
// Red, green and blue of a page are three pictures. The left edge of a strip says which: channel 1 begins at u 2, and 2 at 4.
const NUMBERS = /* wgsl */ `
fn ink(at: vec2<i32>, channel: i32) -> vec4<f32> {
  let number = i32(round(textureLoad(t_diffuse, at, 0)[channel] * 255.0));
  // Rows 0 and 1 of a page are the colors, times their alpha, and the alpha
  return vec4<f32>(to_linear(textureLoad(t_diffuse, vec2<i32>(number, 0), 0).rgb), textureLoad(t_diffuse, vec2<i32>(number, 1), 0).r);
}
fn blended(place: vec2<f32>, channel: i32) -> vec4<f32> {
  let p = place - 0.5;
  let part = fract(p);
  let at = vec2<i32>(floor(p));
  let above = mix(ink(at, channel), ink(at + vec2<i32>(1, 0), channel), part.x);
  let below = mix(ink(at + vec2<i32>(0, 1), channel), ink(at + vec2<i32>(1, 1), channel), part.x);
  return mix(above, below, part.y);
}
@fragment
fn fs_main(in: VertexOutput) -> @location(0) vec4<f32> {
  let channel = i32(in.tex_coords.x * 0.5);
  let place = (in.tex_coords - vec2<f32>(f32(channel) * 2.0, 0.0)) * vec2<f32>(textureDimensions(t_diffuse));
  // How many pixels of the page one of the screen covers. Look at that many places, in both directions
  let covers = max(length(dpdx(place)), length(dpdy(place)));
  let count = clamp(i32(ceil(covers - 0.1)), 1, 4);
  let right = dpdx(place) / f32(count);
  let down = dpdy(place) / f32(count);
  let middle = f32(count - 1) * 0.5;
  var color = vec4<f32>(0.0);
  for (var row = 0; row < count; row++) {
    for (var column = 0; column < count; column++) {
      let away = right * (f32(column) - middle) + down * (f32(row) - middle);
      // Two pixels around each strip are those of its neighbours. Further out lies something else
      color += blended(place + clamp(away, vec2<f32>(-1.4), vec2<f32>(1.4)), channel);
    }
  }
  color /= f32(count * count);
  return vec4<f32>(color.rgb / max(color.a, 0.001) * in.tint.rgb, color.a * in.tint.a);
}`;
let numbers: ShaderId | undefined;

/**
 * Load a figure that `arcane frames` packed. The same path gives the same figure again.
 *
 * @param path - The JSON file, such as "assets/hero/hero.json". Its pages lie next to it.
 * @param options.background - Load the pages while the game goes on, as {@link preloadTextures} does. Until they are there,
 *   nothing is drawn. {@link isFrameSheetReady} says when they are.
 *
 * @example
 * const hero = loadFrameSheet("assets/hero/hero.json");
 * game.onFrame(({ dt }) => {
 *   time += dt;
 *   drawSheetFrame(hero, "walk", sheetFrameAt(hero, "walk", time), { x: 400, y: 500 });
 * });
 */
export function loadFrameSheet(path: string, options?: { background?: boolean }): FrameSheet {
  const known = loaded.get(path);
  if (known) {
    // Who asks without it draws in the next frame
    if (!options?.background) loadPages(known._file, path, false);
    return known;
  }
  const file = loadJson<FrameSheetFile>(path);
  if (file?.format !== "arcane.frames" || file.version !== 1) {
    throw new Error(`${path} is not a frame sheet that this version of Arcane reads. Pack the frames again with arcane frames`);
  }
  const sheet: FrameSheet = { path, clips: file.clips, _file: file, _pages: loadPages(file, path, options?.background ?? false) };
  loaded.set(path, sheet);
  return sheet;
}

const loaded = new Map<string, FrameSheet>();

function loadPages(file: FrameSheetFile, path: string, background: boolean): TextureId[] {
  const folder = path.slice(0, path.lastIndexOf("/") + 1);
  return file.pages.map((page) => _loadPage(folder + page.file, background));
}

/**
 * Free the memory of a figure, for example between two levels. Whoever still draws it sees pink. To use it again, load it
 * again. See {@link unloadTexture}.
 */
export function unloadFrameSheet(sheet: FrameSheet): void {
  if (loaded.get(sheet.path) === sheet) loaded.delete(sheet.path);
  sheet._pages.forEach(unloadTexture);
}

/** Whether all pages have arrived. A page that cannot be shown counts too, and is pink. Always true without a window. */
export function isFrameSheetReady(sheet: FrameSheet): boolean {
  return !sheet._pages.some(_isLoading);
}

/**
 * Which frame a clip shows after some time. A clip that loops begins again, and any other stays on its last frame.
 *
 * @param seconds - Since the clip began.
 */
export function sheetFrameAt(sheet: FrameSheet, clip: string, seconds: number): number {
  const { frames, fps, loop } = clipOf(sheet, clip);
  const frame = Math.max(0, Math.floor(seconds * fps));
  return loop ? frame % frames.length : Math.min(frame, frames.length - 1);
}

/**
 * Draw one frame, with the pivot of the drawings at (x, y).
 *
 * A strip is a sprite of its own, and a frame has about one for each 96 pixels of its height. They are drawn in one call if
 * they lie on one page.
 */
export function drawSheetFrame(sheet: FrameSheet, clip: string, frame: number, options: SheetFrameOptions): void {
  const { width, pages, scale: packed } = sheet._file;
  const { x, y, scale = 1, flipX = false, rotation = 0, layer, depth, tint, opacity, blendMode, screenSpace, parallax } = options;
  const size = scale / packed;
  const strips = frameOf(sheet, clip, frame);
  const shaderId = numbers ??= createShaderFromSource("arcane frame sheet", NUMBERS);
  for (let at = 0; at < strips.length; at += 8) {
    const page = strips[at];
    const w = strips[at + 4] * size;
    const h = strips[at + 5] * size;
    const left = flipX ? -strips[at + 6] * size - w : strips[at + 6] * size;
    const top = strips[at + 7] * size;
    drawSprite({
      textureId: sheet._pages[page], shaderId, x: x + left, y: y + top, w, h, flipX,
      uv: {
        x: strips[at + 1] * 2 + strips[at + 2] / width, y: strips[at + 3] / pages[page].height,
        w: strips[at + 4] / width, h: strips[at + 5] / pages[page].height,
      },
      ...(rotation && { rotation, originX: -left / w, originY: -top / h }),
      layer, depth, tint, opacity, blendMode, screenSpace, parallax,
    });
  }
}

/**
 * Where a named point of a frame is in the world, such as the hand that holds something. Needs no window, so rules and tests
 * can use it.
 *
 * @param options - Where the frame is drawn, as for {@link drawSheetFrame}.
 * @returns null if this frame does not have the point.
 * @throws If the clip has no point of this name.
 */
export function placeSheetPoint(
  sheet: Pick<FrameSheet, "path" | "clips">, clip: string, frame: number, name: string,
  options: Pick<SheetFrameOptions, "x" | "y" | "scale" | "flipX" | "rotation">,
): { x: number; y: number } | null {
  const { points = {} } = clipOf(sheet, clip);
  if (!Object.hasOwn(points, name)) {
    throw new Error(`${sheet.path}: clip "${clip}" has no point "${name}". It has ${Object.keys(points).join(", ") || "none"}`);
  }
  const point = points[name][frame];
  if (!point) return null;
  const { x, y, scale = 1, flipX = false, rotation = 0 } = options;
  const [px, py] = [point[0] * (flipX ? -scale : scale), point[1] * scale];
  if (!rotation) return { x: x + px, y: y + py };
  const [c, s] = [cos(rotation), sin(rotation)];
  return { x: x + px * c - py * s, y: y + px * s + py * c };
}

function clipOf({ path, clips }: Pick<FrameSheet, "path" | "clips">, name: string): FrameSheetClip {
  if (!Object.hasOwn(clips, name)) throw new Error(`${path} has no clip "${name}". It has ${Object.keys(clips).join(", ")}`);
  return clips[name];
}

function frameOf(sheet: FrameSheet, clip: string, frame: number): readonly number[] {
  const { frames } = clipOf(sheet, clip);
  const strips = frames[frame];
  if (!strips) throw new Error(`${sheet.path}: clip "${clip}" has frames 0 to ${frames.length - 1}, and no ${frame}`);
  return strips;
}
