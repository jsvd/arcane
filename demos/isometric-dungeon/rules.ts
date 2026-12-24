/** The rules of the dungeon: where the player can walk, how fast, and which coins are left. */
import { findPath } from "../../runtime/pathfinding/index.ts";
import { isoToWorld } from "../../runtime/rendering/index.ts";
import { defineGame } from "../../runtime/sim/index.ts";
import { TILE_UNITS, occupants, supports, tileArea } from "../../runtime/spatial/index.ts";
import type { IsoView, Volume } from "../../runtime/spatial/index.ts";

export const MAP_W = 16;
export const MAP_H = 16;

export const ISO_CONFIG: IsoView = {
  tileW: 64,  // Diamond width
  tileH: 32,  // Diamond height (half of width)
  tileZ: 32,  // Pixels per tile width of height
};

export const TF = 0;
export const TW = 1;
export const TC = 2;

// prettier-ignore
export const mapData: number[][] = [
  [TW,TW,TW,TW,TW,TW,TW,TW,TW,TW,TW,TW,TW,TW,TW,TW],
  [TW,TF,TF,TF,TF,TF,TW,TF,TF,TF,TF,TF,TF,TF,TF,TW],
  [TW,TF,TF,TF,TF,TF,TW,TF,TF,TF,TF,TF,TF,TF,TF,TW],
  [TW,TF,TF,TC,TF,TF,TF,TF,TF,TC,TF,TF,TF,TF,TF,TW],
  [TW,TF,TF,TF,TF,TF,TF,TF,TF,TF,TF,TF,TC,TF,TF,TW],
  [TW,TF,TF,TF,TF,TF,TF,TF,TF,TF,TF,TF,TF,TF,TF,TW],
  [TW,TW,TW,TF,TF,TF,TW,TW,TW,TF,TF,TF,TF,TF,TF,TW],
  [TW,TF,TF,TF,TF,TF,TW,TF,TF,TF,TF,TW,TW,TW,TF,TW],
  [TW,TF,TF,TF,TF,TF,TW,TF,TF,TF,TF,TW,TF,TF,TF,TW],
  [TW,TF,TC,TF,TF,TF,TF,TF,TF,TF,TF,TF,TF,TF,TF,TW],
  [TW,TF,TF,TF,TF,TF,TF,TF,TF,TC,TF,TF,TF,TC,TF,TW],
  [TW,TF,TF,TF,TW,TW,TF,TF,TF,TF,TF,TF,TF,TF,TF,TW],
  [TW,TF,TF,TF,TW,TF,TF,TF,TF,TF,TF,TW,TF,TF,TF,TW],
  [TW,TF,TF,TF,TF,TF,TF,TC,TF,TF,TF,TW,TF,TF,TF,TW],
  [TW,TF,TF,TF,TF,TF,TF,TF,TF,TF,TF,TF,TF,TF,TF,TW],
  [TW,TW,TW,TW,TW,TW,TW,TW,TW,TW,TW,TW,TW,TW,TW,TW],
];

// Walls and crates stand on the ground. Their heights decide how they are drawn and what they block.
export const WALL_HEIGHT = TILE_UNITS;
export const CRATE_HEIGHT = TILE_UNITS * 3 / 4;
const PLAYER_HEIGHT = TILE_UNITS * 5 / 4;
export const EYE_HEIGHT = PLAYER_HEIGHT - TILE_UNITS / 8;
export const pixelsHigh = (height: number) => height / TILE_UNITS * ISO_CONFIG.tileZ;

export const ground: Volume = { id: "ground", area: tileArea(0, 0, MAP_W, MAP_H), bottom: -TILE_UNITS / 4, top: 0 };
export const obstacles: Volume[] = mapData.flatMap((row, gy) => row.flatMap((tile, gx) => tile === TF ? [] : [{
  id: `${tile === TW ? "wall" : "crate"}.${gx}.${gy}`,
  area: tileArea(gx, gy),
  bottom: 0,
  top: tile === TW ? WALL_HEIGHT : CRATE_HEIGHT,
}]));

