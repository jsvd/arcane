// Node 24. Start demos in a real window and check that they render.
// ARCANE_BIN=target/debug/arcane node scripts/smoke-demos.mjs [entry.ts ...]
//
// A demo passes when it serves two frame captures 2 s apart, the last frame is not a single flat color, and the log
// has no script, render or GPU error. This does not check that the picture is right. Look at the saved PNGs for that.
//
// Entry paths are relative to the root of the repository. Default: every demo that opens a window. SMOKE_OUT is the
// folder for logs and PNGs (default: a new temporary one). It needs a GPU or a Vulkan driver such as Mesa's software
// driver (apt: mesa-vulkan-drivers), and on Linux also xvfb-run.
import { globSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { decodePng, openWindow, root, sleep } from "./agent/window.mjs";

const ERRORS = /\[frame\] Error|Render error|Frame callback error|panicked|\[watchdog\]|Validation Error|SPIR-V ERROR|Shader .*[Ee]rror|^ +Error: /m;
const out = process.env.SMOKE_OUT ?? mkdtempSync(join(tmpdir(), "arcane-demos-"));
mkdirSync(out, { recursive: true });

function isFlat({ width, height, at }) {
  const first = at(0, 0).join();
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) if (at(x, y).join() !== first) return false;
  return true;
}

/** Why a demo does not pass, or nothing. */
async function problemOf(entry, name) {
  let window, image, problem;
  try {
    window = await openWindow(join(root, entry));
    for (let i = 0; i < 2; i++) {
      if (i) await sleep(2000);
      const { isError, body, image: next } = await window.call("capture_frame");
      if (isError) throw new Error(body.error);
      image = next;
    }
    if (isFlat(decodePng(image))) problem = "blank frame";
  } catch (error) {
    problem = error.message.split("\n").slice(0, 5).join("\n");
  }
  const log = window?.log ?? problem;
  window?.close();
  writeFileSync(join(out, `${name}.log`), log);
  if (image) writeFileSync(join(out, `${name}.png`), Buffer.from(image, "base64"));
  return [problem, ERRORS.exec(log) && log.split("\n").find((line) => ERRORS.test(line))].filter(Boolean).join("; ");
}

// Entry files are the ones that start a frame loop
const entries = process.argv.length > 2 ? process.argv.slice(2) : globSync("demos/**/*.ts", { cwd: root }).map((path) => path.replaceAll("\\", "/"))
  .filter((path) => !path.endsWith(".test.ts") && /^\s*(\w+\.)?(onFrame|startSceneManager)\(/m.test(readFileSync(join(root, path), "utf8"))).sort();
console.log(`Logs and frames: ${out}`);
let failed = 0;
for (const entry of entries) {
  const problem = await problemOf(entry, entry.replace(/\.ts$/, "").replaceAll(/[\\/]/g, "-"));
  console.log(problem ? `FAIL  ${entry}: ${problem}` : `ok    ${entry}`);
  if (problem) failed++;
}
console.log(`${entries.length} demos, ${failed} failed`);
process.exitCode = entries.length === 0 || failed ? 1 : 0;
