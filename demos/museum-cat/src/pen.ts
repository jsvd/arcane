/** Writes and draws on the glass, or in the world if `world` is set: the letters of the game, and plates with round corners. */
import { drawMesh, drawSprite, drawText, loadMSDFFont, loadTexture, measureText } from "../../../runtime/rendering/index.ts";
import type { MSDFFont } from "../../../runtime/rendering/index.ts";
import type { MeshGeometry } from "../../../runtime/rig/index.ts";
import { rgb } from "../../../runtime/ui/index.ts";
import type { Color } from "../../../runtime/ui/index.ts";
import { BOLD_LETTERS, LETTERS, LINE } from "./letters.ts";

/** The colors of everything that is written. */
export const NIGHT = rgb(25, 25, 42);
export const INK = rgb(52, 40, 46);
export const SOFT = rgb(122, 104, 100);
export const PAPER = rgb(250, 243, 226);
export const SHADE = rgb(226, 212, 184);
export const BRASS = rgb(196, 160, 92);
export const GOLD = rgb(255, 204, 92);
export const PALE = rgb(206, 210, 236);

export type Box = Readonly<{ x: number; y: number; w: number; h: number }>;
export const holds = ({ x, y, w, h }: Box, at: Readonly<{ x: number; y: number }>): boolean => at.x >= x && at.x < x + w && at.y >= y && at.y < y + h;

let thin: MSDFFont | undefined, thick: MSDFFont | undefined;
const letters = (bold = false): MSDFFont => bold
  ? (thick ??= loadMSDFFont("../assets/letters-bold.png", BOLD_LETTERS))
  : (thin ??= loadMSDFFont("../assets/letters.png", LETTERS));

/** Height of a line of this size. Capitals take two thirds of it. */
export type Script = Readonly<{
  size: number; tint?: Color; layer: number; align?: "left" | "center" | "right"; world?: boolean;
  /** Letters with a thicker pen, for titles. They are a font of their own, because they also need more room than an outline would give them. */
  bold?: boolean;
}>;

export const widthOf = (text: string, size: number, bold = false): number => measureText(text, { msdfFont: letters(bold), scale: size / LINE }).width;

/** Writes one line. `y` is the middle of its capitals. */
export function write(text: string, x: number, y: number, { size, tint = INK, layer, align = "left", world = false, bold = false }: Script): void {
  const left = align === "left" ? x : x - widthOf(text, size, bold) / (align === "center" ? 2 : 1);
  drawText(text, left, y - size * 0.43, { msdfFont: letters(bold), scale: size / LINE, tint, layer, screenSpace: !world });
}

/** The lines of a text that is not wider than this. */
export function linesOf(text: string, size: number, width: number): string[] {
  const lines: string[] = [];
  for (const word of text.split(" ")) {
    const longer = lines.length > 0 ? `${lines[lines.length - 1]} ${word}` : word;
    if (lines.length > 0 && widthOf(longer, size) <= width) lines[lines.length - 1] = longer;
    else lines.push(word);
  }
  return lines;
}

/** White discs with a smooth edge, so many pixels wide. Their quarters are the corners of all plates. */
const DISCS = { small: 48, middle: 96, large: 192 } as const;
const disc = (size: keyof typeof DISCS): number => loadTexture(`../assets/disc-${DISCS[size]}.png`, { filtering: "linear" });
const discFor = (radius: number, world = false): number => disc(world ? "middle" : radius > 24 ? "large" : "small");

type Paint = Readonly<{ color: Color; layer: number; opacity?: number }>;

/** A disc, smooth at any size and also when it is half clear. Shapes of the engine had hard edges when this was made. */
export function spot(x: number, y: number, radius: number, { color, layer, opacity = 1, world = false }: Paint & { world?: boolean }): void {
  drawSprite({ textureId: discFor(radius, world), x: x - radius, y: y - radius, w: radius * 2, h: radius * 2, tint: color, opacity, layer, screenSpace: !world });
}

/** How many different pieces of a disc there are. */
const PIECES = 60;
const pieces = new Map<number, MeshGeometry>();
/** A piece of a disc in the world, like one of a cake: from the top on to the right, `part` from 0 to 1. */
export function slice(x: number, y: number, radius: number, part: number, { color, layer, opacity = 1 }: Paint): void {
  const many = Math.round(Math.min(1, Math.max(0, part)) * PIECES);
  if (many === 0) return;
  let mesh = pieces.get(many);
  if (!mesh) {
    // Its rim is a little outside of the disc, so that the smooth edge of the picture is the edge.
    const rim = Array.from({ length: many + 1 }, (_, i) => { const a = (i / PIECES) * 2 * Math.PI; return [1.02 * Math.sin(a), -1.02 * Math.cos(a)]; });
    const points = [[0, 0], ...rim].flat();
    mesh = {
      positions: Float32Array.from(points), uvs: Float32Array.from(points, (p) => Math.min(1, Math.max(0, (p + 1) / 2))),
      indices: Uint16Array.from(Array.from({ length: many }, (_, i) => [0, i + 1, i + 2]).flat()),
    };
    pieces.set(many, mesh);
  }
  drawMesh(mesh, { textureId: disc("middle"), x, y, scale: radius, tint: color, opacity, layer });
}

/** A plate on the glass with round corners. */
export function plate({ x, y, w, h }: Box, radius: number, { color, layer, opacity = 1 }: Paint): void {
  const r = Math.min(radius, w / 2, h / 2);
  const columns = [[x, r, 0, 0.5], [x + r, w - 2 * r, 0.5, 0], [x + w - r, r, 0.5, 0.5]] as const;
  const rows = [[y, r, 0, 0.5], [y + r, h - 2 * r, 0.5, 0], [y + h - r, r, 0.5, 0.5]] as const;
  for (const [px, pw, u, uw] of columns) for (const [py, ph, v, vh] of rows) {
    if (pw <= 0 || ph <= 0) continue;
    drawSprite({ textureId: discFor(r), x: px, y: py, w: pw, h: ph, uv: { x: u, y: v, w: uw, h: vh }, tint: color, opacity, layer, screenSpace: true });
  }
}

/** Loads letters and discs before the first frame. */
export const loadLetters = (): void => { letters(); letters(true); for (const size of Object.keys(DISCS) as (keyof typeof DISCS)[]) disc(size); };
