// Node 24. Measures the methods of docs/audits/lighting-elevation.md and draws its pictures.
// node scripts/lighting/evaluate.mjs [folder for the result, default docs/audits/lighting-elevation]
// node scripts/lighting/evaluate.mjs --pictures      only draws, after a full run
//
// The brute-force references take most of the time, about five minutes on two cores, and as long again for the rest. They are kept in
// LIGHT_CACHE, by default a folder in the system's temporary folder. Delete it after changing the scene.
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { availableParallelism, tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { isMainThread, parentPort, Worker, workerData } from "node:worker_threads";
import { play, VARIANTS } from "./balcony.ts";
import { gather, SplitCascades } from "./cascades.ts";
import { engineGi } from "./engine-gi.ts";
import { flicker, regionsOf, stray, wrong } from "./measure.ts";
import { directAt, engine, floors, shadowRays, unshadowed } from "./methods.ts";
import { reference } from "./reference.ts";
import { HEIGHT, surfacesOf, WIDTH } from "./view.ts";
import { drawPictures } from "./pictures.mjs";

export const SAMPLES = 256;
const cache = process.env.LIGHT_CACHE ?? join(tmpdir(), "arcane-light-references");
const fitted = JSON.parse(readFileSync(new URL("fitted.json", import.meta.url), "utf8"));
const home = fileURLToPath(new URL("../../docs/audits/lighting-elevation", import.meta.url));
const size = WIDTH * HEIGHT;

/** Frames that show the same have one reference, and so has a frame that only the camera changes. */
const keyOf = ({ state: { torch, hero, variant } }, seed = 0) => `${variant}-${torch.x}-${hero.x}-${hero.y}-${SAMPLES}-${seed}.bin`;

export function loadReference(shot, seed = 0) {
  const file = join(cache, keyOf(shot, seed));
  if (!existsSync(file)) {
    const { direct, bounce } = reference(surfacesOf(shot.state), shot.state, SAMPLES, seed);
    const both = new Float32Array(size * 2);
    both.set(direct);
    both.set(bounce, size);
    writeFileSync(`${file}.${process.pid}.${workerData?.id}`, both);
    renameSync(`${file}.${process.pid}.${workerData?.id}`, file);
  }
  const bytes = readFileSync(file);
  const both = new Float32Array(bytes.buffer, bytes.byteOffset, size * 2);
  const [direct, bounce] = [both.slice(0, size), both.slice(size)];
  return { direct, bounce, light: direct.map((light, i) => light + bounce[i]) };
}

/** Name → a function that makes one run through the frames. Only the prototype with `keep` remembers a frame. */
export const METHODS = {
  "engine": () => (surfaces, state) => engine(surfaces, state, fitted.engine, "flat"),
  "engine-gi": () => (surfaces, state, pan) => {
    const gi = engineGi(state, fitted.engineWithGi, pan);
    const { light, counts } = engine(surfaces, state, fitted.engineWithGi, "flat", gi.light);
    return { light, counts: { ...counts, reads: gi.reads, bytes: gi.bytes } };
  },
  "normals": () => (surfaces, state) => engine(surfaces, state, fitted.engine, "normals"),
  "relief": () => (surfaces, state) => engine(surfaces, state, fitted.engine, "shadows"),
  "unshadowed": () => (surfaces, state) => unshadowed(surfaces, state, fitted.ambient),
  "floors": () => (surfaces, state) => floors(surfaces, state, fitted.ambient),
  "shadow-rays": () => (surfaces, state) => shadowRays(surfaces, state, fitted.ambient),
  "split": () => prototype({}),
  "one-cascade": () => prototype({ cascades: 1 }),
  "split-blend": () => prototype({ keep: 0.8, reseed: true }),
  "one-cascade-blend": () => prototype({ cascades: 1, keep: 0.8, reseed: true }),
  "split-one-height": () => prototype({ storeys: false }),
  "split-paper": () => prototype({ faces: false, reach: 1.6 }),
  "split-finds-torch": () => prototype({ torch: "probes" }),
  "no-sharing": () => (surfaces, state, pan) => gather(surfaces, state, 1, pan),
};
function prototype(settings) {
  const cascades = new SplitCascades(settings);
  return (surfaces, state, pan) => cascades.render(surfaces, state, pan);
}

const average = (list) => list.reduce((a, b) => a + b, 0) / list.length;

function measure(variant) {
  const shots = play(variant);
  const closed = play("closed");
  const views = shots.map(({ state }) => surfacesOf(state));
  const rights = shots.map((shot) => loadReference(shot));
  const regions = views.map((view, i) => regionsOf(view, rights[i]));
  const noShade = closed.map((shot) => loadReference(shot));
  // Where the opening lets the torch in, and where the thin wall keeps it out
  const closedViews = closed.map(({ state }) => surfacesOf(state));
  const pools = shots.map((_, i) => {
    const onFloor = (view) => new Set(view.pixels.filter((_, k) => !view.storeys[k]));
    const [now, before] = [onFloor(views[i]), onFloor(closedViews[i])];
    return regions[i].all.filter((p) => now.has(p) && before.has(p) && rights[i].direct[p] > 0 && noShade[i].direct[p] === 0);
  });
  const behind = shots.map((_, i) => views[i].pixels.reduce((found, pixel, k) => {
    const [x, y, z] = views[i].points.subarray(k * 3, k * 3 + 3);
    if (y > 250 && z < 1 && x > 72 && x < 248 && rights[i].direct[pixel] === 0 && noShade[i].direct[pixel] > 0) found.push(pixel);
    return found;
  }, []));
  // Pixels that show the same point of the same surface in both frames, and whose light stays
  const steady = shots.map((_, i) => i === 0 ? [] : regions[i].all.filter((pixel) =>
    rights[i].light[pixel] === rights[i - 1].light[pixel]));
  const both = shots.map((_, i) => {
    if (i === 0) return [];
    const before = new Set(regions[i - 1].all);
    return regions[i].all.filter((pixel) => before.has(pixel));
  });

  const results = {};
  for (const [name, start] of Object.entries(METHODS)) {
    const [run, runClosed] = [start(), start()];
    const times = [], counts = [], lights = [];
    let added = 0, addedRight = 0;
    shots.forEach(({ state, pan }, i) => {
      const began = performance.now();
      const result = run(views[i], state, pan);
      times.push(performance.now() - began);
      counts.push(result.counts);
      lights.push(result.light);
      if (variant === "opening") {
        const without = runClosed(closedViews[i], closed[i].state, pan).light;
        for (const pixel of pools[i]) {
          added += result.light[pixel] - without[pixel];
          addedRight += rights[i].light[pixel] - noShade[i].light[pixel];
        }
      }
    });
    const over = (region, value) => average(shots.map((_, i) => value(region(i), lights[i], rights[i].light)).filter((x) => !Number.isNaN(x)));
    const change = (phase, region) => {
      const parts = shots.flatMap((shot, i) => shot.phase === phase && i > 0
        ? [flicker(region[i], [lights[i - 1], lights[i]], [rights[i - 1].light, rights[i].light])] : []);
      return { mean: average(parts.map((part) => part.mean)), p99: Math.max(...parts.map((part) => part.p99)) };
    };
    const sorted = times.slice(1).sort((a, b) => a - b);
    const last = counts.at(-1);
    results[name] = {
      strayShielded: over((i) => regions[i].shielded, stray),
      strayBehindWall: variant === "wall" ? over((i) => behind[i], stray) : null,
      openingAdds: variant === "opening" ? added / addedRight : null,
      wrong: over((i) => regions[i].all, wrong),
      wrongInShade: over((i) => regions[i].shade, wrong),
      wrongShielded: over((i) => regions[i].shielded, wrong),
      wrongInRoom: over((i) => regions[i].inRoom, wrong),
      flicker: { still: change("still", both), walk: change("walk", steady), pan: change("pan", both), torch: change("torch", both) },
      raysPerPixel: Math.max(...counts.map((c, i) => c.rays / views[i].pixels.length)),
      reads: Math.max(...counts.map((c) => c.reads ?? 0)),
      probes: last.probes ? counts.map((c) => c.probes).reduce((a, b) => a.map((x, n) => Math.max(x, b[n]))) : null,
      bytes: Math.max(...counts.map((c) => c.bytes ?? 0)),
      pixelsWithoutProbe: Math.max(...counts.map((c) => c.holes ?? 0)),
      scriptMs: { median: sorted[Math.floor(sorted.length / 2)], p95: sorted[Math.floor(sorted.length * 0.95)] },
    };
  }

  // Error of a second reference with other rays: what the numbers above cannot resolve
  const at = 24;
  const again = loadReference(shots[at], 1);
  const noiseFloor = { wrong: wrong(regions[at].all, again.light, rights[at].light), wrongInShade: wrong(regions[at].shade, again.light, rights[at].light) };

  // The same frame with fewer and more rays, and how much it changes when the camera moves by one pixel
  const budget = [1 / 16, 1 / 4, 1, 2, 4, 8].map((rays) => {
    const [state, view, right] = [shots[at].state, views[at], rights[at].light];
    const both = (run) => {
      const [first, second] = [run(0), run(1)];
      return { wrong: wrong(regions[at].shade, first, right), inRoom: wrong(regions[at].inRoom, first, right), pan: flicker(regions[at].all, [first, second], [right, right]) };
    };
    return {
      rays, split: both((pan) => new SplitCascades({ rays }).render(view, state, pan).light),
      oneCascade: both((pan) => new SplitCascades({ rays, cascades: 1 }).render(view, state, pan).light),
      noSharing: rays < 1 ? null : both((pan) => gather(view, state, rays, pan).light),
    };
  });

  // The stones of the balcony alone, with the same straight light for all: flat, normals, and short shadow rays
  const relief = Object.fromEntries([["flat", 0], ["normals", 0], ["shadows", 2], ["shadows", 4], ["shadows", 8], ["shadows", 16]].map(([kind, reads]) => {
    const lights = shots.map(({ state: { torch } }, i) => {
      const light = rights[i].bounce.slice();
      views[i].pixels.forEach((pixel, k) => { light[pixel] += directAt(views[i], k, torch.x, torch.y, torch.z, kind, reads); });
      return light;
    });
    const stones = views.map((view) => [...view.pixels.filter((_, k) => view.stones[k] && view.storeys[k])]);
    const moving = shots.flatMap((shot, i) => shot.phase === "torch" ? [flicker(stones[i], [lights[i - 1], lights[i]], [rights[i - 1].light, rights[i].light]).mean] : []);
    return [`${kind}${reads || ""}`, { wrong: average(lights.map((light, i) => wrong(stones[i], light, rights[i].light))), torch: average(moving) }];
  }));
  const share = (field) => shots.reduce((sum, _, i) => sum + pools[i].reduce((part, p) => part + rights[i][field][p] - noShade[i][field][p], 0), 0);

  // Frames after the torch jumps, until the brightness is within a tenth of where it ends
  const [from, to] = [shots[0], shots[32]];
  const warmUp = Object.fromEntries(["split", "split-blend", "one-cascade-blend"].map((name) => {
    const run = METHODS[name]();
    for (let i = 0; i < 24; i++) run(views[0], from.state, 0);
    const after = Array.from({ length: 24 }, () => wrong(regions[32].shade, run(views[32], to.state, 0).light, rights[32].light));
    const end = average(after.slice(-8));
    return [name, after.findIndex((_, i) => after.slice(i).every((value) => value <= end * 1.1)) + 1];
  }));

  return {
    results, noiseFloor, budget, relief, warmUp, straightShareOfPool: share("direct") / share("light"),
    region: { shielded: regions[at].shielded.length, pool: pools[at].length, behind: behind[at].length, visible: views[at].pixels.length } };
}

if (!isMainThread) {
  parentPort.on("message", ({ job, variant, frame, seed }) => {
    if (job === "reference") loadReference(play(variant)[frame], seed);
    parentPort.postMessage(job === "measure" ? measure(variant) : null);
  });
} else if (process.argv[2] === "--pictures") {
  drawPictures(home, { METHODS, loadReference });
} else {
  mkdirSync(cache, { recursive: true });
  const folder = process.argv[2] ?? home;
  mkdirSync(folder, { recursive: true });
  const seen = new Set();
  const jobs = VARIANTS.flatMap((variant) => play(variant).flatMap((shot, frame) => {
    if (seen.has(keyOf(shot))) return [];
    seen.add(keyOf(shot));
    return [{ job: "reference", variant, frame, seed: 0 }];
  }).concat({ job: "reference", variant, frame: 24, seed: 1 }));
  const workers = Array.from({ length: Math.min(availableParallelism(), 8) }, (_, id) => new Worker(new URL(import.meta.url), { workerData: { id } }));
  const run = async (list) => {
    const answers = [];
    let next = 0;
    await Promise.all(workers.map(async (worker) => {
      while (next < list.length) {
        const mine = next++;
        answers[mine] = await new Promise((done, fail) => {
          worker.once("message", (answer) => { worker.off("error", fail); done(answer); });
          worker.once("error", fail);
          worker.postMessage(list[mine]);
        });
      }
    }));
    return answers;
  };
  await run(jobs);
  const answers = await run(VARIANTS.map((variant) => ({ job: "measure", variant })));
  await Promise.all(workers.map((worker) => worker.terminate()));

  const [{ state }] = play("closed");
  const view = surfacesOf(state);
  const right = loadReference({ state }).light;
  const top = [...view.pixels].filter((_, i) => view.stones[i] && view.storeys[i]);
  const unit = average(top.map((pixel) => right[pixel]));
  const rounded = JSON.parse(JSON.stringify({ size: [WIDTH, HEIGHT], samples: SAMPLES, unit, fitted, ...Object.fromEntries(VARIANTS.map((variant, i) => [variant, answers[i]])) }),
    (_, value) => typeof value === "number" ? Number(value.toPrecision(4)) : value);
  writeFileSync(join(folder, "results.json"), JSON.stringify(rounded, null, 1) + "\n");
  drawPictures(folder, { METHODS, loadReference });
  for (const variant of VARIANTS) {
    console.log(`\n${variant}`);
    console.table(Object.fromEntries(Object.entries(rounded[variant].results).map(([name, r]) => [name, {
      "stray %": +(100 * r.strayShielded / unit).toFixed(2), "behind wall %": r.strayBehindWall === null ? "" : +(100 * r.strayBehindWall / unit).toFixed(2),
      "opening adds %": r.openingAdds === null ? "" : +(100 * r.openingAdds).toFixed(1), wrong: r.wrong, shade: r.wrongInShade, shielded: r.wrongShielded, room: r.wrongInRoom,
      "walk mean": r.flicker.walk.mean, "walk p99": r.flicker.walk.p99, "pan mean": r.flicker.pan.mean, "pan p99": r.flicker.pan.p99, "torch mean": r.flicker.torch.mean,
      rays: r.raysPerPixel, bytes: r.bytes, ms: r.scriptMs.median,
    }])));
    const { results, ...rest } = rounded[variant];
    console.log(JSON.stringify(rest));
  }
}
