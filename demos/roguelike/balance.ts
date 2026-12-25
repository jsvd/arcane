// Scripted players for the generated dungeon, the corpus they play, and a dungeon that can be blocked.
import { createWorld, defineGame } from "../../runtime/sim/index.ts";
import type { NewWorld } from "../../runtime/sim/index.ts";
import { regenerate } from "../../runtime/procgen/index.ts";
import { randomLegal } from "../../runtime/testing/corpus.ts";
import type { CorpusPlan, Policy } from "../../runtime/testing/corpus.ts";
import { CORRIDOR, isWalkable, STAIRS_DOWN, WALL } from "./dungeon.ts";
import { generatedRoguelike } from "./generated.ts";
import type { Direction, Entity, Level, Vec2 } from "./roguelike.ts";
import { lookAround } from "./view.ts";

type Options = Readonly<{
  /** Seed of the level. */
  dungeon: number;
  /** Corridor tiles that fall in. */
  caveIns?: number;
  /** The levels that this one replaces, for people who read the start in a report or a recording. */
  insteadOf?: readonly Readonly<{ seed: number; reason: string }>[];
}>;

const MOVES: readonly (readonly [Direction, number, number])[] = [["right", 1, 0], ["down", 0, 1], ["left", -1, 0], ["up", 0, -1]];

/** Steps to the stairs from every tile that has a way there, by flood fill from the stairs. Enemies do not count. */
export function stairsDistances({ dungeon: { tiles } }: Level): Map<string, number> {
  const y = tiles.findIndex((row) => row.includes(STAIRS_DOWN));
  const seen = new Map([[`${tiles[y].indexOf(STAIRS_DOWN)},${y}`, 0]]);
  // Entries added during the loop are visited too, nearest first.
  for (const [at, distance] of seen) {
    const [x, y] = at.split(",").map(Number);
    for (const [, dx, dy] of MOVES) {
      const next = `${x + dx},${y + dy}`;
      if (isWalkable(tiles[y + dy]?.[x + dx]) && !seen.has(next)) seen.set(next, distance + 1);
    }
  }
  return seen;
}

/** The hero moves one tile at a time and tiles never change, so a hero outside the flood cannot win. */
export function stairsBlocked(level: Level): string | null {
  const { x, y } = level.player.pos;
  return stairsDistances(level).has(`${x},${y}`) ? null : "walls close every way to the stairs";
}

type Player = Policy<typeof generatedRoguelike>;

const move = (direction: Direction) => [{ type: "move", direction } as const];
const steps = (a: Vec2, b: Vec2): number => Math.abs(a.x - b.x) + Math.abs(a.y - b.y);

function towardStairs({ player: { pos } }: Level, distances: Map<string, number>): Direction | null {
  const here = distances.get(`${pos.x},${pos.y}`);
  if (here === undefined) return null;
  return MOVES.find(([, dx, dy]) => distances.get(`${pos.x + dx},${pos.y + dy}`) === here - 1)![0];
}

/** Takes a shortest way to the stairs and hits whatever stands in it. Raise a version when a policy chooses differently. */
const stairsFirst: Player = {
  id: "stairs-first",
  version: 1,
  play() {
    let distances: Map<string, number> | undefined;
    return (level) => {
      const direction = towardStairs(level, distances ??= stairsDistances(level));
      return direction && move(direction);
    };
  },
};

const PATIENCE = 6;

/** Lets enemies come, so that it hits first. Fights the weakest one beside it, and goes to the stairs when none is near. */
const cautious: Player = {
  id: "cautious",
  version: 1,
  play() {
    let distances: Map<string, number> | undefined;
    let waited = 0;
    return (level) => {
      const { player: { pos }, entities, fov } = level;
      const near = entities.filter((enemy) => enemy.hp > 0 && fov.visible[enemy.pos.y][enemy.pos.x] && steps(enemy.pos, pos) <= 3);
      const beside = near.filter((enemy) => steps(enemy.pos, pos) === 1);
      if (beside.length > 0) {
        waited = 0;
        const weakest = beside.reduce<Entity>((a, b) => (b.hp < a.hp ? b : a), beside[0]);
        return move(MOVES.find(([, dx, dy]) => pos.x + dx === weakest.pos.x && pos.y + dy === weakest.pos.y)![0]);
      }
      // An enemy behind a corner may never come.
      if (near.length > 0 && waited++ < PATIENCE) return move("wait");
      waited = 0;
      const direction = towardStairs(level, distances ??= stairsDistances(level));
      return direction && move(direction);
    };
  },
};

export const seedsFrom = (first: number, count: number): number[] => Array.from({ length: count }, (_, i) => first + i);

/** Every policy on every seed. The level of a seed is that of the demo. */
export const balancePlan = (seeds: readonly number[]): CorpusPlan<typeof generatedRoguelike> => ({
  seeds,
  policies: [randomLegal, stairsFirst, cautious],
  maxSteps: 400,
  start: (seed) => ({ seed, options: { dungeon: seed } }),
  ended: ({ phase }) => (phase === "playing" ? null : phase === "won" ? "won" : "lost"),
  unreachable: stairsBlocked,
  measure(states) {
    const [first, last] = [states[0], states.at(-1)!];
    return {
      damage: first.player.hp - last.player.hp,
      kills: last.entities.filter(({ hp }) => hp <= 0).length,
    };
  },
});

/** The experiment: the hero hits for 6 instead of 5, so a goblin falls to one hit. */
export const sharperDagger = defineGame({
  ...generatedRoguelike,
  revision: generatedRoguelike.revision! + 1,
  setup(rng, options: { dungeon: number }): Level {
    const level = generatedRoguelike.setup(rng, options);
    return { ...level, player: { ...level.player, attack: 6 } };
  },
});

/** The dungeon after an earthquake. Rock closes some corridor tiles, which can cut the hero off. */
export const collapsedRoguelike = defineGame({
  ...generatedRoguelike,
  id: "collapsed-roguelike",
  revision: 2,
  setup(rng, { dungeon, caveIns = 0 }: Options): Level {
    const level = generatedRoguelike.setup(rng, { dungeon });
    const corridors = level.dungeon.tiles.flatMap((row, y) => row.flatMap((tile, x) => (tile === CORRIDOR ? [`${x},${y}`] : [])));
    const closed = new Set(rng.shuffle(corridors).slice(0, caveIns));
    const tiles = level.dungeon.tiles.map((row, y) => row.map((tile, x) => (closed.has(`${x},${y}`) ? WALL : tile)));
    const map = { ...level.dungeon, tiles };
    return { ...level, dungeon: map, fov: lookAround(map, level.player.pos.x, level.player.pos.y, 8) };
  },
});

const CAVE_INS = 2;

/** A start for a seed whose stairs can be reached. After too many attempts it is the blocked original. */
export function openStart(seed: number, attempts: number): NewWorld<typeof collapsedRoguelike> {
  const startWith = (dungeon: number) => ({ seed, options: { dungeon, caveIns: CAVE_INS } });
  const { found, rejected } = regenerate(seed, {
    attempts,
    generate: startWith,
    problem: (start) => stairsBlocked(createWorld(collapsedRoguelike, start).state),
  });
  const { options } = found?.level ?? startWith(seed);
  return { seed, options: rejected.length > 0 ? { ...options, insteadOf: rejected } : options };
}

/** The same corpus in collapsed dungeons. With 1 attempt nothing is repaired. */
export const collapsedPlan = (seeds: readonly number[], attempts: number): CorpusPlan<typeof collapsedRoguelike> =>
  ({ ...balancePlan(seeds), start: (seed) => openStart(seed, attempts) });
