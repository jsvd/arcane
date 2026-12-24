/**
 * Hex Strategy — Phase 24 Demo
 *
 * Hex grid with terrain types, unit selection, movement range highlight,
 * and click-to-move hex pathfinding.
 *
 * Controls:
 * - Click: Select unit / move selected unit
 * - Z/X: Zoom in/out
 * - R: Reset game
 */

import {
  drawSprite,
  setCamera,
  getCamera,
  isKeyPressed,
  isMouseButtonPressed,
  createSolidTexture,
  followTargetSmooth,
  getMouseWorldPosition,
  getViewportSize,
  hex,
  hexEqual,
  hexToWorld,
  worldToHex,
  hexVertices,
} from "../../runtime/rendering/index.ts";
import type { HexConfig } from "../../runtime/rendering/index.ts";
import { registerAgent } from "../../runtime/agent/index.ts";
import { createGame, hud } from "../../runtime/game/index.ts";
import { createWorld, step } from "../../runtime/sim/index.ts";
import type { ActionOf, StepResult } from "../../runtime/sim/index.ts";
import { rgb, drawPolygon } from "../../runtime/ui/index.ts";
import { canMove, hashHex, hexKey, hexStrategy, pathOf, reachable, terrain, TERRAIN_COST } from "./rules.ts";
import type { TerrainType, Unit } from "./rules.ts";

// --- Hex config ---
const HEX_SIZE = 32;
const CONFIG: HexConfig = { hexSize: HEX_SIZE, orientation: "pointy" };

// --- Colors ---
const COL_GRASS = rgb(90, 160, 70);
const COL_GRASS_DARK = rgb(70, 130, 55);
const COL_FOREST = rgb(40, 100, 35);
const COL_FOREST_TREE = rgb(30, 80, 25);
const COL_MOUNTAIN = rgb(140, 130, 120);
const COL_MOUNTAIN_PEAK = rgb(200, 195, 190);
const COL_WATER = rgb(50, 100, 200);
const COL_WATER_SHINE = rgb(80, 140, 230);
const COL_SAND = rgb(220, 200, 150);

// --- Textures ---
const TEX_FOREST_TREE = createSolidTexture("forest_tree", COL_FOREST_TREE);
const TEX_MOUNTAIN_PEAK = createSolidTexture("mountain_peak", COL_MOUNTAIN_PEAK);
const TEX_WATER_SHINE = createSolidTexture("water_shine", COL_WATER_SHINE);

// Unit textures
const TEX_UNIT_BODY = createSolidTexture("unit_body", rgb(50, 120, 220));
const TEX_UNIT_HEAD = createSolidTexture("unit_head", rgb(230, 190, 150));
const TEX_UNIT_ENEMY = createSolidTexture("unit_enemy", rgb(200, 50, 50));
const TEX_UNIT_ENEMY_HEAD = createSolidTexture("unit_enemy_head", rgb(180, 140, 110));

// UI textures
const TEX_PATH_DOT = createSolidTexture("path_dot", rgb(255, 255, 100));
const TEX_SELECT = createSolidTexture("select", rgb(255, 220, 50));
const TEX_HUD_BG = createSolidTexture("hud_bg", rgb(20, 15, 30));
const TEX_WHITE = createSolidTexture("white", rgb(255, 255, 255));
const TEX_BLACK = createSolidTexture("black", rgb(0, 0, 0));

// --- State ---
let world = createWorld(hexStrategy, { seed: 1 });
/** Its place in `units`. */
let selected: number | null = null;
let zoom = 1.0;

/** The only place where the live world changes, for clicks and agents. */
function commit(result: StepResult<typeof hexStrategy>): void {
  world = result.world;
  selected = null;
}
const act = (action: ActionOf<typeof hexStrategy>): void => commit(step(hexStrategy, world, [action]));

registerAgent({ game: hexStrategy, world: () => world, commit, probes: { selected: () => selected, camera: getCamera } });

// --- Camera ---
const { width: vpW, height: vpH } = getViewportSize();
setCamera(-vpW / 2, -vpH / 2, 1.0);

