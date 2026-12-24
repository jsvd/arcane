/**
 * SDF Primitives Demo
 *
 * Visual showcase of every SDF primitive rendered in a grid.
 * Each shape is labeled and rendered in a distinct color.
 * Purpose: visual verification that every SDF primitive port is correct.
 *
 * Run: arcane dev demos/sdf-primitives/sdf-primitives.ts
 */

import { drawText } from "../../runtime/rendering/index.ts";
import { createGame } from "../../runtime/game/index.ts";
import {
  sdfCircle,
  sdfBox,
  sdfRoundedBox,
  sdfEllipse,
  sdfSegment,
  sdfTriangle,
  sdfEgg,
  sdfHeart,
  sdfMoon,
  sdfHexagon,
  sdfPentagon,
  sdfStar,
  sdfCross,
  sdfRing,
  sdfEntity,
  flushSdfEntities,
} from "../../runtime/rendering/sdf.ts";

// --- Layout ---
const COLS = 5;
const ROWS = 4;
const CELL_W = 80;
const CELL_H = 75;
const MARGIN = 10;
const START_X = 40;
const START_Y = 40;

// Color palette for distinct shapes
const COLORS = [
  "#f49485", "#7dcbee", "#76e7b2", "#facd4b", "#cd9fdc",
  "#5adfcd", "#f4bb66", "#70bcdd", "#6dd7a5", "#c58dd7",
  "#53d0bf", "#eb9b00", "#e18272", "#738798", "#f9e345",
  "#bbc4c4", "#f560a7", "#00dfeb", "#ff9e66", "#b79c91",
];

// Define all primitives with their shapes and labels
const primitives: Array<{ label: string; shape: ReturnType<typeof sdfCircle> }> = [
  { label: "circle", shape: sdfCircle(20) },
  { label: "box", shape: sdfBox(30, 20) },
  { label: "rounded_box", shape: sdfRoundedBox(30, 20, 5) },
  { label: "ellipse", shape: sdfEllipse(28, 14) },
  { label: "segment", shape: sdfSegment({x: -15, y: -10}, {x: 15, y: 10}) },
  { label: "triangle", shape: sdfTriangle({x: 0, y: 18}, {x: -16, y: -10}, {x: 16, y: -10}) },
  { label: "egg", shape: sdfEgg(16, 8) },
  { label: "heart", shape: sdfHeart(16) },
  { label: "moon", shape: sdfMoon(8, 18, 14) },
  { label: "hexagon", shape: sdfHexagon(18) },
  { label: "pentagon", shape: sdfPentagon(18) },
  { label: "star(5)", shape: sdfStar(18, 5, 0.4) },
  { label: "star(6)", shape: sdfStar(18, 6, 0.5) },
  { label: "cross", shape: sdfCross(20, 6, 2) },
  { label: "ring", shape: sdfRing(16, 3) },
];

// Create SDF entities in a grid
for (let i = 0; i < primitives.length; i++) {
  const col = i % COLS;
  const row = Math.floor(i / COLS);
  const x = START_X + col * CELL_W + CELL_W / 2;
  const y = START_Y + row * CELL_H + CELL_H / 2;

  sdfEntity({
    shape: primitives[i].shape,
    fill: { type: "solid", color: COLORS[i % COLORS.length] },
    position: { x, y },
    layer: 0,
  });
}

// Game setup
const game = createGame({
  background: { r: 69 / 255, g: 69 / 255, b: 83 / 255 },
});

game.onFrame((_ctx) => {
  flushSdfEntities();

  // Draw labels for each primitive
  for (let i = 0; i < primitives.length; i++) {
    const col = i % COLS;
    const row = Math.floor(i / COLS);
    const x = START_X + col * CELL_W + CELL_W / 2;
    const y = START_Y + row * CELL_H - 2;

    drawText(primitives[i].label, x - primitives[i].label.length * 3, y, {
      tint: { r: 0.85, g: 0.85, b: 0.85, a: 1 },
    });
  }

  // Title
  drawText("SDF Primitives Gallery", 120, START_Y + ROWS * CELL_H + 10, {
    tint: { r: 1, g: 1, b: 1, a: 1 },
  });
});
