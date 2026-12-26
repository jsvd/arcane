// Node 24. Build a game as a program with `arcane build`, and play it on its own.
// ARCANE_BIN=target/debug/arcane node scripts/check-desktop.mjs
//
// The project is a copy that is gone before the program starts, so a program that still needed it would fail. Needs a
// GPU or a software driver, and xvfb-run on Linux, like smoke-demos.mjs.
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { cpSync, existsSync, globSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { pinball } from "../demos/pinball/pinball.ts";
import { _hashWorld } from "../runtime/sim/compare.ts";
import { createWorld, step } from "../runtime/sim/index.ts";
import { binary, openWindow, root, SCREEN, sleep } from "./agent/window.mjs";
import { LAST, play } from "./desktop/play.ts";

const WINDOWS = process.platform === "win32";
const NAME = "Table: 50% Maré";
const FILE = "Table 50% Maré";
const folder = mkdtempSync(join(tmpdir(), "arcane-desktop-"));
const [project, home] = [join(folder, "project"), join(folder, "home")];
mkdirSync(home);
for (const path of ["runtime", "scripts/desktop", "scripts/browser/scenes", "demos/pinball"]) cpSync(join(root, path), join(project, path), { recursive: true });
const entry = join(project, "scripts/desktop/scene.ts");
const env = { ...process.env, ARCANE_SKIP_TYPE_CHECK: "1", HOME: home, APPDATA: home, XDG_DATA_HOME: home };
const saves = join(home, process.platform === "darwin" ? "Library/Application Support" : "", FILE, "saves");
const LATE = ["--include", "../browser/scenes/soft.png"];
const build = (out, ...more) => spawnSync(binary, ["build", entry, "--out", out, "--name", NAME, ...more], { encoding: "utf8", env });

/** Play until the game has saved. Returns what it saved and printed. */
async function run(out) {
  rmSync(join(saves, "played.json"), { force: true });
  // These would open a port, if they meant anything to a game
  const [command, ...args] = [...SCREEN, join(out, FILE + (WINDOWS ? ".exe" : "")), "dev", entry, "--inspector", "0", "--mcp-port", "0"];
  const game = spawn(command, args, { cwd: home, env, detached: !WINDOWS, stdio: ["ignore", "pipe", "pipe"] });
  let log = "";
  for (const stream of [game.stdout, game.stderr]) stream.on("data", (text) => { log += text; });
  try {
    for (let i = 0; i < 1200 && game.exitCode === null; i++) {
      if (existsSync(join(saves, "played.json"))) return { ...JSON.parse(readFileSync(join(saves, "played.json"), "utf8")), log };
      await sleep(100);
    }
    throw new Error(`The game did not save:\n${log}`);
  } finally {
    if (game.exitCode === null) WINDOWS ? game.kill() : process.kill(-game.pid);
    await sleep(500);
  }
}

try {
  let world = createWorld(pinball, { seed: 1 });
  while (world.tick < LAST) world = step(pinball, world, play(world)).world;
  const wanted = _hashWorld(world);
  assert.ok(world.state.score > 0, "the scene plays");

  // The same scene in `arcane dev`, which keeps its saves beside the entry
  const window = await openWindow(entry);
  const played = join(project, "scripts/desktop/.arcane/saves/played.json");
  for (let i = 0; i < 1200 && !existsSync(played); i++) await sleep(100);
  window.close();
  assert.equal(JSON.parse(readFileSync(played, "utf8")).hash, wanted);
  console.log(`ok: arcane dev plays ${LAST} ticks as Node does, to ${wanted}`);

  const out = join(folder, "out", "game");
  const built = build(out, ...LATE);
  assert.equal(built.status, 0, built.stdout + built.stderr);
  const inside = globSync("**/*", { cwd: out }).map((path) => path.replaceAll("\\", "/"));
  assert.ok(inside.includes("game/scripts/desktop/scene.js") && inside.includes("game/scripts/browser/scenes/soft.png"));
  assert.deepEqual(inside.filter((path) => /\.ts$|\.test\.|\.arcane\//.test(path)), [], "no sources, tests or saves");
  console.log(`ok: a build of ${inside.length} files and folders, without sources`);

  // A mistake leaves the build that is there
  rmSync(join(project, "scripts/browser/scenes/disk.png"));
  const failed = build(out, ...LATE);
  assert.notEqual(failed.status, 0);
  assert.match(failed.stderr, /disk\.png/);
  assert.ok(existsSync(join(out, "game/scripts/browser/scenes/disk.png")));
  console.log("ok: a picture that is missing is an error of the build, and the old build stays");

  rmSync(project, { recursive: true });
  const first = await run(out);
  assert.equal(first.hash, wanted);
  assert.equal(first.starts, 1);
  assert.doesNotMatch(first.log, /localhost|Failed to read|\[frame\]/);
  console.log("ok: the program plays the same ticks without the project, and opens no port for what it is told");

  const moved = join(folder, "a #new & 20% place");
  mkdirSync(dirname(moved), { recursive: true });
  renameSync(out, moved);
  assert.deepEqual([(await run(moved)).starts, existsSync(join(moved, "game/scripts/desktop/.arcane"))], [2, false]);
  console.log("ok: saves are outside of the program, and stay when it is moved");
} finally {
  rmSync(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 500 });
}
