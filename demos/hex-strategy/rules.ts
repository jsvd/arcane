/** The rules of the hex game. Which unit is selected belongs to the screen. */
import { findHexPath, hexReachable } from "../../runtime/pathfinding/index.ts";
import type { HexPathGrid } from "../../runtime/pathfinding/index.ts";
import { hex, hexDistance } from "../../runtime/rendering/index.ts";
import type { HexCoord } from "../../runtime/rendering/index.ts";
import { defineGame } from "../../runtime/sim/index.ts";

export type TerrainType = "grass" | "forest" | "mountain" | "water" | "sand";
export const TERRAIN_COST: Record<TerrainType, number> = { grass: 1, forest: 2, mountain: 3, water: Infinity, sand: 1 };
const MAP_RADIUS = 6; // About 127 cells

/** A number from 0 to 1 that belongs to a cell. */
export function hashHex(q: number, r: number, seed: number): number {
  let h = (q * 374761 + r * 668265 + seed * 982451) | 0;
  h = ((h >> 16) ^ h) * 0x45d9f3b;
  h = ((h >> 16) ^ h) * 0x45d9f3b;
  h = (h >> 16) ^ h;
  return (h & 0x7fffffff) / 0x7fffffff;
}

export const hexKey = (q: number, r: number): string => `${q},${r}`;

/** Where units start, and one more cell. They are always grass. */
const CLEARED = [[0, 0], [2, -1], [-2, 1], [1, 1], [-3, 0], [3, -3]].map(([q, r]) => hexKey(q, r));

function terrainAt(q: number, r: number): TerrainType {
  const h = hashHex(q, r, 42);
  if (CLEARED.includes(hexKey(q, r))) return "grass";
  if (h < 0.15 || (h < 0.5 && hexDistance(hex(0, 0), hex(q, r)) >= MAP_RADIUS)) return "water";
  return h < 0.3 ? "mountain" : h < 0.5 ? "forest" : h < 0.6 ? "sand" : "grass";
}

/** The same map in every game, so it is not part of the state. */
export const terrain: ReadonlyMap<string, TerrainType> = new Map(
  Array.from({ length: 2 * MAP_RADIUS + 1 }, (_, i) => i - MAP_RADIUS).flatMap((q, _, axis) =>
    axis.filter((r) => Math.abs(q + r) <= MAP_RADIUS).map((r) => [hexKey(q, r), terrainAt(q, r)] as const)),
);

export type Unit = { q: number; r: number; movement: number; team: "player" | "enemy"; moved: boolean };
export type HexState = { turn: number; units: Unit[] };

const newGame = (): HexState => ({
  turn: 1,
  units: [
    { q: 0, r: 0, movement: 3, team: "player", moved: false },
    { q: 2, r: -1, movement: 4, team: "player", moved: false },
    { q: -3, r: 0, movement: 2, team: "enemy", moved: false },
    { q: 3, r: -3, movement: 3, team: "enemy", moved: false },
  ],
});

/** What a unit can walk on: everything but water, mountains and other units. */
function gridFor({ units }: HexState, unit: Unit): HexPathGrid {
  const taken = new Set(units.filter((other) => other !== unit).map(({ q, r }) => hexKey(q, r)));
  return {
    isWalkable: (q, r) => !["water", "mountain"].includes(terrain.get(hexKey(q, r)) ?? "water") && !taken.has(hexKey(q, r)),
    cost: (q, r) => TERRAIN_COST[terrain.get(hexKey(q, r)) ?? "grass"],
  };
}

/** The cells that a unit can reach this turn, with the movement that is left there. Its own cell is one of them. */
export const reachable = (state: HexState, unit: Unit): Map<string, number> =>
  hexReachable(gridFor(state, unit), hex(unit.q, unit.r), unit.movement);

export const pathOf = (state: HexState, unit: Unit, goal: HexCoord) => findHexPath(gridFor(state, unit), hex(unit.q, unit.r), goal);

export const canMove = ({ team, moved }: Unit): boolean => team === "player" && !moved;

export const hexStrategy = defineGame({
  id: "hex-strategy",
  revision: 1,
  turnBased: true,
  setup: newGame,
  actions: {
    move: {
      description: "Move a unit of the player. `unit` is its place in `units`. The turn ends when all have moved",
      args: { unit: "int", q: "int", r: "int" },
      choices: (state) => state.units.flatMap((unit, i) => !canMove(unit) ? []
        : [...reachable(state, unit).keys()].map((key) => key.split(",").map(Number)).map(([q, r]) => ({ unit: i, q, r }))),
      available(state, { unit: i, q, r }) {
        const unit = state.units[i];
        if (!unit || !canMove(unit)) return `Unit ${i} cannot move now`;
        if (unit.q === q && unit.r === r) return "It is already there";
        return reachable(state, unit).has(hexKey(q, r)) || `Unit ${i} cannot reach ${q}, ${r}`;
      },
      run({ turn, units }, { unit: i, q, r }) {
        const next = units.map((unit, j) => j === i ? { ...unit, q, r, moved: true } : unit);
        return next.some(canMove) ? { turn, units: next } : { turn: turn + 1, units: next.map((unit) => ({ ...unit, moved: false })) };
      },
    },
    restart: { description: "Start again", run: newGame },
  },
});
