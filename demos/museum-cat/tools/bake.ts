/**
 * Makes all pictures of the game: assets/*.png, and src/frames.ts, which says where on them each frame is.
 *
 *   node demos/museum-cat/tools/bake.ts                 everything, about 5 minutes
 *   node demos/museum-cat/tools/bake.ts room            only some: cat, guard, dog, things, room, room-shelves room-lights-out
 *
 * Needs Node 24 and nothing else. After a change in models.ts, room.ts or a level, run it again and commit the result.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { availableParallelism } from "node:os";
import { Worker, isMainThread, parentPort } from "node:worker_threads";
import { T, VIEW } from "../src/config.ts";
import { LEVEL_DATA } from "../src/levels/index.ts";
import * as models from "./models.ts";
import type { CatPose, GuardPose } from "./models.ts";
import { cameraOf, paint } from "../../../runtime/assets/painter.ts";
import type { Image } from "../../../runtime/assets/image.ts";
import { encodePng } from "../../../runtime/assets/png.mjs";
import { cos, sin } from "../../../runtime/assets/sculpt.ts";
import type { Part } from "../../../runtime/assets/sculpt.ts";
import { sheetOf, trimmed } from "./sheet.ts";
import { roomPicture } from "./room.ts";

/** Painted pixels for each pixel at zoom 1. */
const RES = 2.5;
const DIRECTIONS = 16;
const STEPS = 8;
const root = new URL("..", import.meta.url);

type Job = Readonly<{ sheet: string; name: string; make: () => { picture: Image; x0: number; y0: number } }>;

/** The view of the game, and in painted pixels where a figure can be, seen from its point on the floor. */
const camera = cameraOf({ from: "slanted", tileW: VIEW.tileW * RES, tileH: VIEW.tileH * RES, tileZ: VIEW.tileZ * RES });
const CAT_FRAME = { x: -130, y: -120, w: 260, h: 185 };
const DOG_FRAME = { x: -155, y: -155, w: 310, h: 240 };
const TALL_FRAME = { x: -225, y: -260, w: 450, h: 385 };
const outline = { color: [38, 22, 34], width: 0.9 * camera.scale } as const;

function figure(sheet: string, name: string, parts: () => Part[], turn = 0): Job {
  const frame = sheet === "cat" ? CAT_FRAME : sheet === "dog" ? DOG_FRAME : TALL_FRAME;
  return {
    sheet, name,
    make: () => ({ picture: paint({ parts: parts(), camera, turn, frame, outline, top: 118 }).color, x0: frame.x / RES, y0: frame.y / RES }),
  };
}

const catStep = (k: number, long: number, high: number): CatPose["legs"] => {
  const a = (k / STEPS) * 2 * Math.PI;
  const leg = (phase: number): [number, number] => [long * sin(a + phase), high * Math.max(0, cos(a + phase))];
  return [leg(0), leg(Math.PI), leg(Math.PI * 1.1), leg(0.1 * Math.PI)];
};
const guardStep = (k: number): GuardPose => {
  const a = (k / STEPS) * 2 * Math.PI;
  return { legs: [11 * sin(a), -11 * sin(a)], bob: 1.6 * Math.abs(cos(a)), swing: sin(a) };
};

