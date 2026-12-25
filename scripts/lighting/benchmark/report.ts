/** Turns a run into words, a table and a text to copy. */
import { costOf, MIN_ROUNDS, slowdown } from "./measure.ts";
import type { Cost, Run } from "./measure.ts";
import { BOXES, LAMPS, LEVEL_BOXES, NO_LIGHT, sameLight, TYPICAL } from "./scene.ts";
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

export const costAt = (run: Run, size: number, light: Light): Cost => {
  const job = run.jobs.findIndex((other) => other.size === size && sameLight(other.light, light));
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

export function reportText(run: Run, about: About): string {
  const cell = ({ ms, spread }: Cost) => Number.isNaN(ms) ? "-" : `${formatMs(ms)}±${formatMs(spread)}`;
  return [
    "Arcane light benchmark, version 2",
    `Device: ${about.device}`, `Graphics: ${about.gpu}`, `Browser: ${about.browser}`,
    `Method: ${about.method}`,
    `${count(run.rounds.length, "round")} in ${Math.round(run.seconds)} s. Three times the pictures took ${(run.growth * 3).toFixed(2)} times as long. ` +
      `At the end the same work took ${slowdown(run).toFixed(2)} times as long as at first.`,
    ...warnings(run, about).map((text) => `Warning: ${text}`),
    `Milliseconds for one frame, median ± half the middle half. Columns: ${LAMPS.join(", ")} lamps. All but "none" are what the light adds to it.`,
    ...about.sizes.flatMap(({ name, width, height, viewport }, size) => [
      "", `${name}: ${width}x${height} pixels, the game sees ${viewport.width}x${viewport.height}`,
      `none ${cell(costAt(run, size, NO_LIGHT))}`,
      ...ROWS.map(({ title, lights }) =>
        `${title.toLowerCase().replace(/, (\d+)/, " $1 boxes")}${lights.length === 1 ? ` with ${lights[0].lamps} lamps` : ""}: ${lights.map((light) => cell(costAt(run, size, light))).join("  ")}`),
    ]),
  ].join("\n");
}
