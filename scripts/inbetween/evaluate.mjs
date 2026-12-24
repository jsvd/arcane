// Node 24. Compare the prototype of #106 with the hidden hand-drawn frames of the smith.
// node scripts/inbetween/evaluate.mjs [folder]    print the tables. With a folder, write contact.png and playback.png there
//
// The rule for a motion, written before the smith was measured. The prototype is worth using only if in every hidden
// frame of the motion, in the "hard" output that a pixel sprite needs:
//   1. fewer than half as many pixels are wrong as when the artist starts from a copy of the nearest keyframe,
//   2. the planted foot has not moved and has no wrong pixel,
//   3. the figure is in as many pieces as in the hand-drawn frame, and
//   4. a person who looks at the contact sheet finds nothing torn. The script cannot check this one.
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { compareFrames } from "../../runtime/assets/compare.ts";
import { GENERATORS } from "../../runtime/assets/generators.ts";
import { createImage, crop, paste, pixel } from "../../runtime/assets/image.ts";
import { encodePng } from "../../runtime/assets/png.mjs";
import { openWorkspace } from "../../runtime/assets/build.mjs";
import { encodeAnimation } from "./apng.mjs";
import { inbetween } from "./gated-flow.ts";

export const smithFolder = join(dirname(fileURLToPath(import.meta.url)), "smith");
const files = openWorkspace(smithFolder);
export const manifest = JSON.parse(files.text("smith.assets.json"));
const { frame, sources, sprites } = manifest;
const { colors } = sources.rest.params;

/** The cells of a text drawing. */
function drawing(path) {
  const strip = GENERATORS["pixel-text"].generate([{ name: path, text: files.text(path) }], { colors }, frame);
  return Array.from({ length: strip.width / frame.w }, (_, i) => crop(strip, { x: i * frame.w, y: 0, ...frame }));
}

const MOTIONS = {
  breath: "slow, 2 pixels", step: "step, one foot planted", raise: "lift through an arc", swing: "fast swing", recover: "return, medium",
};
/** Every hidden frame, with the keys and the time that each method gets. */
export const cases = Object.entries(MOTIONS).flatMap(([motion, about]) => {
  const { inputs, params: { span, times } } = sources[motion];
  const [from, to] = inputs.map((key) => drawing(`keys/${key}.txt`)[0]);
  const hidden = drawing(`hand/${motion}.txt`);
  return times.map((time, i) => ({ name: times.length > 1 ? `${motion} ${i + 1}` : motion, motion, cell: i, about, from, to, t: time / span, hidden: hidden[i] }));
});

/** Both frames on top of each other, each as strong as it is near in time. */
function crossfade(a, b, t) {
  const result = createImage(a.width, a.height);
  for (let at = 0; at < result.data.length; at += 4) {
    const [weightA, weightB] = [a.data[at + 3] * (1 - t), b.data[at + 3] * t];
    if (weightA + weightB === 0) continue;
    for (let i = 0; i < 3; i++) result.data[at + i] = Math.round((a.data[at + i] * weightA + b.data[at + i] * weightB) / (weightA + weightB));
    result.data[at + 3] = Math.round(weightA + weightB);
  }
  return result;
}

/** No method gets the hidden frame. */
export const METHODS = {
  "nearest key": (a, b, t) => (t <= 0.5 ? a : b),
  crossfade,
  "gated, soft": (a, b, t) => inbetween(a, b, t, { pixels: "soft" }),
  "no gate, soft": (a, b, t) => inbetween(a, b, t, { pixels: "soft", gate: false }),
  "gated, hard": (a, b, t) => inbetween(a, b, t, { pixels: "hard" }),
};

/** The boot of the planted foot has the same 6 x 3 pixels in every drawing. */
const FOOT = { x: 16, y: 41, w: 6, h: 3 };

