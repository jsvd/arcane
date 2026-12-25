/**
 * Lets scripted players loose in the levels and prints how they do. `src/players.ts` says who they are.
 *
 *   node demos/museum-cat/tools/measure.ts                    all levels, 24 games each, about 3 minutes
 *   node demos/museum-cat/tools/measure.ts shelves 40      one level, 40 games
 */
import { availableParallelism } from "node:os";
import { Worker, isMainThread, parentPort } from "node:worker_threads";
import { LEVEL_IDS } from "../src/level.ts";
import { measure, PLAYERS } from "../src/measure.ts";
type Row = ReturnType<typeof measure>;
type Job = Readonly<{ level: string; player: keyof typeof PLAYERS; games: number }>;

if (isMainThread) {
  const [only = "all", games = "24"] = process.argv.slice(2);
  const levels = only === "all" ? LEVEL_IDS : LEVEL_IDS.filter((id) => id === only);
  if (levels.length === 0) throw new Error(`There is no level "${only}". Levels: ${LEVEL_IDS.join(", ")}`);
  const players = Object.keys(PLAYERS) as Job["player"][];
  const jobs = levels.flatMap((level) => players.map((player): Job => ({ level, player, games: Number(games) })));
  const rows = new Map<string, Row>();
  // The slow ones first, so that the last worker does not wait alone.
  const queue = [...jobs].sort((a, b) => Number(b.player === "watchful" || b.player === "newcomer") - Number(a.player === "watchful" || a.player === "newcomer"));
  await Promise.all(Array.from({ length: Math.min(availableParallelism(), queue.length) }, () => new Promise<void>((done, failed) => {
    const worker = new Worker(new URL(import.meta.url));
    let job: Job | undefined;
    const next = (): void => { job = queue.shift(); if (job) worker.postMessage(job); else { void worker.terminate(); done(); } };
    worker.on("message", (row: Row) => { rows.set(`${job!.level} ${job!.player}`, row); next(); });
    worker.on("error", failed);
    next();
  })));
  const number = (value: number): string => (Number.isNaN(value) ? "-" : String(Math.round(value)));
  console.log("level          player     won   caught in a game   seconds: won try   with all tries   nine of ten");
  for (const { level, player } of jobs) {
    const { won, games: played, caught, seconds, all, most } = rows.get(`${level} ${player}`)!;
    console.log(`${level.padEnd(15)}${player.padEnd(10)}${`${Math.round((100 * won) / played)}%`.padStart(4)}${caught.toFixed(1).padStart(19)}${number(seconds).padStart(19)}${number(all).padStart(17)}${number(most).padStart(14)}`);
  }
} else {
  parentPort!.on("message", ({ level, player, games }: Job) => parentPort!.postMessage(measure(level, player, games)));
}
