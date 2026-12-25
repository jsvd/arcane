/** Turns a run into words, a table and a text to copy. */
import { LOOP_LIGHTS, LOOPS } from "./loops.ts";
import { costOf, median, MIN_ROUNDS, quantile, slowdown } from "./measure.ts";
import type { Cost, Run } from "./measure.ts";
import { BOXES, darkOf, LAMPS, LEVEL_BOXES, NO_LIGHT, sameLight, TYPICAL } from "./scene.ts";
import type { Light } from "./scene.ts";

/** Milliseconds that a frame has when the display shows 60 in a second. */
export const FRAME = 16.7;
/** What light may cost, from "Before any result" in docs/audits/lighting-elevation.md. */
export const ALLOWED = 4;

export type About = {
  device: string;
  gpu: string;
  browser: string;
  sizes: readonly { name: string; width: number; height: number; viewport: { width: number; height: number } }[];
  /** How the time was taken, in one sentence. */
  method: string;
  stopped: boolean;
  interruptions: number;
};

export function formatMs(ms: number): string {
  if (Number.isNaN(ms)) return "–";
  const text = ms.toFixed(Math.abs(ms) < 0.995 ? 2 : Math.abs(ms) < 99.95 ? 1 : 0);
  return Number(text) === 0 ? "0.00" : text;
}

const count = (number: number, word: string) => `${number} ${word}${number === 1 ? "" : word === "box" ? "es" : "s"}`;
const KINDS: Record<Light["kind"], string> = {
  none: "No light", points: "Point lights", normals: "Point lights with normal maps", gi: "Global illumination", floors: "Floors", rays: "Rays", level: "Level",
};
export function nameOf({ kind, lamps, boxes }: Light): string {
  return [KINDS[kind], ...(boxes ? [count(boxes, "box")] : []), ...(lamps ? [count(lamps, "lamp")] : [])].join(", ");
}

export const costAt = (run: Run, size: number, light: Light, loop?: string): Cost => {
  const job = run.jobs.findIndex((other) => other.size === size && other.loop === loop && sameLight(other.light, light));
  return job < 0 ? { ms: NaN, spread: NaN } : costOf(run, job);
};

/** The answer in one sentence. */
export function sentence(run: Run, size: number): string {
  const { ms } = costAt(run, size, TYPICAL);
  const what = `Rays with ${count(TYPICAL.boxes, "box")} and ${count(TYPICAL.lamps, "lamp")}`;
  if (Number.isNaN(ms)) return `${what} were not timed. They were stopped or far too slow.`;
  if (ms > FRAME) return `${what} cost ${formatMs(ms)} ms. That is more than the ${FRAME} ms that a frame has.`;
  return `${what} cost ${formatMs(ms)} ms of the ${FRAME} ms that a frame has.`;
}

export type Row = { title: string; lights: readonly Light[] };
/** Rows with a column for each of LAMPS, or with one light. */
export const ROWS: readonly Row[] = [
  { title: "Point lights", lights: LAMPS.map((lamps) => ({ kind: "points", lamps, boxes: 0 })) },
  { title: "Normal maps", lights: LAMPS.map((lamps) => ({ kind: "normals", lamps, boxes: 0 })) },
  { title: "Global light", lights: [{ kind: "gi", lamps: 4, boxes: 0 }] },
  ...(["floors", "rays"] as const).flatMap((kind) => BOXES.map((boxes): Row =>
    ({ title: `${KINDS[kind]}, ${boxes}`, lights: LAMPS.map((lamps) => ({ kind, lamps, boxes })) }))),
  ...LEVEL_BOXES.map((boxes): Row => ({ title: `${KINDS.level}, ${boxes}`, lights: LAMPS.map((lamps) => ({ kind: "level", lamps, boxes })) })),
];

/** What a reader has to know before believing the numbers. */
export function warnings(run: Run, { stopped, interruptions }: Pick<About, "stopped" | "interruptions">): string[] {
  const rounds = run.rounds.length;
  const change = slowdown(run);
  return [
    ...(stopped ? ["You stopped early, so there are fewer numbers."] : []),
    ...(rounds < MIN_ROUNDS ? [`Only ${count(rounds, "round")}: this is a rough guess.`] : []),
    ...(Math.abs(run.growth - 1) > 0.25 ? ["The time did not grow with the work. Do not trust these numbers."] : []),
    ...(change > 1.1 ? [`The chip became ${Math.round((change - 1) * 100)}% slower during the test, probably because it got hot.`] : []),
    ...(change < 0.9 ? [`The chip became ${Math.round((1 / change - 1) * 100)}% faster during the test. Something else may have used it before.`] : []),
    ...(interruptions ? ["The page was hidden for a while. What was timed then was timed again."] : []),
  ];
}

