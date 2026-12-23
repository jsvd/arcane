import { createRng } from "../../runtime/state/index.ts";
import { FLOOR, STAIRS_DOWN, WALL } from "./dungeon.ts";
import { computeFOV } from "./fov.ts";
import { movePlayer, type RoguelikeState, type Vec2 } from "./roguelike.ts";

export type Action = "equip" | "focus" | "right" | "down";
export type Encounter = {
  game: RoguelikeState;
  equipment: "Dagger" | "Sword";
  effectTurns: number;
  events: string[];
};

const approach: Action[] = ["equip", "focus", "right", "right", "right"];
export const routes: Record<"damage" | "escape", readonly Action[]> = {
  damage: [...approach, "right"],
  escape: [...approach, "down"],
};
export const reloadStep = 4;

export function createEncounter(): Encounter {
  const width = 12, height = 7;
  const tiles = Array.from({ length: height }, (_, y) =>
    Array.from({ length: width }, (_, x): number =>
      x === 0 || y === 0 || x === width - 1 || y === height - 1 ? WALL : FLOOR));
  tiles[4][5] = STAIRS_DOWN;
  const dungeon = { width, height, tiles, rooms: [{ x: 1, y: 1, w: 10, h: 5 }] };
  return {
    game: {
      dungeon, rng: createRng(1), turn: 0, phase: "playing", messages: [],
      fov: computeFOV(dungeon, 2, 3, 8),
      player: {
        id: "player", type: "player", name: "Hero", glyph: "@",
        pos: { x: 2, y: 3 }, hp: 20, maxHp: 20, attack: 5,
      },
      entities: [{
        id: "enemy_0", type: "enemy", name: "skeleton", glyph: "s",
        pos: { x: 9, y: 3 }, hp: 10, maxHp: 10, attack: 4,
      }],
    },
    equipment: "Dagger", effectTurns: 0, events: [],
  };
}

function moved(from: Vec2, to: Vec2): boolean {
  return from.x !== to.x || from.y !== to.y;
}

export function stepEncounter(state: Encounter, action: Action): Encounter {
  const before = state.game;
  // Preparation costs a wait. Copy the grids because computeFOV updates them in place.
  const direction = action === "equip" || action === "focus" ? "wait" : action;
  const fov = {
    ...before.fov,
    visible: before.fov.visible.map(row => row.slice()),
    explored: before.fov.explored.map(row => row.slice()),
  };
  const game = movePlayer({ ...before, fov }, direction);
  if (game.turn === before.turn) return { ...state, events: [] };

  const events: string[] = [];
  if (action === "equip") events.push("Equipped Sword.");
  if (action === "focus") events.push("Focus begins.");
  if (moved(before.player.pos, game.player.pos)) events.push("Hero moves.");
  // The six-step fixture ends before the game trims the message log.
  events.push(...game.messages.slice(before.messages.length));
  if (moved(before.entities[0].pos, game.entities[0].pos)) events.push("Skeleton moves.");

  const equipment = action === "equip" ? "Sword" : state.equipment;
  const effectTurns = action === "focus" ? 4 : Math.max(0, state.effectTurns - 1);
  if (state.effectTurns && !effectTurns) events.push("Focus ends.");
  const attack = (equipment === "Sword" ? 6 : 5) + (effectTurns ? 2 : 0);
  return { game: { ...game, player: { ...game.player, attack } }, equipment, effectTurns, events };
}
