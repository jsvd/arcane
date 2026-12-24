import { WALL } from "./dungeon.ts";
import type { RoguelikeState } from "./roguelike.ts";

/** Test oracle for spawns. It shares no code with the placement it checks. */
export function spawnProblems(game: RoguelikeState): string[] {
  const problems: string[] = [];
  const taken = new Map([[`${game.player.pos.x},${game.player.pos.y}`, game.player.id]]);
  for (const { id, pos } of game.entities) {
    const at = `${pos.x},${pos.y}`;
    const other = taken.get(at);
    if (other) problems.push(`${id} shares (${at}) with ${other}`);
    taken.set(at, id);
    const tile = game.dungeon.tiles[pos.y]?.[pos.x];
    if (tile === undefined || tile === WALL) problems.push(`${id} is not on a walkable tile at (${at})`);
  }
  return problems;
}
