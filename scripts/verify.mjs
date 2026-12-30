// Node 24. Run the checks of CI on this computer and say which passed, failed, were skipped or did not run.
//
//   node scripts/verify.mjs                 everything that needs no GPU
//   node scripts/verify.mjs --gpu           also the checks that need a GPU or software Vulkan
//   node scripts/verify.mjs types node      only these
//   node scripts/verify.mjs --list          names and commands
//   ARCANE_BIN=<binary>                     use this binary. Default: build one
//
// Exits 1 if a check failed or none could run. It prints little already, so do not pipe it: the exit code would be lost.
// A check is a bash command. Exit code 77 means that it could not run, and its last line says why.
import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const givenBinary = process.env.ARCANE_BIN;
const binary = resolve(givenBinary ?? join(process.env.CARGO_TARGET_DIR ?? join(root, "target"), "debug/arcane"));
const build = givenBinary ? "" : "cargo build --quiet && ";
const TSC = "npx -y -p typescript@5.9.3 tsc";
const TYPES = "templates/default/types/*.d.ts";

const sum = (log, pattern) => [...log.matchAll(pattern)].reduce((total, [, count]) => total + Number(count), 0);
const passed = (pattern) => (log) => `${sum(log, pattern)} tests passed`;

/**
 * Run commands one after the other, also after a failure, and name at the end those that failed or could not run. One
 * fault must not hide the next, and a check of windows takes minutes.
 */
export const each = (commands) => `failed=; skipped=
  run() { echo "== $1"; bash -o pipefail -c "$1"; case $? in 0) ;; 77) skipped="$skipped\n  $1";; *) failed="$failed\n  $1";; esac; }
  ${commands.map((command) => `run '${command}'`).join("\n  ")}
  [ -z "$skipped" ] || echo -e "Could not run:$skipped"
  [ -z "$failed" ] || { echo -e "Failed:$failed"; exit 1; }
  [ -z "$skipped" ] || { echo "a part could not run, see the log"; exit 77; }`;
/** Pictures and input on a screen with two pixels for each unit, as a Retina screen has. Only Linux can pretend to have one. */
const RETINA = ["agent-window", "camera-window", "stacked-floors", "character", "colors", "branches"].map((name) => `WINIT_X11_SCALE_FACTOR=2 node scripts/check-${name}.mjs`);

export const checks = [
  {
    name: "types", what: "Strict types of the runtime, demos and structured template",
    // Node and embedded V8 remove types without looking at them
    run: `if [ -n "\${ARCANE_SKIP_TYPE_CHECK+set}" ]; then echo "ARCANE_SKIP_TYPE_CHECK is set"; exit 77; fi
      ${TSC} --version > /dev/null || { echo "tsc is not installed and could not be downloaded"; exit 77; }
      ${TSC} -p tsconfig.json && ${TSC} -p demos/museum-cat/tools`,
  },
  { name: "versions", what: "The version is the same in crates, lock file, runtime and declarations", run: "node scripts/check-version.mjs" },
  { name: "guides", what: "Links, modules, commands and examples in the guides, and the code map", run: "node scripts/check-guides.mjs" },
  { name: "node", what: "TypeScript tests in Node", run: "./scripts/run-tests.sh", detail: passed(/^ℹ pass (\d+)$/gm) },
  {
    name: "declarations", what: "types/*.d.ts of the game template are up to date and valid",
    run: `before=$(cat ${TYPES}) && ./scripts/generate-declarations.sh && ${TSC} --noEmit --skipLibCheck ${TYPES} || exit 1
      [ "$before" = "$(cat ${TYPES})" ] || { echo "They were out of date. They are written again now: read the diff and commit it"; exit 1; }`,
  },
  { name: "promises", what: "Invariants, bounded searches and their reviewed copy", run: "node scripts/check-promises.mjs" },
  { name: "faults", what: "Tests notice faults that are put into a copy of the engine", run: "node scripts/check-faults.mjs" },
  { name: "policies", what: "Scripted players give the same results on one worker and on two", run: "node scripts/compare-policies.mjs --seeds 12 --workers 2 --check" },
  {
    name: "headless", what: "arcane-core builds without the renderer",
    // Without -p, the CLI turns the renderer back on
    run: `cargo check -p arcane-core --no-default-features &&
      tree=$(cargo tree -p arcane-core --no-default-features -e normal --prefix none) || exit 1
      if grep -E '^(wgpu|winit|rodio) ' <<< "$tree"; then echo "The build without the renderer still has these"; exit 1; fi`,
  },
  { name: "build", what: "The whole workspace builds, renderer and audio included", run: "cargo check --workspace" },
  { name: "rust", what: "Rust tests, without those that need a GPU, and the licenses of a built game", run: "node scripts/licenses.mjs --check && cargo test --workspace", detail: passed(/^test result: .*? (\d+) passed/gm) },
  {
    name: "v8", what: "TypeScript tests in embedded V8",
    // `types` checks them once. This would start tsc for every file, or skip it without a tsc
    run: `${build}ARCANE_SKIP_TYPE_CHECK=1 "$ARCANE_BIN" test`, detail: passed(/^\d+ tests, (\d+) passed/gm),
  },
  { name: "parity", what: "Whole games are the same in Node and embedded V8, tick by tick", run: `${build}node scripts/check-parity.mjs` },
  {
    name: "browser", what: "Browser builds play in Chromium: controls, saves, sound, and whole games as in Node",
    run: "node scripts/check-browser.mjs && node scripts/check-two-storey.mjs --browser",
  },
  { name: "projects", what: "New projects from both templates pass their types and tests", run: `${build}./scripts/smoke-test.sh` },
  { name: "gpu", what: "Renderer tests that read pixels", gpu: true, run: "./scripts/run-gpu-tests.sh", detail: passed(/^test result: .*? (\d+) passed/gm) },
  {
    name: "windows", what: "Demos, pictures, camera and reloads in real windows", gpu: true,
    run: `[ "$(uname)" != Linux ] || command -v xvfb-run > /dev/null || { echo "xvfb-run is not installed"; exit 77; }
      ${build}true || exit 1
      ${each([
        "node scripts/smoke-demos.mjs", "node scripts/check-agent-window.mjs", "node scripts/check-camera-window.mjs", "node scripts/check-stacked-floors.mjs",
        "node scripts/check-character.mjs", "node scripts/check-colors.mjs", "node scripts/check-reload.mjs", "node scripts/check-branches.mjs",
        "node scripts/check-session.mjs", "node scripts/check-two-storey.mjs --window", "node scripts/check-desktop.mjs",
        "node scripts/check-browser.mjs --native", "node scripts/check-browser.mjs --demos",
        ...(process.platform === "linux" ? RETINA : []),
      ])}`,
  },
];

