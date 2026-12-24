/**
 * Two people cross at one tile: one walks under a bridge, the other over it. A fence stands in front.
 * bridge.test.ts and scripts/check-stacked-floors.mjs compare what is drawn with bridge-frames.ts.
 */
import { drawOrder, tileArea, tileParts, TILE_UNITS as T } from "../../runtime/spatial/index.ts";
import type { Volume } from "../../runtime/spatial/index.ts";
import { drawBox } from "./box-sprites.ts";
import { RUIN_VIEW } from "./ruin.ts";

/** Each has a color of its own, made of full channels, and a letter in bridge-frames.ts. */
export const COLORS: Record<string, [r: number, g: number, b: number]> = {
  yard: [0, 0, 1], bridge: [0, 1, 0], under: [1, 0, 0], over: [1, 1, 0], fence: [1, 0, 1],
};

const person = (id: string, gx: number, gy: number, feet: number): Volume =>
  ({ id, area: { x0: gx * T + 16, y0: gy * T + 16, x1: gx * T + 48, y1: gy * T + 48 }, bottom: feet, top: feet + 96 });

/** From 0 to 1. At 0.5 both are on tile (3, 4). */
export const bridgeAt = (time: number): Volume[] => [
  { id: "yard", area: tileArea(0, 0, 6, 6), bottom: -16, top: 0 },
  { id: "bridge", area: tileArea(3, 0, 2, 6), bottom: 2 * T - 16, top: 2 * T },
  { id: "fence", area: { ...tileArea(1, 5, 3), y1: 5 * T + 16 }, bottom: 0, top: T },
  person("under", 2 + 2 * time, 4, 0),
  person("over", 3, 3 + 2 * time, 2 * T),
];

export function drawBridge(time: number, layer: number): void {
  const parts = bridgeAt(time).flatMap((volume) => volume.id === "under" || volume.id === "over" ? [volume] : tileParts(volume));
  drawOrder(parts, RUIN_VIEW).forEach((depth, i) => {
    const [r, g, b] = COLORS[parts[i].id];
    drawBox(parts[i], { tint: { r, g, b, a: 1 }, layer, depth, gaps: parts[i].id === "fence" });
  });
}

/** Where bridge-frames.ts looks: the middle of every fourth pixel across and every eighth down. */
export const SAMPLES = { x: -190.5, y: -76.5, columns: 96, rows: 33, across: 4, down: 8 };
/** The times of the three frames. */
export const TIMES = [0, 0.5, 1];

/** A frame as text, one letter for each sample. Dots are empty. */
export function frameText(at: (x: number, y: number) => string | undefined): string {
  const { x, y, columns, rows, across, down } = SAMPLES;
  return Array.from({ length: rows }, (_, row) => Array.from({ length: columns }, (_, column) =>
    at(x + column * across, y + row * down)?.[0] ?? ".").join("")).join("\n");
}

/** The name of what has this color, light or dark. */
export const namedColor = (...channels: number[]): string | undefined =>
  Object.keys(COLORS).find((id) => COLORS[id].every((full, i) => (full > 0) === (channels[i] > 0)));
