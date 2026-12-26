// The part of `sculpt()` that needs Node: files, and a worker on every processor.
import { mkdirSync } from "node:fs";
import { availableParallelism } from "node:os";
import { join, relative, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { Worker, isMainThread, parentPort, workerData } from "node:worker_threads";
import { buildManifest, codeOf, openWorkspace, styleFor } from "./build.mjs";
import { generateSource } from "./build.ts";
import { AssetError } from "./manifest.ts";
import { rgbOf } from "./style.ts";
import { jobsOf, paintJob, sourcesOf } from "./sculpture.ts";

/** Runs the script in workers, and each of them paints one frame after the other. */
async function paintAll(script, sculpture, jobs) {
  const painted = [];
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(availableParallelism(), jobs.length) }, async () => {
    const worker = new Worker(new URL(script), { workerData: { sculpts: sculpture.id } });
    try {
      await new Promise((done, failed) => {
        const more = () => { if (next < jobs.length) worker.postMessage(next++); else done(); };
        worker.on("message", ({ index, frame, problems }) => {
          if (problems) return failed(new AssetError(problems));
          painted[index] = frame;
          more();
        });
        worker.on("error", failed);
        worker.on("exit", () => failed(new Error(`A worker ended before it had painted. Does ${script} call sculpt() for "${sculpture.id}" each time?`)));
        more();
      });
    } finally {
      await worker.terminate();
    }
  }));
  return painted;
}

/** The other side: paints what it is asked for, until it is stopped. */
function serve(sculpture) {
  const jobs = jobsOf(sculpture);
  parentPort.on("message", (index) => {
    try {
      parentPort.postMessage({ index, frame: paintJob(sculpture, jobs[index]) });
    } catch (error) {
      if (!(error instanceof AssetError)) throw error;
      parentPort.postMessage({ index, problems: error.problems });
    }
  });
  return new Promise(() => {});
}

const known = new Set();

/** What `style.json` says, unless the script says something else. `outline: undefined` is no outline. */
function inStyle(sculpture, found) {
  if (!found) return sculpture;
  const { edges, outline } = found.style;
  return { ...(edges && { edges }), ...(outline && { outline: { ...outline, color: rgbOf(outline.color) } }), ...sculpture };
}

export async function makeSheet(script, own) {
  const place = resolve(fileURLToPath(script), "..", own.folder ?? "../src/assets");
  let style = null, sculpture = own;
  try {
    style = styleFor(place);
    sculpture = inStyle(own, style);
  } catch (error) {
    if (!(error instanceof AssetError) || !isMainThread) throw error;
    console.error(`${own.id}: not painted\n${error.problems.map((problem) => `  ${problem}`).join("\n")}`);
    process.exitCode = 1;
    return;
  }
  if (!isMainThread) return workerData?.sculpts === sculpture.id ? serve(sculpture) : undefined;
  const path = fileURLToPath(script);
  const folder = resolve(path, "..", sculpture.folder ?? "../src/assets");
  const file = `${sculpture.id}.assets.json`, manifestPath = join(folder, file);
  try {
    if (known.has(manifestPath)) throw new AssetError([`There are two sculptures with the id "${sculpture.id}"`]);
    known.add(manifestPath);
    const files = openWorkspace(folder);
    const origin = { script: relative(folder, path).replaceAll("\\", "/"), code: codeOf(path, style) };
    if (!isPainted(files, file, origin.code)) {
      const started = performance.now();
      const jobs = jobsOf(sculpture);
      if (jobs.length === 0) throw new AssetError(["sprites has no sprite"]);
      const painted = await paintAll(script, sculpture, jobs);
      const { manifest, images } = sourcesOf(sculpture, jobs, painted, origin);
      mkdirSync(folder, { recursive: true });
      files.write(file, `${JSON.stringify(manifest, null, 2)}\n`);
      // Kept with a record, as from every tool that a build does not run by itself
      for (const [id, image] of Object.entries(images)) await generateSource(files, file, id, { name: "sculpt", version: "1", generate: () => image });
      const { w, h } = manifest.frame;
      console.log(`${relative(".", manifestPath)}: painted ${jobs.length} frames of ${w} x ${h} pixels in ${((performance.now() - started) / 1000).toFixed(1)} s`);
    }
  } catch (error) {
    if (!(error instanceof AssetError)) throw error;
    console.error(`${sculpture.id}: not painted, and the last sheet was kept\n${error.problems.map((problem) => `  ${problem}`).join("\n")}`);
    process.exitCode = 1;
    return;
  }
  buildManifest(manifestPath, { check: false });
}

/** Whether the pictures of a manifest are there and come from this code. The build finds out whether someone changed them. */
function isPainted(files, file, code) {
  try {
    const { id, sources } = JSON.parse(files.text(file));
    const there = files.list("generated");
    return Object.entries(sources).every(([name, { params }]) => params.code === code && there.includes(`${id}.${name}.json`) && there.includes(`${id}.${name}.png`));
  } catch {
    return false; // Never made, or no manifest of ours. It is written again
  }
}
