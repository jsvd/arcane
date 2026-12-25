import { GRASS, isBetweenWaves, isOver, ROAD, routeOf, towerDefense, TOWER_COSTS, TOWER_STATS } from "./tower-defense.ts";
import type { TowerType } from "./tower-defense.ts";
import { registerAgent } from "../../runtime/agent/index.ts";
import { createTicker, createWorld, step } from "../../runtime/sim/index.ts";
import type { StepResult } from "../../runtime/sim/index.ts";
import {
  setCamera, isKeyPressed, getMouseWorldPosition,
  drawSprite, getViewportSize,
} from "../../runtime/rendering/index.ts";
import { drawBar, Colors } from "../../runtime/ui/index.ts";
import { rgb } from "../../runtime/ui/types.ts";
import { createGame, hud } from "../../runtime/game/index.ts";
import type { Color } from "../../runtime/ui/types.ts";

/** Text in the colors of the palette, but paler. */
const TEXT_GOLD = rgb(255, 236, 0);
const TEXT_INFO = rgb(170, 231, 243);
const TEXT_LOSE = rgb(255, 124, 124);
const TEXT_SUCCESS = rgb(124, 231, 149);
const TEXT_WIN = rgb(124, 255, 170);

// --- Colors ---
const COL_ROAD = rgb(160, 130, 90);
const COL_GRASS = rgb(60, 130, 60);
const COL_BLOCKED = rgb(80, 80, 80);
const COL_TOWER_ARROW = rgb(50, 100, 200);
const COL_TOWER_SLOW = rgb(50, 200, 200);
const COL_TOWER_SPLASH = rgb(200, 50, 50);
const COL_ENEMY_BASIC = rgb(200, 50, 50);
const COL_ENEMY_FAST = rgb(255, 150, 50);
const COL_ENEMY_TANK = rgb(150, 50, 150);
const COL_RANGE = rgb(255, 255, 255);
const COL_ROUTE = rgb(235, 215, 175);
const COL_REFUSED = rgb(200, 60, 60);

const TILE_SIZE = 48;

const TOWER_COLOR: Record<TowerType, Color> = {
  arrow: COL_TOWER_ARROW,
  slow: COL_TOWER_SLOW,
  splash: COL_TOWER_SPLASH,
};

const ENEMY_COLOR: Record<string, Color> = {
  basic: COL_ENEMY_BASIC,
  fast: COL_ENEMY_FAST,
  tank: COL_ENEMY_TANK,
};

// --- State ---
const ticker = createTicker(towerDefense);
let world = createWorld(towerDefense, { seed: 1 });
/** The world one tick earlier, for drawing between the two. */
let previous = world;
let selectedTower: TowerType = "arrow";

/** The only place where the live world changes, for keys and agents. */
function commit(result: StepResult<typeof towerDefense>): void {
  previous = world;
  world = result.world;
}

registerAgent({
  game: towerDefense, world: () => world, commit,
  describe: (s) => `Wave: ${s.currentWave + 1}/${s.waves.length} | Gold: ${s.gold} | Lives: ${s.lives} | Score: ${s.score} | Towers: ${s.towers.length} | Enemies alive: ${s.enemies.filter((e) => e.alive).length} | Phase: ${s.phase}`,
});

// --- Camera (center the map in viewport) ---
const { mapWidth, mapHeight } = world.state;
const tdVp = getViewportSize();
setCamera((mapWidth * TILE_SIZE - tdVp.width) / 2, (mapHeight * TILE_SIZE - tdVp.height) / 2, 1);

const game = createGame();

