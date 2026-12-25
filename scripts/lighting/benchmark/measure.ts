/**
 * The plan of a measurement, for any way to take the time: warm up, find out how often each picture has to be drawn,
 * then time all of them in rounds, each round in another order. Nothing here knows a GPU or a page.
 */
import { darkOf, sameLight, TYPICAL } from "./scene.ts";
import type { Light } from "./scene.ts";

/** A picture to time. `size` counts the sizes that are measured. */
export type Job = { size: number; light: Light; /** Another shader for it, by the name in LOOPS. Without one it is that of the engine. */ loop?: string };

export type Meter = {
  /** Milliseconds for drawing the picture of a job this many times. NaN if that is too slow to time. */
  time(job: Job, copies: number): Promise<number>;
  /** Part of `time` does not grow with the copies, so only the difference between two numbers of copies counts. */
  readonly overhead: boolean;
  readonly maxCopies: number;
  /** Milliseconds that one `time` should take, so that the clock is fine enough for it. */
  readonly target: number;
  /** Work that keeps the chip busy for more milliseconds at once is left out. */
  readonly longest: number;
};

export type Options = {
  /** Seconds for everything. At least `MIN_ROUNDS` rounds are played, however long they take. */
  seconds: number;
  /** Seconds since any moment. */
  now(): number;
  random(): number;
  progress(part: number, job: Job, round: number): void;
  stopped(): boolean;
};

export type Run = {
  jobs: readonly Job[];
  /** Milliseconds for one picture, for each round and job. NaN if it was not measured. */
  rounds: number[][];
  /** Milliseconds for one picture of three times as many copies, divided by that of one. 1 if time grows with the work. */
  growth: number;
  seconds: number;
};

export const MIN_ROUNDS = 3;
export const MAX_ROUNDS = 20;
const WARM_UP = 3;

const work = ({ lamps, boxes }: Light) => lamps * boxes;

export function shuffled(count: number, random: () => number): number[] {
  const order = Array.from({ length: count }, (_, i) => i);
  for (let i = count - 1; i > 0; i--) {
    const other = Math.floor(random() * (i + 1));
    [order[i], order[other]] = [order[other], order[i]];
  }
  return order;
}

/** Milliseconds for one picture. */
export async function timeOne(meter: Meter, job: Job, copies: number): Promise<number> {
  if (!meter.overhead) return await meter.time(job, copies) / copies;
  const few = await meter.time(job, copies);
  return (await meter.time(job, copies * 3) - few) / (copies * 2);
}