const underMouse = () => {
  const { x, y } = getMouseWorldPosition();
  return worldToHex(x, y, CONFIG);
};

// --- Input ---
function handleInput(): void {
  if (isKeyPressed("z")) zoom = Math.min(zoom * 1.3, 3.0);
  if (isKeyPressed("x")) zoom = Math.max(zoom / 1.3, 0.4);
  if (isKeyPressed("r")) {
    zoom = 1.0;
    act({ type: "restart" });
  }
  if (isMouseButtonPressed(0)) {
    const { q, r } = underMouse();
    const clicked = world.state.units.findIndex((unit) => unit.q === q && unit.r === r && canMove(unit));
    if (clicked >= 0) selected = clicked;
    else if (selected !== null) act({ type: "move", unit: selected, q, r });
  }
}

// --- Rendering ---

function drawHexCell(q: number, r: number, t: TerrainType): void {
  const world = hexToWorld(hex(q, r), CONFIG);
  const verts = hexVertices(world.x, world.y, HEX_SIZE, CONFIG.orientation);
  const layer = 0;

  // Base terrain hexagon
  switch (t) {
    case "grass": {
      const col = ((q + r) % 2 === 0) ? COL_GRASS : COL_GRASS_DARK;
      drawPolygon(verts, { color: col, layer });
      break;
    }
    case "forest": {
      drawPolygon(verts, { color: COL_FOREST, layer });
      // Tree sprites
      const h = hashHex(q, r, 100);
      const treeX = world.x - 6 + h * 4;
      const treeY = world.y - 12;
      drawSprite({ textureId: TEX_FOREST_TREE, x: treeX - 4, y: treeY, w: 8, h: 12, layer: 2 });
      drawSprite({ textureId: TEX_FOREST_TREE, x: treeX + 4, y: treeY + 3, w: 6, h: 10, layer: 2 });
      break;
    }
    case "mountain": {
      drawPolygon(verts, { color: COL_MOUNTAIN, layer });
      // Peak
      drawSprite({ textureId: TEX_MOUNTAIN_PEAK, x: world.x - 8, y: world.y - 16, w: 16, h: 10, layer: 2 });
      break;
    }
    case "water": {
      drawPolygon(verts, { color: COL_WATER, layer });
      // Shine
      const shine = Math.sin(Date.now() / 800 + q * 0.5 + r * 0.3) * 0.3 + 0.3;
      drawSprite({ textureId: TEX_WATER_SHINE, x: world.x - 8, y: world.y - 4, w: 16, h: 6, layer: 1, opacity: shine });
      break;
    }
    case "sand": {
      drawPolygon(verts, { color: COL_SAND, layer });
      break;
    }
  }
}

function drawUnit(u: Unit, isSelected: boolean): void {
  const layer = 100;
  const { x, y } = hexToWorld(hex(u.q, u.r), CONFIG);
  const bodyTex = u.team === "player" ? TEX_UNIT_BODY : TEX_UNIT_ENEMY;
  const headTex = u.team === "player" ? TEX_UNIT_HEAD : TEX_UNIT_ENEMY_HEAD;

  // Selection indicator
  if (isSelected) {
    drawSprite({ textureId: TEX_SELECT, x: x - 12, y: y - 2, w: 24, h: 8, layer: layer - 2, opacity: 0.6 });
  }

  // Shadow
  drawSprite({ textureId: TEX_BLACK, x: x - 8, y: y - 2, w: 16, h: 6, layer: layer - 1, opacity: 0.3 });

  // Body
  drawSprite({ textureId: bodyTex, x: x - 6, y: y - 20, w: 12, h: 18, layer });

  // Head
  drawSprite({ textureId: headTex, x: x - 5, y: y - 28, w: 10, h: 10, layer: layer + 1 });

  // Moved indicator (dimmed)
  if (u.moved && u.team === "player") {
    drawSprite({ textureId: TEX_BLACK, x: x - 8, y: y - 30, w: 16, h: 30, layer: layer + 2, opacity: 0.4 });
  }
}

