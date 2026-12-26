/** What `sculpt()` paints: which frames there are, each of them, and all of them as sources for the build of sheets. */
import { createImage, crop, paste, visibleBounds } from "./image.ts";
import type { Image, Rect } from "./image.ts";
import { AssetError } from "./manifest.ts";
import type { AssetManifest, Channel, Source, SpriteSource } from "./manifest.ts";
import { cos, sin } from "../sim/trig.ts";
import { cameraOf, paint, plain, studio } from "./painter.ts";
import type { Camera, Outline, View } from "./painter.ts";
import type { Part, Vec } from "./solids.ts";

/** One sprite: a thing that stands still, or an animation. Its frames are made one by one. */
export type Pose = Readonly<{
  /** What there is to see at this time of the animation. `t` goes from 0 up to 1, and does not reach it. */
  make: (t: number, frame: number) => readonly Part[];
  /** Default: 1. */
  frames?: number;
  fps?: number;
  loop?: boolean;
  /**
   * Seen from so many sides. The sprite `walk` becomes `walk.0`, `walk.1` and so on. 0 looks along +x, and each of the
   * next is turned a little from +x to +y: clockwise, seen from above. Default: only as it is made, and no number.
   */
  directions?: number;
  /** Named places, such as the hand that holds a lamp. The game gets the pixel of each, in every frame and direction. */
  points?: Readonly<Record<string, Vec | ((t: number, frame: number) => Vec)>>;
}>;

export type Sculpture = Readonly<{
  /** Lowercase letters, digits and dashes. Names the files. */
  id: string;
  view: View;
  sprites: Readonly<Record<string, Pose>>;
  /** `hard` for pixel art, `smooth` for everything that is drawn smaller than it is painted. Default: `smooth`. */
  edges?: "smooth" | "hard";
  outline?: Outline;
  /** `studio` paints a lamp and shadows. `plain` has only the colors, for a game that lights its sprites. Default: `studio`. */
  light?: "studio" | "plain";
  /** Also a normal map, and a glow map if something glows, for `createMaterial()`. Default: false. */
  maps?: boolean;
  /** Where the manifest goes, seen from the script. Default: `../src/assets`. */
  folder?: string;
  /** As an SPDX ID or a sentence. Default: the license of the project. */
  license?: string;
}>;

/** One frame that has to be painted. */
export type Job = Readonly<{ sprite: string; pose: string; frame: number; t: number; turn: number }>;

const isCount = (n: number): boolean => Number.isInteger(n) && n >= 1;

/** All frames, in the order that they have on the sheet. */
export function jobsOf({ sprites }: Sculpture): Job[] {
  const problems: string[] = [];
  const jobs = Object.entries(sprites).flatMap(([pose, { frames = 1, directions }]) => {
    if (!isCount(frames)) problems.push(`sprites.${pose}.frames is ${frames}. It has to be a whole number from 1`);
    if (directions !== undefined && !isCount(directions)) problems.push(`sprites.${pose}.directions is ${directions}. It has to be a whole number from 1`);
    if (problems.length) return [];
    return Array.from({ length: directions ?? 1 }, (_, side) => Array.from({ length: frames }, (_, frame): Job => ({
      sprite: directions === undefined ? pose : `${pose}.${side}`, pose, frame, t: frame / frames, turn: (side / (directions ?? 1)) * 2 * Math.PI,
    }))).flat();
  });
  if (problems.length) throw new AssetError(problems);
  return jobs;
}

/** A frame without the empty pixels around it, and where its corner and its points are, seen from (0, 0, 0). */
export type PaintedFrame = Readonly<{
  x: number; y: number;
  color: Image; normal?: Image; glow?: Image;
  points: Readonly<Record<string, Readonly<{ x: number; y: number }>>>;
}>;

/** The pixels in which the parts can be. */
function frameAround(parts: readonly Part[], camera: Camera, place: (at: Vec) => readonly [number, number], margin: number): Rect {
  // How many pixels one unit is at most, across and down
  const [x, y, z] = ([[1, 0, 0], [0, 1, 0], [0, 0, 1]] as const).map(camera.project);
  const [wide, high] = [0, 1].map((i) => Math.sqrt(x[i] * x[i] + y[i] * y[i] + z[i] * z[i]));
  let [left, top, right, bottom] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const { solid: { c, r } } of parts) {
    const [px, py] = place(c);
    left = Math.min(left, px - r * wide); right = Math.max(right, px + r * wide);
    top = Math.min(top, py - r * high); bottom = Math.max(bottom, py + r * high);
  }
  left = Math.floor(left) - margin; top = Math.floor(top) - margin;
  return { x: left, y: top, w: Math.ceil(right) + margin - left, h: Math.ceil(bottom) + margin - top };
}

/** Larger than any sheet can be. */
const TOO_LARGE = 8192;