// --- Game loop ---
game.onFrame(({ dt }) => {
  // --- Input ---
  if (isKeyPressed("1")) selectedTower = "arrow";
  if (isKeyPressed("2")) selectedTower = "slow";
  if (isKeyPressed("3")) selectedTower = "splash";

  const mouse = getMouseWorldPosition();
  const at = { x: Math.floor(mouse.x / TILE_SIZE), y: Math.floor(mouse.y / TILE_SIZE) };
  if (isKeyPressed("Space")) ticker.queue({ type: "placeTower", ...at, tower: selectedTower });
  if (isKeyPressed("s")) ticker.queue({ type: "sellTower", ...at });
  if (isKeyPressed("Enter")) ticker.queue({ type: "startWave" });
  if (isKeyPressed("r")) ticker.queue({ type: "restart" });
  ticker.advance(dt, (once) => commit(step(towerDefense, world, once)));

  const { state } = world;

  // --- Render ---

  // Grid
  for (let y = 0; y < state.mapHeight; y++) {
    for (let x = 0; x < state.mapWidth; x++) {
      const cell = state.cells[y][x];
      let col = COL_BLOCKED;
      if (cell === ROAD) col = COL_ROAD;
      else if (cell === GRASS) col = COL_GRASS;
      drawSprite({
        color: col,
        x: x * TILE_SIZE, y: y * TILE_SIZE,
        w: TILE_SIZE - 1, h: TILE_SIZE - 1,
        layer: 0,
      });
    }
  }

  // What would happen if a tower was built under the mouse? The rules answer: a step whose result is thrown away.
  const isOnMap = state.cells[at.y]?.[at.x] !== undefined;
  const preview = isOnMap && !isOver(state) ? step(towerDefense, world, [{ type: "placeTower", ...at, tower: selectedTower }]) : null;
  const refused = preview?.rejected[0]?.reason;

  // The way to the exit, as it is or as it would be
  for (const { x, y } of routeOf(preview && !refused ? preview.world.state : state)) {
    drawSprite({ color: COL_ROUTE, x: (x + 0.42) * TILE_SIZE, y: (y + 0.42) * TILE_SIZE, w: TILE_SIZE * 0.16, h: TILE_SIZE * 0.16, layer: 1 });
  }

  if (refused) {
    drawSprite({ color: COL_REFUSED, x: at.x * TILE_SIZE, y: at.y * TILE_SIZE, w: TILE_SIZE - 1, h: TILE_SIZE - 1, layer: 1, opacity: 0.5 });
  } else if (preview) {
    const range = TOWER_STATS[selectedTower].range * TILE_SIZE;
    drawSprite({
      color: COL_RANGE,
      x: at.x * TILE_SIZE + TILE_SIZE / 2 - range,
      y: at.y * TILE_SIZE + TILE_SIZE / 2 - range,
      w: range * 2, h: range * 2,
      layer: 1,
      tint: { r: 1, g: 1, b: 1, a: 0.15 },
    });
  }

  // Towers
  for (const tower of state.towers) {
    drawSprite({
      color: TOWER_COLOR[tower.type],
      x: tower.pos.x * TILE_SIZE + 4,
      y: tower.pos.y * TILE_SIZE + 4,
      w: TILE_SIZE - 8, h: TILE_SIZE - 8,
      layer: 2,
    });
  }

  // Enemies
  state.enemies.forEach((enemy, i) => {
    if (!enemy.alive) return;
    const before = previous.state.enemies[i]?.pos ?? enemy.pos;
    const x = (before.x + (enemy.pos.x - before.x) * ticker.fraction) * TILE_SIZE;
    const y = (before.y + (enemy.pos.y - before.y) * ticker.fraction) * TILE_SIZE;
    const size = enemy.type === "tank" ? 32 : enemy.type === "fast" ? 20 : 24;
    const offset = (TILE_SIZE - size) / 2;
    drawSprite({
      color: ENEMY_COLOR[enemy.type],
      x: x + offset, y: y + offset,
      w: size, h: size,
      layer: 3,
    });

    // Health bar (world-space, not HUD)
    if (enemy.hp < enemy.maxHp) {
      drawBar(
        x + 4, y - 6, TILE_SIZE - 8, 4,
        enemy.hp / enemy.maxHp,
        {
          fillColor: { r: 0.2, g: 0.8, b: 0.2, a: 1 },
          bgColor: { r: 0.5, g: 0.1, b: 0.1, a: 0.8 },
          layer: 4,
        },
      );
    }
  });

  // --- HUD (screen-space) ---
  const phaseText = isBetweenWaves(state) ? "BUILD" : state.phase.toUpperCase();

  hud.text(`${phaseText}  Wave: ${state.currentWave + 1}/${state.waves.length}`, 10, 10);

  hud.text(`Gold: ${state.gold}  Lives: ${state.lives}  Score: ${state.score}`, 10, 35, {
    tint: TEXT_GOLD,
  });

  // Selected tower
  const costStr = `[${selectedTower.toUpperCase()}] Cost: ${TOWER_COSTS[selectedTower]}`;
  hud.text(`Tower: ${costStr}  (1=Arrow 2=Slow 3=Splash)`, 10, 550, {
    scale: 1.5,
    tint: TEXT_INFO,
  });

  if (!isOver(state)) {
    hud.text(refused ?? (isBetweenWaves(state) ? "Space=Place  S=Sell  Enter=Start Wave" : "Space=Place, also in their way"), 10, 568, {
      scale: 1.5,
      tint: refused ? TEXT_LOSE : TEXT_SUCCESS,
    });
  }

  if (state.phase === "won") {
    hud.label("VICTORY! Press R to restart", 400 - 150, 300 - 20, {
      textColor: TEXT_WIN,
      bgColor: Colors.HUD_BG,
      padding: 12,
      scale: 3,
    });
  } else if (state.phase === "lost") {
    hud.label("DEFEATED! Press R to restart", 400 - 160, 300 - 20, {
      textColor: TEXT_LOSE,
      bgColor: Colors.HUD_BG,
      padding: 12,
      scale: 3,
    });
  }
});