export async function measure(jobs: readonly Job[], meter: Meter, options: Options): Promise<Run> {
  const { now, random, stopped, progress } = options;
  const start = now();
  const run: Run = { jobs, rounds: [], growth: NaN, seconds: 0 };
  /** Copies that are sent at once at least. */
  const least = meter.overhead ? 3 : 1;

  /** What a picture takes at least, and how often to draw it so that the clock can tell. 0 if it takes too long. */
  const copiesFor = async (job: Job): Promise<{ copies: number; ms: number }> => {
    await meter.time(job, 1); // The first one also makes buffers and pipelines
    for (let copies = 1; ;) {
      const ms = await timeOne(meter, job, copies);
      if (Number.isNaN(ms) || ms * least > meter.longest) return { copies: 0, ms: ms || Infinity };
      const needed = Math.min(Math.ceil(meter.target / Math.max(ms, 1e-6)), meter.maxCopies);
      if (needed <= copies * 2 || stopped()) return { copies: Math.max(needed, 1), ms };
      copies = Math.min(needed, copies * 8);
    }
  };

  // Chips are slow until they had something to do for a while
  let steady = jobs.find(({ light }) => sameLight(light, TYPICAL)) ?? jobs[0];
  let { copies: some } = await copiesFor(steady);
  if (!some) {
    steady = jobs[0];
    some = Math.max((await copiesFor(steady)).copies, 1);
  }
  for (const end = now() + Math.min(WARM_UP, options.seconds / 10); now() < end && !stopped();) {
    progress((now() - start) / options.seconds, steady, 0);
    await meter.time(steady, some);
  }

  const plan: { copies: number; ms: number }[] = [];
  for (const job of jobs) {
    if (stopped()) break;
    progress((now() - start) / options.seconds, job, 0);
    // What was timed before says how long this will take, because the time goes with lamps times boxes
    const before = plan.flatMap(({ ms }, i) => jobs[i].size === job.size ? [{ ...jobs[i], ms }] : []);
    const dark = before.find(({ light }) => sameLight(light, darkOf(job.light)))?.ms ?? 0;
    const less = before.filter(({ light, loop }) => light.kind === job.light.kind && loop === job.loop && work(light) > 0 && work(light) < work(job.light)).at(-1);
    const expected = less ? dark + (less.ms - dark) * work(job.light) / work(less.light) : 0;
    plan.push(expected * least > meter.longest ? { copies: 0, ms: expected } : await copiesFor(job));
  }
  if (!stopped()) {
    const once: number[] = [], thrice: number[] = [];
    for (let i = 0; i < 5; i++) {
      once.push(await timeOne(meter, steady, some));
      thrice.push(await timeOne(meter, steady, some * 3));
    }
    run.growth = median(thrice) / median(once);
  }

  const first = now();
  for (let round = 0; round < MAX_ROUNDS && !stopped(); round++) {
    const each = round ? (now() - first) / round : 0;
    if (round >= MIN_ROUNDS && now() + each > start + options.seconds) break;
    const times: number[] = jobs.map(() => NaN);
    const total = Math.max(options.seconds, now() - start + each * (MIN_ROUNDS - round));
    for (const i of shuffled(jobs.length, random)) {
      if (!plan[i]?.copies) continue;
      if (stopped()) break;
      progress(Math.max((now() - start) / total, round / MAX_ROUNDS), jobs[i], round + 1);
      times[i] = await timeOne(meter, jobs[i], plan[i].copies);
    }
    run.rounds.push(times);
  }
  run.seconds = now() - start;
  return run;
}

// --- What the numbers say ---

/** The value at a part of the sorted list, between two values if it falls there. NaN if there is none. */
export function quantile(list: readonly number[], part: number): number {
  const sorted = list.filter((value) => !Number.isNaN(value)).sort((a, b) => a - b);
  const at = (sorted.length - 1) * part;
  const [low, high] = [sorted[Math.floor(at)], sorted[Math.ceil(at)]];
  return sorted.length ? low + (high - low) * (at - Math.floor(at)) : NaN;
}
export const median = (list: readonly number[]) => quantile(list, 0.5);

/** `spread`: half of the rounds are at most this far from the middle, about. */
export type Cost = { ms: number; spread: number };

/** What a job costs more than the same picture without light. For that picture itself, all that it costs. NaN if fewer than half of the rounds have it. */
export function costOf({ jobs, rounds }: Run, job: number): Cost {
  const dark = jobs.findIndex(({ size, light }) => size === jobs[job].size && sameLight(light, darkOf(jobs[job].light)));
  // Differences within a round, because a chip gets slower while it gets hot
  const list = rounds.map((times) => times[job] - (job === dark ? 0 : times[dark]));
  // One lucky round says nothing
  if (list.filter((ms) => !Number.isNaN(ms)).length * 2 < rounds.length) return { ms: NaN, spread: NaN };
  return { ms: median(list), spread: (quantile(list, 0.75) - quantile(list, 0.25)) / 2 };
}

/** How much longer the same pictures took in the last third of the rounds than in the first. 1 if nothing changed. */
export function slowdown({ jobs, rounds }: Run): number {
  const part = Math.max(Math.floor(rounds.length / 3), 1);
  const [early, late] = [rounds.slice(0, part), rounds.slice(-part)];
  return median(jobs.map((_, job) => median(late.map((times) => times[job])) / median(early.map((times) => times[job]))));
}