export function paintJob({ sprites, view, edges, outline, light = "studio", maps }: Sculpture, { sprite, pose, frame, t, turn }: Job): PaintedFrame {
  const { make, points = {} } = sprites[pose];
  const where = `sprites.${sprite}, frame ${frame}`;
  const parts = make(t, frame);
  if (parts.length === 0) throw new AssetError([`${where} has no parts`]);
  parts.forEach(({ solid: { c, r } }, i) => {
    if (![...c, r].every(Number.isFinite) || r <= 0) throw new AssetError([`${where}: part ${i} is at ${c.join(", ")} and reaches ${r} from there. Is a number missing?`]);
  });
  const camera = cameraOf(view), cosine = cos(turn), sine = sin(turn);
  const place = ([x, y, z]: Vec): readonly [number, number] => camera.project([x * cosine - y * sine, x * sine + y * cosine, z]);
  const window = frameAround(parts, camera, place, 1 + Math.ceil(outline?.width ?? 1));
  if (Math.max(window.w, window.h) > TOO_LARGE) throw new AssetError([`${where} is ${window.w} x ${window.h} pixels large. 64 units are a tile`]);
  const whole = paint({ parts, camera, turn, frame: window, light: light === "plain" ? plain : studio(camera), edges, outline, maps });
  const bounds = visibleBounds(whole.color) ?? { x: 0, y: 0, w: 1, h: 1 };
  const seen = Object.entries(points).map(([name, at]) => {
    const [x, y] = place(typeof at === "function" ? at(t, frame) : at);
    return [name, { x: Math.round(x), y: Math.round(y) }] as const;
  });
  return {
    x: window.x + bounds.x, y: window.y + bounds.y, color: crop(whole.color, bounds),
    ...(whole.normal && { normal: crop(whole.normal, bounds) }), ...(whole.glow && { glow: crop(whole.glow, bounds) }),
    points: Object.fromEntries(seen),
  };
}

/** Gives the empty pixels beside every edge its color, and leaves them empty. Smooth filtering would mix in black. */
function bleed({ width, height, data }: Image): void {
  const there = Uint8Array.from({ length: width * height }, (_, i) => (data[i * 4 + 3] ? 1 : 0));
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const i = y * width + x;
    if (there[i]) continue;
    const beside = [x > 0 ? i - 1 : -1, x < width - 1 ? i + 1 : -1, i - width, i + width].find((j) => there[j]);
    if (beside !== undefined) data.set(data.subarray(beside * 4, beside * 4 + 3), i * 4);
  }
}

/** Says which script a sheet comes from, and which version of it. */
export type Origin = Readonly<{ script: string; code: string }>;

/** One picture with all frames for each channel, by the ID of its source, and the manifest that puts them on a sheet. */
export function sourcesOf(sculpture: Sculpture, jobs: readonly Job[], painted: readonly PaintedFrame[], origin: Origin): { manifest: AssetManifest; images: Record<string, Image> } {
  const { id, sprites, edges = "smooth", license = "The license of this project" } = sculpture;
  // Every frame has the same size, with (0, 0, 0) and all points at the same place or inside
  const margin = edges === "hard" ? 0 : 1;
  const corners = painted.flatMap(({ x, y, color, points }) => [{ x, y }, { x: x + color.width, y: y + color.height }, ...Object.values(points)]);
  const xs = [0, ...corners.map(({ x }) => x)], ys = [0, ...corners.map(({ y }) => y)];
  const left = Math.min(...xs) - margin, top = Math.min(...ys) - margin;
  const frame = { w: Math.max(...xs) + margin - left, h: Math.max(...ys) + margin - top };
  const columns = Math.min(Math.ceil(Math.sqrt(jobs.length)), Math.max(1, Math.floor(TOO_LARGE / frame.w)));

  const sheet = (pictureOf: (one: PaintedFrame) => Image | undefined): Image => {
    const image = createImage(columns * frame.w, Math.ceil(jobs.length / columns) * frame.h);
    painted.forEach((one, i) => {
      const picture = pictureOf(one);
      if (picture) paste(image, picture, (i % columns) * frame.w + one.x - left, Math.floor(i / columns) * frame.h + one.y - top);
    });
    return image;
  };
  const images: Record<string, Image> = { color: sheet((one) => one.color) };
  const channels: Partial<Record<Channel, string>> = {};
  if (painted.some(({ normal }) => normal)) { images.normal = sheet((one) => one.normal); channels.normal = "normal"; }
  if (painted.some(({ glow }) => glow)) { images.glow = sheet((one) => one.glow); channels.emissive = "glow"; }
  if (margin) { bleed(images.color); if (images.normal) bleed(images.normal); }

  const source = (map: string): Source => ({
    license, origin: `Sculpted by ${origin.script}`, generator: "sculpt", version: "1", params: { ...origin, map },
    ...(map === "color" && Object.keys(channels).length > 0 && { channels }),
  });
  const cells: Record<string, SpriteSource> = {};
  jobs.forEach(({ sprite, pose, frame: k }, i) => {
    if (k > 0) return;
    const { frames = 1, fps, loop, points } = sprites[pose];
    const all = painted.slice(i, i + frames);
    cells[sprite] = {
      source: "color", cells: all.map((_, n) => i + n), ...(fps !== undefined && { fps }), ...(loop !== undefined && { loop }),
      ...(points && { points: Object.fromEntries(Object.keys(points).map((name) => [name, all.map((one) => ({ x: one.points[name].x - left, y: one.points[name].y - top }))])) }),
    };
  });
  return {
    manifest: {
      format: "arcane.assets", version: 1, id, frame, padding: 1, pivot: { x: -left, y: -top }, alpha: edges === "hard" ? "hard" : "soft",
      sources: Object.fromEntries(Object.keys(images).map((map) => [map, source(map)])), sprites: cells,
    },
    images,
  };
}