function jobs(): Job[] {
  const list: Job[] = [];
  const cycle = Array.from({ length: STEPS }, (_, k) => k);
  for (let d = 0; d < DIRECTIONS; d++) {
    const turn = (d / DIRECTIONS) * 2 * Math.PI;
    const cat = (name: string, parts: () => Part[]): void => { list.push(figure("cat", `cat.${name}.${d}`, parts, turn)); };
    // The tail from one side to the other, and with closed eyes. TAILS in src/figures.ts.
    for (const k of [0, 1, 2, 3]) {
      cat(`stand.${k}`, () => models.cat({ tail: (k / 3) * 2 - 1 }));
      cat(`sit.${k}`, () => models.sittingCat({ tail: k / 3 }));
    }
    cat("blink.0", () => models.sittingCat({ eyes: "closed" }));
    cat("paw.0", () => models.cat({ reach: 1, tail: 0.6 }));
    cat("meow.0", () => models.sittingCat({ mouth: true, headUp: 2 }));
    cat("jump.0", () => models.jumpingCat(true));
    cat("jump.1", () => models.jumpingCat(false));
    cat("scared.0", () => models.cat({ eyes: "wide", crouch: 0.5 }));
    for (const k of cycle) {
      const sway = sin((k / STEPS) * 2 * Math.PI);
      cat(`walk.${k}`, () => models.cat({ legs: catStep(k, 7, 4.5), tail: sway, bob: Math.abs(sway) * 1.2 }));
      cat(`sneak.${k}`, () => models.cat({ legs: catStep(k, 5, 2.2), crouch: 1, tailUp: 0, tail: sway * 0.5 }));
    }
    const guard = (name: string, parts: () => Part[]): void => { list.push(figure("guard", `guard.${name}.${d}`, parts, turn)); };
    guard("stand.0", () => models.guard());
    guard("puzzled.0", () => models.guard({ puzzled: true, brows: 1.6 }));
    for (const k of cycle) {
      guard(`walk.${k}`, () => models.guard(guardStep(k)));
      if (k % 2 === 0) guard(`carry.${k / 2}`, () => [...models.guard({ ...guardStep(k), carries: true, brows: 1 }), ...models.hangingCat([31, 0, 58], guardStep(k).swing!)]);
    }
  }
  for (let d = 0; d < DIRECTIONS; d++) {
    const turn = (d / DIRECTIONS) * 2 * Math.PI;
    const dog = (name: string, parts: () => Part[]): void => { list.push(figure("dog", `dog.${name}.${d}`, parts, turn)); };
    for (const k of cycle) dog(`walk.${k}`, () => models.dog({ legs: catStep(k, 11, 6), tail: sin((k / STEPS) * 4 * Math.PI), bob: 1.6 * Math.abs(cos((k / STEPS) * 2 * Math.PI)), mouth: true }));
    // Glad: the tail goes from side to side, and the mouth opens for a bark.
    for (const k of [0, 1]) dog(`glad.${k}`, () => models.dog({ bow: 0.5, tail: k ? 1 : -1 }));
    dog("bark.0", () => models.dog({ headUp: 3, tail: 0.6, mouth: true, legs: [[2, 3], [2, 3], [0, 0], [0, 0]], bob: 1.4 }));
  }
  // On its blanket it always lies the same way.
  for (const k of [0, 1]) list.push(figure("dog", `dog.sleep.${k}`, () => models.sleepingDog(k), Math.PI / 4));
  list.push(figure("dog", "dog.stretch", () => models.dog({ bow: 1, eyes: "closed", tail: 0.3 }), Math.PI / 4));
  list.push(figure("dog", "face.dog", () => models.dogHead([0, 0, 0], { mouth: true }), Math.PI / 4));
  for (const k of [0, 1]) list.push(figure("cat", `cat.sleep.${k}`, () => models.sleepingCat(k), 0.9));
  list.push(figure("things", "vase", models.vase), figure("things", "shards", models.shards));
  // For the bubble over a guard.
  list.push(figure("things", "face", () => models.catHead([0, 0, 0], {}), Math.PI / 4));
  list.push(figure("things", "face.meow", () => models.catHead([0, 0, 0], { mouth: true, eyes: "closed" }), Math.PI / 4));
  // One picture for each look and size that a level uses.
  const looks = new Map(LEVEL_DATA.flatMap(({ things }) => things).map(({ look, size: [w, d], height }) =>
    [`${look}.${w * T}x${d * T}x${height}`, [look, w * T, d * T, height] as const]));
  for (const [name, [look, w, d, h]] of looks) list.push(figure("things", name, () => models.THINGS[look]([w, d, h])));
  for (const [name, [look, w, d, h]] of looks) if (look === "lamp") list.push(figure("things", name.replace("lamp", "lamp-off"), () => models.THINGS["lamp-off"]([w, d, h])));
  for (const level of LEVEL_DATA) list.push({ sheet: `room-${level.id}`, name: `room.${level.id}`, make: () => roomPicture(level, RES) });
  return list;
}

type Made = Readonly<{ index: number; picture: Image; left: number; top: number }>;