export function isWalkable(gx: number, gy: number): boolean {
  const area = tileArea(gx, gy);
  return supports(ground, area) && occupants(obstacles, { area, bottom: 0, top: PLAYER_HEIGHT }).length === 0;
}

type Tile = { x: number; y: number };

export const COINS: readonly Tile[] = [
  [2, 1], [5, 2], [8, 1], [13, 2], [1, 5], [7, 4], [14, 5], [2, 8], [8, 7], [14, 8], [5, 10], [12, 12], [1, 14], [9, 14], [14, 14],
].map(([x, y]) => ({ x, y }));

/** `tile` is the last tile that the player reached. `x` and `y` are in pixels, on the way to the first tile of `path`. */
export type Player = { tile: Tile; x: number; y: number; path: Tile[] };
export type DungeonState = { player: Player; coins: readonly Tile[] };

export const TICK_RATE = 60;
const SPEED = 150; // Pixels per second
const START = { x: 1, y: 1 };
const DIRECTIONS = { up: { x: 0, y: -1 }, left: { x: -1, y: 0 }, down: { x: 0, y: 1 }, right: { x: 1, y: 0 } };
export type Direction = keyof typeof DIRECTIONS;

const newGame = (): DungeonState => ({
  player: { tile: START, ...isoToWorld(START.x, START.y, ISO_CONFIG), path: [] },
  coins: COINS,
});

/** Follow the path for some seconds, at most to the next tile. */
export function walk(player: Player, seconds: number): Player {
  const [next, ...path] = player.path;
  if (!next) return player;
  const goal = isoToWorld(next.x, next.y, ISO_CONFIG);
  const [dx, dy] = [goal.x - player.x, goal.y - player.y];
  const distance = Math.sqrt(dx * dx + dy * dy);
  if (distance < SPEED * seconds) return { tile: next, ...goal, path };
  return { ...player, x: player.x + (dx / distance) * SPEED * seconds, y: player.y + (dy / distance) * SPEED * seconds };
}

const pathGrid = { width: MAP_W, height: MAP_H, isWalkable };
const pathTo = ({ player }: DungeonState, goal: Tile) => isWalkable(goal.x, goal.y) ? findPath(pathGrid, player.tile, goal).path.slice(1) : [];
const neighbor = ({ tile }: Player, direction: Direction): Tile =>
  ({ x: tile.x + DIRECTIONS[direction].x, y: tile.y + DIRECTIONS[direction].y });

export const dungeon = defineGame({
  id: "isometric-dungeon",
  revision: 1,
  tickRate: TICK_RATE,
  setup: newGame,
  actions: {
    goTo: {
      description: "Walk to a tile, around walls and crates",
      args: { x: "int", y: "int" },
      choices: ({ coins }) => coins,
      available: (state, goal) => pathTo(state, goal).length > 0 || `There is no way to ${goal.x}, ${goal.y}`,
      run: (state, goal) => ({ ...state, player: { ...state.player, path: pathTo(state, goal) } }),
    },
    walk: {
      description: "Walk to the center of the next tile",
      args: { direction: Object.keys(DIRECTIONS) as Direction[] },
      available({ player }, { direction }) {
        const next = neighbor(player, direction);
        return player.path.length > 0 ? "Still walking" : isWalkable(next.x, next.y) || "The way is blocked";
      },
      run: (state, { direction }) => ({ ...state, player: { ...state.player, path: [neighbor(state.player, direction)] } }),
    },
    restart: { description: "Start again", run: newGame },
  },
  systems: [{
    id: "walk",
    run(state) {
      const player = walk(state.player, 1 / TICK_RATE);
      const onCoin = state.coins.some(({ x, y }) => x === player.tile.x && y === player.tile.y);
      return { player, coins: onCoin ? state.coins.filter(({ x, y }) => x !== player.tile.x || y !== player.tile.y) : state.coins };
    },
  }],
});