/** How far the planted boot moved, by the shift that fits it best, and how many of its pixels are wrong where it should be. */
export function plantedFoot(image, hidden) {
  const boot = crop(hidden, FOOT);
  const wrongAt = (dx, dy) => {
    let wrong = 0;
    for (let y = 0; y < FOOT.h; y++) {
      for (let x = 0; x < FOOT.w; x++) {
        if (pixel(boot, x, y).join() !== pixel(image, FOOT.x + x + dx, FOOT.y + y + dy).join()) wrong++;
      }
    }
    return wrong;
  };
  const shifts = [];
  for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) shifts.push({ drift: Math.hypot(dx, dy), wrong: wrongAt(dx, dy) });
  shifts.sort((a, b) => a.wrong - b.wrong || a.drift - b.drift);
  return { drift: shifts[0].drift, wrong: wrongAt(0, 0) };
}

/** Groups of visible pixels that touch, corners included. A frame that is torn has more than one. */
export function pieces(image) {
  const seen = new Set();
  let count = 0;
  for (let start = 0; start < image.width * image.height; start++) {
    if (seen.has(start) || image.data[start * 4 + 3] === 0) continue;
    count++;
    const open = [start];
    seen.add(start);
    while (open.length) {
      const at = open.pop();
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const [x, y] = [(at % image.width) + dx, Math.floor(at / image.width) + dy];
          const next = y * image.width + x;
          if (pixel(image, x, y)[3] === 0 || seen.has(next)) continue;
          seen.add(next);
          open.push(next);
        }
      }
    }
  }
  return count;
}

export function measure(image, { from, to, hidden }) {
  const compared = compareFrames(image, hidden, [from, to]);
  const { visible, missing, extra, recolored } = compared;
  return {
    ...compared, wrong: missing + extra + recolored, overlap: (visible - missing) / (visible + extra),
    foot: plantedFoot(image, hidden), pieces: pieces(image),
  };
}

export const evaluate = () => cases.map((one) => ({
  ...one, results: Object.fromEntries(Object.entries(METHODS).map(([name, make]) => {
    const image = make(one.from, one.to, one.t);
    return [name, { image, ...measure(image, one) }];
  })),
}));

/**
 * What an artist does without any tool: copy the nearest key and move everything above one row by whole pixels.
 * The row and the move are the best ones for the hidden frame, as an artist who knows the pose would pick them.
 * Added after the first results.
 */
export function movedCopy(one) {
  const key = METHODS["nearest key"](one.from, one.to, one.t);
  let best = null;
  for (let row = 0; row <= frame.h; row++) {
    for (let dy = -3; dy <= 3; dy++) {
      for (let dx = -4; dx <= 4; dx++) {
        const image = createImage(frame.w, frame.h);
        for (let y = 0; y < frame.h; y++) {
          for (let x = 0; x < frame.w; x++) image.data.set(y < row ? pixel(key, x - dx, y - dy) : pixel(key, x, y), (y * frame.w + x) * 4);
        }
        const { missing, extra, recolored } = compareFrames(image, one.hidden, []);
        const wrong = missing + extra + recolored;
        if (!best || wrong < best.wrong) best = { wrong, row, dx, dy };
      }
    }
  }
  return best;
}

/** Parts 1 to 3 of the rule at the top, for each motion. */
export function verdicts(evaluated) {
  return Object.keys(MOTIONS).map((motion) => {
    const reasons = evaluated.filter((one) => one.motion === motion).flatMap(({ name, hidden, results }) => {
      const [copy, made] = [results["nearest key"], results["gated, hard"]];
      return [
        made.wrong * 2 >= copy.wrong && `${name}: ${made.wrong} wrong pixels against ${copy.wrong} in a copy`,
        (made.foot.drift > 0 || made.foot.wrong > 0) && `${name}: the planted foot has ${made.foot.wrong} wrong pixels`,
        made.pieces !== pieces(hidden) && `${name}: in ${made.pieces} pieces`,
      ].filter(Boolean);
    });
    return { motion, passes: reasons.length === 0, reasons };
  });
}

