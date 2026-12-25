// The short corpus of CI. scripts/compare-policies.mjs plays a larger one, on several workers.
import { describe, it, assert } from "../../runtime/testing/harness.ts";
import { findPath } from "../../runtime/pathfinding/index.ts";
import { createWorld, decodeRecording, encodeRecording, replay } from "../../runtime/sim/index.ts";
import { compareCorpora } from "../../runtime/testing/corpus-summary.ts";
import { mergeCorpora, playCorpus, recordGame } from "../../runtime/testing/corpus.ts";
import { balancePlan, collapsedPlan, collapsedRoguelike, openStart, seedsFrom, sharperDagger, stairsBlocked } from "./balance.ts";
import { STAIRS_DOWN, WALL } from "./dungeon.ts";
import { generatedRoguelike } from "./generated.ts";
import type { Level } from "./roguelike.ts";

const SEEDS = seedsFrom(1, 12);
const plan = { ...balancePlan(SEEDS), maxSteps: 120 };
const before = playCorpus(generatedRoguelike, plan);
const after = playCorpus(sharperDagger, plan);

/** Whether A* finds a way to the stairs. It shares no code with the flood fill that it checks. */
function hasWay({ dungeon: { width, height, tiles }, player }: Level): boolean {
  const y = tiles.findIndex((row) => row.includes(STAIRS_DOWN));
  const stairs = { x: tiles[y].indexOf(STAIRS_DOWN), y };
  return findPath({ width, height, isWalkable: (tx, ty) => tiles[ty][tx] !== WALL }, player.pos, stairs).found;
}

describe("Scripted players in the generated roguelike", () => {
  it("play every seed to an end that is not a crash, a refused move or a blocked level", () => {
    const outcomes = new Set([...before.games, ...after.games].map(({ outcome }) => outcome));
    assert.deepEqual([...outcomes].sort(), ["lost", "out-of-budget", "won"]);
    assert.equal(before.games.length, 3 * SEEDS.length);
  });

  // Recorded, not worked out: outcome, turns and damage. Node and embedded V8 must agree on them. When they
  // change, a rule or a policy changed, so raise its revision or version.
  it("play the recorded games", () => {
    const row = (report: typeof before, id: string) => report.games.filter(({ policy }) => policy === id)
      .map(({ outcome, steps, measures }) => `${outcome[0]}${steps}/${measures.damage}`).join(" ");
    assert.equal(row(before, "stairs-first"), "w84/15 l67/23 l65/21 l23/20 l42/20 l55/20 l69/20 l12/22 l62/22 l47/23 l65/22 l61/22");
    assert.equal(row(after, "stairs-first"), "w83/12 w77/17 w78/17 l23/20 l49/25 w84/13 w83/18 l20/20 w76/19 w79/17 l65/22 l81/20");
    assert.equal(row(before, "cautious"), "o120/18 l79/20 l95/20 l59/23 l77/22 l62/22 l95/20 l58/22 l84/21 l80/20 l98/23 o120/19");
    assert.equal(row(before, "random-legal"), "l49/21 o120/0 o120/0 o120/0 o120/0 o120/0 o120/0 o120/12 o120/6 o120/1 l37/20 o120/16");
  });

  it("play the same games in parts and in another order", () => {
    const some = SEEDS.slice(0, 5);
    const part = (seeds: number[]) => playCorpus(generatedRoguelike, { ...plan, seeds });
    const parts = mergeCorpora([part([some[4], some[1]]), part([some[3]]), part([some[2], some[0]])]);
    assert.deepEqual(parts.games, before.games.filter(({ seed }) => some.includes(seed)));
  });

  it("notice one more point of attack on the same seeds, and the largest change can be replayed", () => {
    const { policies } = compareCorpora(before, after);
    const { completion, measures, wonOnlyBefore } = policies.find(({ policy }) => policy === "stairs-first")!;
    assert.deepEqual([completion.n, wonOnlyBefore], [SEEDS.length, []]);
    assert.ok(completion.interval![0] > 0 && measures.damage.interval![1] < 0, JSON.stringify([completion, measures.damage]));

    const { seed, before: was, after: is } = measures.damage.outlier!;
    for (const [game, damage] of [[generatedRoguelike, was], [sharperDagger, is]] as const) {
      const { recording } = recordGame(game, plan, "stairs-first", seed);
      const { world, divergence } = replay(game, decodeRecording<typeof game>(encodeRecording(recording)));
      assert.equal(divergence, null);
      assert.equal(20 - world.state.player.hp, damage);
    }
  });
});

describe("Collapsed dungeons", () => {
  const levelOf = (start: Parameters<typeof createWorld<typeof collapsedRoguelike>>[1]) => createWorld(collapsedRoguelike, start).state;

  it("are called blocked exactly when no way to the stairs exists", () => {
    const blocked = seedsFrom(1, 60).filter((seed) => {
      const level = levelOf({ seed, options: { dungeon: seed, caveIns: 2 } });
      assert.equal(stairsBlocked(level) === null, hasWay(level), `seed ${seed}`);
      return !hasWay(level);
    });
    assert.ok(blocked.length > 10 && blocked.length < 50, `${blocked.length} of 60`);
  });

  it("are replaced within a limit, with the original seed and the reason in the report", () => {
    const seeds = seedsFrom(1, 12);
    const blockedIn = (attempts: number) => {
      const report = playCorpus(collapsedRoguelike, { ...collapsedPlan(seeds, attempts), maxSteps: 1 });
      const blocked = report.games.filter(({ outcome }) => outcome === "unreachable");
      return { report, seeds: [...new Set(blocked.map(({ seed }) => seed))] };
    };
    const original = blockedIn(1);
    const repaired = blockedIn(4);
    assert.ok(repaired.seeds.length > 0 && repaired.seeds.length < original.seeds.length);
    assert.ok(repaired.seeds.every((seed) => original.seeds.includes(seed)));
    for (const { seed, start } of repaired.report.starts) {
      const { dungeon, insteadOf = [] } = start.options;
      assert.equal(insteadOf.length > 0, original.seeds.includes(seed));
      if (insteadOf.length === 0) continue;
      assert.deepEqual(insteadOf[0], { seed, reason: "walls close every way to the stairs" });
      const exhausted = insteadOf.length === 4;
      assert.deepEqual([exhausted, dungeon === seed], [repaired.seeds.includes(seed), exhausted]);
      assert.equal(hasWay(levelOf(start as ReturnType<typeof openStart>)), !exhausted);
    }
  });
});