if (isMainThread) {
  const only = process.argv.slice(2);
  const all = jobs();
  const wanted = all.map((job, index) => ({ job, index })).filter(({ job }) => only.length === 0 || only.some((name: string) => job.sheet === name || job.sheet.startsWith(`${name}-`)));
  if (wanted.length === 0) throw new Error(`There is no sheet "${only.join(" ")}". Sheets: cat, guard, dog, things, room, room-<level>`);
  const queue = wanted.map(({ index }) => index);
  const made = new Map<number, Made>();
  const started = performance.now();
  await Promise.all(Array.from({ length: Math.min(availableParallelism(), queue.length) }, () => new Promise<void>((done, failed) => {
    const worker = new Worker(new URL(import.meta.url));
    const next = (): void => { const index = queue.shift(); if (index === undefined) { void worker.terminate(); done(); } else worker.postMessage(index); };
    worker.on("message", (result: Made) => { made.set(result.index, result); next(); });
    worker.on("error", failed);
    next();
  })));
  mkdirSync(new URL("assets/", root), { recursive: true });
  const file = new URL("src/frames.ts", root);
  const known: { sheets: Record<string, unknown>; frames: Record<string, unknown> } = { sheets: {}, frames: {} };
  try {
    const old = readFileSync(file, "utf8");
    Object.assign(known.sheets, JSON.parse(/SHEETS = (\{.*\}) as const;/.exec(old)![1]));
    for (const line of old.matchAll(/^ {2}("[^"]+"): (\[.*\]),$/gm)) known.frames[JSON.parse(line[1])] = JSON.parse(line[2]);
  } catch { /* The first time there is no file. */ }
  const round = (n: number): number => Math.round(n * 100) / 100;
  for (const sheet of new Set(wanted.map(({ job }) => job.sheet))) {
    const here = wanted.filter(({ job }) => job.sheet === sheet);
    const pictures = here.map(({ index }) => made.get(index)!.picture);
    const single = pictures.length === 1;
    const area = pictures.reduce((sum, { width, height }) => sum + (width + 2) * (height + 2), 0);
    const packed = single ? { sheet: pictures[0], at: [[0, 0] as const] } : sheetOf(pictures, Math.max(256, Math.ceil(Math.sqrt(area * 1.06) / 64) * 64));
    writeFileSync(new URL(`assets/${sheet}.png`, root), encodePng(packed.sheet));
    known.sheets[sheet] = [packed.sheet.width, packed.sheet.height];
    for (const name of Object.keys(known.frames)) if (known.frames[name] && (known.frames[name] as unknown[])[0] === sheet) delete known.frames[name];
    here.forEach(({ job, index }, i) => {
      const { picture, left, top } = made.get(index)!;
      known.frames[job.name] = [sheet, ...packed.at[i], picture.width, picture.height, round(left), round(top)];
    });
    console.log(`assets/${sheet}.png  ${packed.sheet.width} x ${packed.sheet.height}, ${here.length} frames`);
  }

  const lines = Object.entries(known.frames).sort(([a], [b]) => (a < b ? -1 : 1)).map(([name, frame]) => `  ${JSON.stringify(name)}: ${JSON.stringify(frame)},`);
  writeFileSync(file, `/** Made by tools/bake.ts. Do not edit: change tools/models.ts or tools/room.ts and run it again. */

/** Pixels of a sheet for each pixel at zoom 1. */
export const RES = ${RES};
/** A figure is there from so many sides, and its walk has so many steps. */
export const DIRECTIONS = ${DIRECTIONS};
export const STEPS = ${STEPS};
/** Width and height of each sheet. */
export const SHEETS = ${JSON.stringify(known.sheets)} as const;
export type Sheet = keyof typeof SHEETS;
export type Frame = readonly [sheet: Sheet, x: number, y: number, w: number, h: number, left: number, top: number];
/** Where a frame is on its sheet, and where its upper left corner is, seen from the point on the floor where the figure stands. */
export const FRAMES: Readonly<Record<string, Frame>> = {
${lines.join("\n")}
};
`);
  console.log(`src/frames.ts  ${lines.length} frames, ${Math.round((performance.now() - started) / 1000)} s`);
} else {
  const all = jobs();
  parentPort!.on("message", (index: number) => {
    const job = all[index];
    const { picture, x0, y0 } = job.make();
    const cut = trimmed(picture);
    parentPort!.postMessage({ index, picture: cut.picture, left: x0 + cut.left / RES, top: y0 + cut.top / RES } satisfies Made);
  });
}
