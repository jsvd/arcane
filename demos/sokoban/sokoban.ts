/**
 * Sokoban — Phase 1 Demo
 *
 * Validates: rules as data, undo, win detection. Runs headless — no renderer needed.
 *
 * State shape: a grid with walls, boxes, goals, and a player.
 * Undo keeps the old worlds. They share everything that did not change.
 */

import type { Vec2 } from "../../runtime/state/types.ts";
import { createWorld, defineGame, step } from "../../runtime/sim/index.ts";
import type { World } from "../../runtime/sim/index.ts";

// --- Types ---

export type Tile = "floor" | "wall";

export type SokobanState = {
  width: number;
  height: number;
  tiles: Tile[][];
  player: Vec2;
  boxes: Vec2[];
  goals: Vec2[];
  moves: number;
  won: boolean;
};

export type Direction = "up" | "down" | "left" | "right";

const DELTAS: Record<Direction, Vec2> = {
  up: { x: 0, y: -1 },
  down: { x: 0, y: 1 },
  left: { x: -1, y: 0 },
  right: { x: 1, y: 0 },
};

// --- Level parsing ---

/**
 * Parse a Sokoban level from text.
 *
 * Characters:
 *   # = wall
 *   . = goal
 *   @ = player
 *   $ = box
 *   * = box on goal
 *   + = player on goal
 *   (space) = floor
 */
export function parseLevel(text: string): SokobanState {
  const lines = text.split("\n").filter((l) => l.length > 0);
  const height = lines.length;
  const width = Math.max(...lines.map((l) => l.length));

  const tiles: Tile[][] = [];
  const boxes: Vec2[] = [];
  const goals: Vec2[] = [];
  let player: Vec2 = { x: 0, y: 0 };

  for (let y = 0; y < height; y++) {
    const row: Tile[] = [];
    for (let x = 0; x < width; x++) {
      const ch = lines[y][x] ?? " ";
      switch (ch) {
        case "#":
          row.push("wall");
          break;
        case ".":
          row.push("floor");
          goals.push({ x, y });
          break;
        case "@":
          row.push("floor");
          player = { x, y };
          break;
        case "$":
          row.push("floor");
          boxes.push({ x, y });
          break;
        case "*":
          row.push("floor");
          boxes.push({ x, y });
          goals.push({ x, y });
          break;
        case "+":
          row.push("floor");
          player = { x, y };
          goals.push({ x, y });
          break;
        default:
          row.push("floor");
          break;
      }
    }
    tiles.push(row);
  }

  return { width, height, tiles, player, boxes, goals, moves: 0, won: false };
}

// --- Movement logic ---

function addVec(a: Vec2, b: Vec2): Vec2 {
  return { x: a.x + b.x, y: a.y + b.y };
}

function vecEqual(a: Vec2, b: Vec2): boolean {
  return a.x === b.x && a.y === b.y;
}

function isWall(state: SokobanState, pos: Vec2): boolean {
  if (pos.y < 0 || pos.y >= state.height || pos.x < 0 || pos.x >= state.width) {
    return true;
  }
  return state.tiles[pos.y][pos.x] === "wall";
}

function hasBox(state: SokobanState, pos: Vec2): boolean {
  return state.boxes.some((b) => vecEqual(b, pos));
}

/** Why the player cannot move, or null. */
function blocked(state: SokobanState, direction: Direction): string | null {
  const delta = DELTAS[direction];
  const target = addVec(state.player, delta);
  if (isWall(state, target)) return "A wall is in the way";
  if (!hasBox(state, target)) return null;
  const pushTarget = addVec(target, delta);
  return isWall(state, pushTarget) || hasBox(state, pushTarget) ? "The box cannot move" : null;
}

export const sokoban = defineGame({
  id: "sokoban",
  revision: 1,
  turnBased: true,
  // createSokobanGame puts the chosen level in its place.
  setup: () => parseLevel("@"),
  actions: {
    move: {
      description: "Walk one tile, pushing the box there",
      args: { direction: ["up", "down", "left", "right"] },
      available(state, { direction }) {
        return state.won ? "The level is solved" : blocked(state, direction) ?? true;
      },
      run(state, { direction }): SokobanState {
        const delta = DELTAS[direction];
        const player = addVec(state.player, delta);
        const boxes = state.boxes.map((box) => (vecEqual(box, player) ? addVec(box, delta) : box));
        const won = state.goals.every((goal) => boxes.some((box) => vecEqual(box, goal)));
        return { ...state, player, boxes, moves: state.moves + 1, won };
      },
    },
  },
});

// --- Game controller ---

export type SokobanGame = {
  getState: () => SokobanState;
  move: (direction: Direction) => boolean;
  undo: () => boolean;
  reset: () => void;
  render: () => string;
};

/**
 * Create a Sokoban game from a level string.
 */
export function createSokobanGame(levelText: string): SokobanGame {
  let world: World<SokobanState> = { ...createWorld(sokoban, { seed: 0 }), state: parseLevel(levelText) };
  let past: World<SokobanState>[] = [];

  return {
    getState: () => world.state,

    move(direction: Direction): boolean {
      const { world: next, rejected } = step(sokoban, world, [{ type: "move", direction }]);
      if (rejected.length > 0) return false;
      past.push(world);
      world = next;
      return true;
    },

    undo(): boolean {
      const previous = past.pop();
      if (previous) world = previous;
      return previous !== undefined;
    },

    reset(): void {
      world = past[0] ?? world;
      past = [];
    },

    render(): string {
      const { state } = world;
      const lines: string[] = [];

      for (let y = 0; y < state.height; y++) {
        let line = "";
        for (let x = 0; x < state.width; x++) {
          const pos: Vec2 = { x, y };
          const isPlayer = vecEqual(pos, state.player);
          const isBox = state.boxes.some((b) => vecEqual(b, pos));
          const isGoal = state.goals.some((g) => vecEqual(g, pos));
          const isWallTile = state.tiles[y][x] === "wall";

          if (isWallTile) {
            line += "#";
          } else if (isPlayer && isGoal) {
            line += "+";
          } else if (isPlayer) {
            line += "@";
          } else if (isBox && isGoal) {
            line += "*";
          } else if (isBox) {
            line += "$";
          } else if (isGoal) {
            line += ".";
          } else {
            line += " ";
          }
        }
        lines.push(line);
      }

      return lines.join("\n");
    },
  };
}
