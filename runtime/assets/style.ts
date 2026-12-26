/**
 * How the pictures of a game look, said once in `style.json`, and whether a picture fits. Only what can be measured without
 * doubt: edges, colors and the line around things. Whether something is beautiful, only a person can tell.
 */
import { AssetError } from "./manifest.ts";
import type { Image } from "./image.ts";

export type Style = Readonly<{
  /** `hard` for pixel art: every pixel is there or not. `smooth` for all else. */
  edges?: "hard" | "smooth";
  /** The line around everything. `#rrggbb`, and its width in pixels, by default 1. */
  outline?: Readonly<{ color: string; width?: number }>;
  /** Every color that a picture may have, as `#rrggbb`. Only for pixel art, because painted things have thousands. */
  palette?: readonly string[];
  /** Pictures that are different on purpose, by the end of their path, with the reason. */
  exceptions?: Readonly<Record<string, string>>;
}>;

const COLOR = /^#[0-9a-f]{6}$/i;
const numberOf = (color: string): number => parseInt(color.slice(1), 16);
const textOf = (color: number): string => `#${color.toString(16).padStart(6, "0")}`;
export const rgbOf = (color: string): [number, number, number] => { const n = numberOf(color); return [n >> 16, (n >> 8) & 255, n & 255]; };

/** Read `style.json`. Names every mistake. */
export function parseStyle(text: string): Style {
  let style: Record<string, any>;
  try {
    style = JSON.parse(text);
  } catch (error) {
    throw new AssetError([`style.json: ${(error as Error).message}`]);
  }
  const problems: string[] = [];
  for (const key of Object.keys(style)) if (!["edges", "outline", "palette", "exceptions"].includes(key)) problems.push(`style.json: unknown field "${key}". Expected edges, outline, palette, exceptions`);
  const { edges, outline, palette, exceptions } = style;
  if (edges !== undefined && edges !== "hard" && edges !== "smooth") problems.push(`style.json: edges must be "hard" or "smooth"`);
  if (outline !== undefined && !(COLOR.test(outline?.color) && (outline.width === undefined || outline.width > 0))) problems.push(`style.json: outline must be like { "color": "#221a2c", "width": 1 }`);
  if (palette !== undefined && !(Array.isArray(palette) && palette.length > 0 && palette.every((color) => COLOR.test(color)))) problems.push(`style.json: palette must be a list of colors like "#221a2c"`);
  if (palette !== undefined && edges !== "hard") problems.push(`style.json: a palette needs "edges": "hard", because smooth edges mix colors`);
  if (exceptions !== undefined && !(exceptions && typeof exceptions === "object" && Object.values(exceptions).every((reason) => typeof reason === "string" && reason !== ""))) problems.push(`style.json: exceptions must give a reason for each file, like { "shadow.png": "Soft on purpose" }`);
  if (problems.length) throw new AssetError(problems);
  return style as Style;
}

/** How far two colors are apart for the eye. 0 is the same, 0.1 is easy to see, 1 is black against white. */
function apart(a: number, b: number): number {
  const lab = (color: number) => {
    const [r, g, bl] = [color >> 16, (color >> 8) & 255, color & 255].map((value) => { const v = value / 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; });
    const l = Math.cbrt(0.4122 * r + 0.5363 * g + 0.0514 * bl), m = Math.cbrt(0.2119 * r + 0.6807 * g + 0.1074 * bl), s = Math.cbrt(0.0883 * r + 0.2817 * g + 0.63 * bl);
    return [0.2105 * l + 0.7936 * m - 0.0041 * s, 1.978 * l - 2.4286 * m + 0.4506 * s, 0.0259 * l + 0.7828 * m - 0.8087 * s];
  };
  const [x, y] = [lab(a), lab(b)];
  return Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2]);
}

export type Look = Readonly<{
  /** Half transparent pixels, for each pixel of the edge. 0 in pixel art, about 0.8 where something was painted. */
  soft: number;
  /** Whether there is an edge at all. A floor or a sky fills its picture. */
  edge: number;
  /** Pixels of the edge by their color. */
  line: ReadonlyMap<number, number>;
  /** All pixels that are not transparent, by their color. */
  colors: ReadonlyMap<number, number>;
}>;

/** Look at a picture. */
export function lookOf({ width, height, data }: Image): Look {
  const alpha = (x: number, y: number) => (x < 0 || y < 0 || x >= width || y >= height ? -1 : data[(y * width + x) * 4 + 3]);
  const colors = new Map<number, number>(), line = new Map<number, number>();
  const count = (map: Map<number, number>, color: number) => map.set(color, (map.get(color) ?? 0) + 1);
  let half = 0, edge = 0;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const a = alpha(x, y);
      if (a === 0) continue;
      const i = (y * width + x) * 4, color = (data[i] << 16) | (data[i + 1] << 8) | data[i + 2];
      if (a < 255) half++;
      if (a < 128) continue;
      count(colors, color);
      // The border of the file is no edge, because frames are cut there
      if ([alpha(x - 1, y), alpha(x + 1, y), alpha(x, y - 1), alpha(x, y + 1)].some((next) => next >= 0 && next < 128)) { edge++; count(line, color); }
    }
  }
  return { soft: edge ? half / edge : 0, edge, line, colors };
}

/** Below this, an edge pixel has the color of the outline. Between its shades there is room for the mixing at a soft edge. */
const SAME = 0.12;
/** How much of the edge must have it. What glows, and what lies on the floor, breaks the line here and there. */
const LINED = 0.6;

/** What does not fit, in words. Empty if all of it does. */
export function styleProblems({ edges, outline, palette }: Style, look: Look): string[] {
  const problems: string[] = [], { soft, edge, line, colors } = look;
  if (edges === "hard" && soft > 0.02) problems.push(`its edges are smooth: ${Math.round(soft * 100)} half transparent pixels for 100 of the edge`);
  if (edges === "smooth" && edge > 20 && soft < 0.02) problems.push("its edges are hard, like those of pixel art");
  if (outline && edge > 20) {
    const wanted = numberOf(outline.color), has = [...line].reduce((sum, [color, many]) => sum + (apart(color, wanted) < SAME ? many : 0), 0) / edge;
    if (has < LINED) problems.push(`only ${Math.round(has * 100)}% of its edge has the outline ${outline.color}`);
  }
  if (palette) {
    const known = new Set(palette.map(numberOf)), strange = [...colors].filter(([color]) => !known.has(color)).sort((a, b) => b[1] - a[1]);
    if (strange.length) problems.push(`it has ${strange.length} ${strange.length === 1 ? "color that is" : "colors that are"} not in the palette: ${strange.slice(0, 3).map(([color]) => textOf(color)).join(", ")}${strange.length > 3 ? " and more" : ""}`);
  }
  return problems;
}

/** The reason why a picture is different on purpose, or undefined. */
export const exceptionOf = ({ exceptions = {} }: Style, path: string): string | undefined =>
  Object.entries(exceptions).find(([end]) => path === end || path.endsWith(`/${end}`))?.[1];