const BACKGROUND = [106, 138, 106, 255];
/** Paint over a flat background and enlarge, so that soft pixels look as they do in a game. */
function show(image, scale) {
  const result = createImage(image.width * scale, image.height * scale);
  for (let y = 0; y < result.height; y++) {
    for (let x = 0; x < result.width; x++) {
      const [r, g, b, a] = pixel(image, Math.floor(x / scale), Math.floor(y / scale));
      result.data.set([r, g, b].map((value, i) => Math.round((value * a + BACKGROUND[i] * (255 - a)) / 255)).concat(255), (y * result.width + x) * 4);
    }
  }
  return result;
}

/** A row for each hidden frame: first key, second key, hand-drawn, then every method. */
function contactSheet(evaluated) {
  const rows = evaluated.map(({ from, to, hidden, results }) => [from, to, hidden, ...Object.values(results).map((result) => result.image)]);
  const sheet = createImage(rows[0].length * (frame.w + 2), rows.length * (frame.h + 2));
  rows.forEach((row, y) => row.forEach((image, x) => paste(sheet, image, x * (frame.w + 2), y * (frame.h + 2))));
  return show(sheet, 3);
}

/** All animations after each other at the speed of the game: hand-drawn, nearest key, crossfade, gated soft, gated hard. */
function playback(evaluated) {
  const shown = ["hand-drawn", "nearest key", "crossfade", "gated, soft", "gated, hard"];
  return Object.values(sprites).flatMap(({ source, cells, fps, loop }) => {
    const once = cells.map((cell) => (typeof cell === "number" ? [source, cell] : cell));
    return (loop ? [...once, ...once] : once).map(([id, cell]) => {
      const made = evaluated.find((one) => one.motion === id && one.cell === cell);
      const row = createImage(shown.length * frame.w, frame.h);
      shown.forEach((name, x) => paste(row, made ? (name === "hand-drawn" ? made.hidden : made.results[name].image) : drawing(`keys/${id}.txt`)[0], x * frame.w, 0));
      return { image: show(row, 3), seconds: 1 / fps };
    });
  });
}

if (import.meta.main) {
  const evaluated = evaluate();
  console.log("| Hidden frame | Method | Wrong | Missing | Extra | Recolored | Overlap | Fringe | New colors | Foot drift | Foot wrong | Pieces |");
  console.log("| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |");
  for (const { name, results } of evaluated) {
    for (const [method, r] of Object.entries(results)) {
      console.log(`| ${[name, method, r.wrong, r.missing, r.extra, r.recolored, `${(r.overlap * 100).toFixed(0)}%`, r.soft, r.newColors,
        r.foot.drift.toFixed(1), r.foot.wrong, r.pieces].join(" | ")} |`);
    }
  }
  console.log();
  for (const { motion, passes, reasons } of verdicts(evaluated)) console.log(`${motion} (${MOTIONS[motion]}): ${passes ? "passes 1 to 3" : `fails. ${reasons.join(". ")}`}`);
  console.log("\nNearest key with everything above one row moved, chosen with the hidden frame in view:");
  for (const one of evaluated) {
    const { wrong, row, dx, dy } = movedCopy(one);
    console.log(`${one.name}: ${wrong} wrong pixels, rows 0 to ${row - 1} moved by ${dx}, ${dy}`);
  }
  console.log("\nReviewed cells:");
  for (const [name, { fixes = [] }] of Object.entries(sources)) {
    for (const { file, cell } of fixes) {
      const one = evaluated.find((other) => other.motion === name && other.cell === cell);
      const [cleaned, made] = [files.image(file), one.results["gated, hard"].image];
      const { missing, extra, recolored } = compareFrames(cleaned, made, []);
      console.log(`${name}: ${missing + extra + recolored} pixels changed by hand, then ${measure(cleaned, one).wrong} differ from the hidden frame`);
    }
  }
  const folder = process.argv[2];
  if (folder) {
    mkdirSync(folder, { recursive: true });
    writeFileSync(join(folder, "contact.png"), encodePng(contactSheet(evaluated)));
    writeFileSync(join(folder, "playback.png"), encodeAnimation(playback(evaluated)));
  }
}