function drawReachableHighlight(unit: Unit, cells: Map<string, number>): void {
  for (const [key, remaining] of cells) {
    const [q, r] = key.split(",").map(Number);
    if (q === unit.q && r === unit.r) continue;
    const world = hexToWorld(hex(q, r), CONFIG);
    const verts = hexVertices(world.x, world.y, HEX_SIZE, CONFIG.orientation);
    const col = rgb(80, 220, 120);
    col.a = 0.15 + (remaining / unit.movement) * 0.15;
    drawPolygon(verts, { color: col, layer: 50 });
  }
}

function drawPathPreview(unit: Unit, cells: Map<string, number>): void {
  const goal = underMouse();
  if (!cells.has(hexKey(goal.q, goal.r))) return;
  pathOf(world.state, unit, goal).path.slice(1).forEach((cell, i) => {
    const at = hexToWorld(cell, CONFIG);
    const opacity = 0.5 + Math.sin(Date.now() / 200 + i + 1) * 0.2;
    drawSprite({ textureId: TEX_PATH_DOT, x: at.x - 4, y: at.y - 4, w: 8, h: 8, layer: 60, opacity });
  });
}

function drawHoverHighlight(): void {
  const hoverHex = underMouse();
  if (terrain.has(hexKey(hoverHex.q, hoverHex.r))) {
    const world = hexToWorld(hoverHex, CONFIG);
    const verts = hexVertices(world.x, world.y, HEX_SIZE, CONFIG.orientation);
    const col = rgb(100, 200, 255);
    col.a = 0.15;
    drawPolygon(verts, { color: col, layer: 40 });
  }
}

function drawHUD(): void {
  // HUD background
  drawSprite({ textureId: TEX_BLACK, x: 5, y: 5, w: 282, h: 54, layer: 90, opacity: 0.6, screenSpace: true });
  drawSprite({ textureId: TEX_HUD_BG, x: 6, y: 6, w: 280, h: 52, layer: 91, opacity: 0.85, screenSpace: true });

  const { units, turn } = world.state;
  const players = units.filter(({ team }) => team === "player");
  const statusText = selected !== null
    ? `Selected: Unit (mv=${units[selected].movement})`
    : `Turn ${turn} | ${players.filter(canMove).length}/${players.length} units ready`;

  hud.text(statusText, 12, 12, { scale: 1 });

  // Terrain info
  const hoverHex = underMouse();
  const t = terrain.get(hexKey(hoverHex.q, hoverHex.r));
  const terrainText = t ? `Hex(${hoverHex.q},${hoverHex.r}) ${t} cost=${TERRAIN_COST[t]}` : "";

  hud.text(terrainText, 12, 28, {
    scale: 0.8,
    tint: { r: 0.7, g: 0.7, b: 0.7, a: 1 },
  });
}

function render(): void {
  const { units } = world.state;

  // Draw terrain
  for (const [key, t] of terrain) {
    const [q, r] = key.split(",").map(Number);
    drawHexCell(q, r, t);
  }

  // Draw reachable highlight
  if (selected !== null) {
    const cells = reachable(world.state, units[selected]);
    drawReachableHighlight(units[selected], cells);
    drawPathPreview(units[selected], cells);
  }

  // Hover highlight
  drawHoverHighlight();

  // Draw units
  units.forEach((unit, i) => drawUnit(unit, i === selected));

  // HUD
  drawHUD();
}

// --- Camera follow ---
function updateCamera(): void {
  if (selected !== null) {
    const { q, r } = world.state.units[selected];
    const { x, y } = hexToWorld(hex(q, r), CONFIG);
    followTargetSmooth(x, y, zoom, 0.03);
  } else {
    const cam = getCamera();
    setCamera(cam.x, cam.y, zoom);
  }
}

// --- Game bootstrap ---
const game = createGame({
  name: "hex-strategy",
  background: { r: 13 / 255, g: 20 / 255, b: 38 / 255 },
});

game.onFrame(() => {
  handleInput();
  updateCamera();
  render();
});