const cell = ({ ms, spread }: Cost) => Number.isNaN(ms) ? "-" : `${formatMs(ms)}±${formatMs(spread)}`;

export function reportText(run: Run, about: About): string {
  return [
    "Arcane light benchmark, version 2", ...headOf(run, about),
    `Milliseconds for one frame, median ± half the middle half. Columns: ${LAMPS.join(", ")} lamps. All but "none" are what the light adds to it.`,
    ...about.sizes.flatMap(({ name, width, height, viewport }, size) => [
      "", `${name}: ${width}x${height} pixels, the game sees ${viewport.width}x${viewport.height}`,
      `none ${cell(costAt(run, size, NO_LIGHT))}`,
      ...ROWS.map(({ title, lights }) =>
        `${title.toLowerCase().replace(/, (\d+)/, " $1 boxes")}${lights.length === 1 ? ` with ${lights[0].lamps} lamps` : ""}: ${lights.map((light) => cell(costAt(run, size, light))).join("  ")}`),
    ]),
  ].join("\n");
}

const headOf = (run: Run, about: About): string[] => [
  `Device: ${about.device}`, `Graphics: ${about.gpu}`, `Browser: ${about.browser}`,
  `Method: ${about.method}`,
  `${count(run.rounds.length, "round")} in ${Math.round(run.seconds)} s. Three times the pictures took ${(run.growth * 3).toFixed(2)} times as long. ` +
    `At the end the same work took ${slowdown(run).toFixed(2)} times as long as at first.`,
  ...warnings(run, about).map((text) => `Warning: ${text}`),
];

// --- The loops over boxes ---

/** For a narrow table. */
export const shortName = ({ kind, lamps, boxes }: Light): string => `${KINDS[kind]} ${boxes}×${lamps}`;

/** The fastest loop in the worst case, against that of today and that of before #170. */
export function loopSentence(run: Run): string {
  const costs = LOOPS.map(({ name }) => ({ name, ms: costAt(run, 0, LOOP_LIGHTS[0], name).ms })).filter(({ ms }) => !Number.isNaN(ms));
  const of = (name: string) => formatMs(costs.find((cost) => cost.name === name)?.ms ?? NaN);
  if (!costs.length) return `${nameOf(LOOP_LIGHTS[0])} were not timed.`;
  const best = costs.reduce((a, b) => b.ms < a.ms ? b : a);
  return `${nameOf(LOOP_LIGHTS[0])}: "${best.name}" is the fastest with ${formatMs(best.ms)} ms. The engine takes ${of("now")}, and took ${of("before")} before.`;
}

export function loopText(run: Run, about: About): string {
  const [{ width, height, viewport }] = about.sizes;
  return [
    "Arcane light loops, version 2", ...headOf(run, about),
    `${width}x${height} pixels, the game sees ${viewport.width}x${viewport.height}. Milliseconds that light adds to a frame, median ± half the middle half.`,
    ...LOOPS.map(({ name, what }) => `${name}: ${what}`),
    "", `boxes×lamps: ${LOOPS.map(({ name }) => name).join("  ")}`,
    ...LOOP_LIGHTS.map((light) => `${shortName(light).toLowerCase()}: ${LOOPS.map(({ name }) => cell(costAt(run, 0, light, name))).join("  ")}`),
    "", `Compared within each round, so that heat counts less. Ground as parts of "before", levels as parts of "now":`,
    ...LOOP_LIGHTS.map((light) => `${shortName(light).toLowerCase()}: ${LOOPS.map(({ name }) => {
      const { ms, spread } = partOf(run, light, name, light.kind === "level" ? "now" : "before");
      return Number.isNaN(ms) ? "-" : `${ms.toFixed(3)}±${spread.toFixed(3)}`;
    }).join("  ")}`),
  ].join("\n");
}

/** What a loop costs, divided by the cost of another one in the same round. */
export function partOf(run: Run, light: Light, loop: string, other: string): Cost {
  const at = (light: Light, loop?: string) => run.jobs.findIndex((job) => job.loop === loop && sameLight(job.light, light));
  const [dark, one, two] = [at(darkOf(light)), at(light, loop), at(light, other)];
  const parts = run.rounds.map((times) => (times[one] - times[dark]) / (times[two] - times[dark]));
  return { ms: median(parts), spread: (quantile(parts, 0.75) - quantile(parts, 0.25)) / 2 };
}
