import { describe, it, assert } from "../../runtime/testing/harness.ts";
import { findPath } from "../../runtime/pathfinding/index.ts";
import { STAIRS_DOWN, WALL } from "./dungeon.ts";
import { createRoguelikeGame, movePlayer, type Direction, type RoguelikeState, type Vec2 } from "./roguelike.ts";

const SEEDS = Array.from({ length: 20 }, (_, i) => i + 1);
const MOVES: [Direction, number, number][] = [["right", 1, 0], ["down", 0, 1], ["left", -1, 0], ["up", 0, -1]];

const isOpen = (game: RoguelikeState, x: number, y: number) => (game.dungeon.tiles[y]?.[x] ?? WALL) !== WALL;

/** Flood fill from the stairs, reading tiles directly. Unreached tiles are missing. */
function distances(game: RoguelikeState, stairs: Vec2): Map<string, number> {
  const seen = new Map([[`${stairs.x},${stairs.y}`, 0]]);
  // Entries added during the loop are visited too, in the order they were added.
  for (const [at, distance] of seen) {
    const [x, y] = at.split(",").map(Number);
    for (const [, dx, dy] of MOVES) {
      const next = `${x + dx},${y + dy}`;
      if (isOpen(game, x + dx, y + dy) && !seen.has(next)) seen.set(next, distance + 1);
    }
  }
  return seen;
}

function findStairs(game: RoguelikeState): Vec2 {
  const y = game.dungeon.tiles.findIndex((row) => row.includes(STAIRS_DOWN));
  return { x: game.dungeon.tiles[y].indexOf(STAIRS_DOWN), y };
}

/** Mark each living unit on an empty grid and describe the first conflict. */
function occupancyProblem(game: RoguelikeState): string | undefined {
  const grid = new Map<string, string>();
  for (const { id, hp, pos } of [game.player, ...game.entities]) {
    if (hp <= 0) continue;
    const at = `${pos.x},${pos.y}`;
    if (!isOpen(game, pos.x, pos.y)) return `${id} stands in a wall at ${at}`;
    if (grid.has(at)) return `${id} and ${grid.get(at)} share ${at}`;
    grid.set(at, id);
  }
}

describe("roguelike play contracts", () => {
  it("keeps living units apart while the hero fights along the flood-fill route", () => {
    const endings: Record<string, number> = {};
    for (const seed of SEEDS) {
      let game = createRoguelikeGame(seed);
      const distance = distances(game, findStairs(game));
      while (game.phase === "playing") {
        assert.ok(game.turn < 500, `seed ${seed}: no ending after 500 turns`);
        const { x, y } = game.player.pos;
        const here = distance.get(`${x},${y}`)!;
        const [direction] = MOVES.find(([, dx, dy]) => distance.get(`${x + dx},${y + dy}`) === here - 1)!;
        game = movePlayer(game, direction);
        assert.equal(occupancyProblem(game), undefined, `seed ${seed} turn ${game.turn}: ${occupancyProblem(game)}`);
      }
      endings[game.phase] = (endings[game.phase] ?? 0) + 1;
    }
    // Guard against routes that never meet an enemy or never arrive.
    assert.ok(endings.won > 0 && endings.dead > 0, JSON.stringify(endings));
  });

  it("finds the stairs of a generated dungeon at the flood-fill distance", () => {
    for (const seed of SEEDS) {
      const game = createRoguelikeGame(seed);
      const { width, height } = game.dungeon;
      const { x, y } = game.player.pos;
      const stairs = findStairs(game);
      const expected = distances(game, stairs).get(`${x},${y}`);
      assert.ok(expected !== undefined, `seed ${seed}: no route to the stairs`);
      const grid = { width, height, isWalkable: (tx: number, ty: number) => isOpen(game, tx, ty) };
      const result = findPath(grid, game.player.pos, stairs);
      assert.equal(result.found, true, `seed ${seed}: findPath missed a route of ${expected} steps`);
      assert.equal(result.cost, expected, `seed ${seed}: findPath cost`);
    }
  });
});