const lastLine = (log) => log.trimEnd().split("\n").at(-1);

/** Run one check. Everything it prints goes to a file. */
function runCheck({ run, detail }, log) {
  const started = performance.now();
  // Into the file, so that a long log cannot fill a buffer. With pipefail, `false | tail` fails too
  const { status, signal } = spawnSync("bash", ["-o", "pipefail", "-c", `{ ${run}\n} > "$VERIFY_LOG" 2>&1`], {
    cwd: root, stdio: "ignore", env: { ...process.env, ARCANE_BIN: binary, VERIFY_LOG: log },
  });
  const text = readFileSync(log, "utf8");
  const seconds = Math.round((performance.now() - started) / 1000);
  if (status === 77) return { state: "skipped", note: lastLine(text), text };
  if (status !== 0) return { state: "failed", note: `exit code ${status ?? signal} after ${seconds} s`, text };
  return { state: "passed", note: [`${seconds} s`, detail?.(text)].filter(Boolean).join(", "), text };
}

/** Run checks one after the other, also after a failure. Returns the exit code. */
export function verify(all, { names = [], gpu = false, logs = join(root, "target/verify") } = {}) {
  mkdirSync(logs, { recursive: true });
  const states = { passed: [], failed: [], skipped: [], "not run": [] };
  for (const check of all) {
    const { name, what } = check;
    const chosen = names.length === 0 || names.includes(name);
    const hardware = check.gpu && !gpu && names.length === 0;
    const log = join(logs, `${name}.log`);
    const { state, note, text } = !chosen ? { state: "not run" }
      : hardware ? { state: "skipped", note: "needs a GPU or software Vulkan. Run with --gpu" }
      : runCheck(check, log);
    states[state].push(name);
    if (!chosen) continue;
    console.log(`${state.padEnd(8)} ${name.padEnd(13)} ${what}: ${note}`);
    if (state === "failed") console.log(`${text.trimEnd().split("\n").slice(-30).map((line) => `    ${line}`).join("\n")}\n    All of it: ${log}`);
  }
  console.log(`\n${Object.entries(states).filter(([, list]) => list.length).map(([state, list]) => `${list.length} ${state}: ${list.join(", ")}`).join("\n")}`);
  const complete = states.skipped.length + states["not run"].length === 0;
  if (states.failed.length) console.log("\nFAILED");
  else if (states.passed.length === 0) console.log("\nNOTHING RAN, so nothing is verified");
  else console.log(complete ? "\nPASSED" : "\nPASSED what ran. The rest is not verified");
  return states.failed.length || states.passed.length === 0 ? 1 : 0;
}

if (import.meta.main) {
  const names = process.argv.slice(2).filter((arg) => !arg.startsWith("--"));
  const unknown = names.filter((name) => !checks.some((check) => check.name === name));
  if (unknown.length) {
    console.error(`Unknown check: ${unknown.join(", ")}. Known: ${checks.map(({ name }) => name).join(", ")}`);
    process.exit(2);
  }
  if (process.argv.includes("--list")) {
    for (const { name, what, run } of checks) console.log(`${name}: ${what}\n    ${run.trim()}`);
    process.exit();
  }
  const git = (...args) => spawnSync("git", args, { cwd: root, encoding: "utf8" }).stdout.trim();
  console.log(`Revision ${git("rev-parse", "HEAD")}${git("status", "--porcelain") ? " with uncommitted changes" : ""}, Node ${process.version}, ${process.platform} ${process.arch}`);
  if (givenBinary) console.log(`ARCANE_BIN is ${binary}. Nobody checks that it was built from this revision`);
  process.exitCode = verify(checks, { names, gpu: process.argv.includes("--gpu") });
}
