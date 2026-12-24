// Node 24. Play the generated roguelike with scripted players, change one combat number, and compare.
// node scripts/compare-policies.mjs [--seeds 40] [--workers 2] [--out folder]
// node scripts/compare-policies.mjs --check            also play with one worker (or two) and expect the same reports
// node scripts/compare-policies.mjs --replay <file>    play a recording from --out again
//
// Each worker plays some of the seeds. The parts are sorted when they are joined, so the number of workers
// changes only the time. The results say how scripts fare, not whether the game is fun.
import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { availableParallelism } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { isMainThread, parentPort, Worker, workerData } from "node:worker_threads";
import { balancePlan, collapsedPlan, seedsFrom, sharperDagger } from "../demos/roguelike/balance.ts";
import { generatedRoguelike } from "../demos/roguelike/generated.ts";
import { decodeRecording, encodeRecording, replay } from "../runtime/sim/index.ts";
import {
  compareCorpora, comparisonText, corpusText, mergeCorpora, playCorpus, recordGame,
} from "../runtime/testing/index.ts";

const games = { before: generatedRoguelike, after: sharperDagger };

function playPart(name, seeds) {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL(import.meta.url), { workerData: { name, seeds } });
    worker.once("message", resolve);
    worker.once("error", reject);
  });
}

async function playWith(workers, name, seeds) {
  // Neighbouring seeds go to different workers. A corpus smaller than the pool leaves some without work.
  const parts = Array.from({ length: Math.min(workers, seeds.length) }, (_, w) => seeds.filter((_, i) => i % workers === w));
  return mergeCorpora(await Promise.all(parts.map((part) => playPart(name, part))));
}

function replayFile(file) {
  const recording = decodeRecording(readFileSync(file, "utf8"));
  const game = Object.values(games).find(({ id, revision }) => id === recording.game && revision === recording.revision);
  if (!game) throw new Error(`${file} is from ${recording.game} revision ${recording.revision}, which this script does not have`);
  const { world, checked, divergence } = replay(game, recording);
  assert.equal(divergence?.message, undefined);
  const { phase, player } = world.state;
  console.log(`${file}: revision ${game.revision}, ${recording.ticks.length} steps, ${checked} worlds equal, ${phase} with ${player.hp} HP`);
}

/** Record the game of a pair in both versions, and play both again from their text. */
function exportOutlier(plan, { policy, measures }, folder) {
  const { seed, before, after } = measures.damage.outlier;
  console.log(`\nLargest change in damage for ${policy}: seed ${seed}, ${before} to ${after}`);
  for (const [name, game] of Object.entries(games)) {
    const file = join(folder, `${policy}-seed-${seed}-${name}.json`);
    writeFileSync(file, encodeRecording(recordGame(game, plan, policy, seed).recording));
    replayFile(file);
  }
}

function repairText(seeds, attempts) {
  const levels = collapsedPlan(seeds, attempts);
  const starts = seeds.map((seed) => levels.start(seed).options);
  const blocked = starts.filter(({ insteadOf }) => insteadOf);
  const exhausted = blocked.filter(({ insteadOf }) => insteadOf.length === attempts);
  return `\nCollapsed dungeons: ${blocked.length} of ${seeds.length} seeds are blocked. With up to ${attempts} levels per seed ` +
    `${blocked.length - exhausted.length} are replaced and ${exhausted.length} stay blocked` +
    (exhausted.length ? ` (${exhausted.map(({ dungeon }) => dungeon).join(", ")})` : "");
}

async function main() {
  const { values } = parseArgs({ options: {
    seeds: { type: "string", default: "40" }, workers: { type: "string", default: String(availableParallelism()) },
    out: { type: "string" }, check: { type: "boolean" }, replay: { type: "string" },
  } });
  if (values.replay) return replayFile(values.replay);
  const [count, workers] = [Number(values.seeds), Number(values.workers)];
  if (!(count >= 1 && workers >= 1)) throw new Error("--seeds and --workers must be numbers from 1");

  const seeds = seedsFrom(1, count);
  const started = performance.now();
  const reports = {};
  for (const name of Object.keys(games)) reports[name] = await playWith(workers, name, seeds);
  const seconds = ((performance.now() - started) / 1000).toFixed(1);
  if (values.check) {
    const other = workers === 1 ? 2 : 1;
    for (const name of Object.keys(games)) assert.deepEqual(await playWith(other, name, seeds), reports[name]);
    console.log(`${workers} and ${other} workers give the same reports\n`);
  }

  const comparison = compareCorpora(reports.before, reports.after);
  console.log([corpusText(reports.before), corpusText(reports.after), comparisonText(comparison)].join("\n\n"));
  if (values.out) {
    mkdirSync(values.out, { recursive: true });
    for (const [name, report] of Object.entries(reports)) writeFileSync(join(values.out, `${name}.json`), JSON.stringify(report));
    writeFileSync(join(values.out, "comparison.json"), JSON.stringify(comparison, null, 2));
    exportOutlier(balancePlan(seeds), comparison.policies.find(({ policy }) => policy === "stairs-first"), values.out);
  }
  console.log(repairText(seeds, 4));
  const steps = Object.values(reports).flatMap(({ games }) => games).reduce((sum, game) => sum + game.steps, 0);
  console.log(`\n${2 * reports.before.games.length} games, ${steps} steps, ${workers} workers, ${seconds} s`);
}

if (isMainThread) await main();
else parentPort.postMessage(playCorpus(games[workerData.name], balancePlan(workerData.seeds)));
