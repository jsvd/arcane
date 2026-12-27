// Node 24. Build a game as a program with `arcane build`, and play it on its own.
// ARCANE_BIN=target/debug/arcane node scripts/check-desktop.mjs
//
// The project is a copy that is gone before the program starts, so a program that still needed it would fail. Needs a
// GPU or a software driver, and xvfb-run on Linux, like smoke-demos.mjs.
import assert from "node:assert/strict";
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { cpSync, existsSync, globSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, dirname, join } from "node:path";
import { pinball } from "../demos/pinball/pinball.ts";
import { _hashWorld } from "../runtime/sim/compare.ts";
import { createWorld, step } from "../runtime/sim/index.ts";
import { binary, openWindow, root, SCREEN, sleep } from "./agent/window.mjs";
import { LAST, play } from "./desktop/play.ts";

const WINDOWS = process.platform === "win32";
const MAC = process.platform === "darwin";
const NAME = "Table: 50% Maré";
const FILE = "Table 50% Maré";
const folder = mkdtempSync(join(tmpdir(), "arcane-desktop-"));
const [project, home] = [join(folder, "project"), join(folder, "home")];
mkdirSync(home);
for (const path of ["runtime", "scripts/desktop", "scripts/browser/scenes", "demos/pinball"]) cpSync(join(root, path), join(project, path), { recursive: true });
const entry = join(project, "scripts/desktop/scene.ts");
// Messages for players would wait for somebody to close them. These programs take their place, except on Windows
const [bin, shown] = [join(folder, "bin"), join(folder, "shown.txt")];
mkdirSync(bin);
for (const name of ["zenity", "osascript"]) writeFileSync(join(bin, name), `#!/bin/sh\nprintf '%s\\n' "$@" > '${shown}'\n`, { mode: 0o755 });
const env = { ...process.env, ARCANE_SKIP_TYPE_CHECK: "1", HOME: home, APPDATA: home, XDG_DATA_HOME: home, PATH: bin + delimiter + process.env.PATH };
const data = join(home, MAC ? "Library/Application Support" : "", FILE);
const saves = join(data, "saves");
/** Where the program is, and what comes with it, as seen from the folder of a build. */
const PROGRAM = MAC ? `${FILE}.app/Contents/MacOS/table` : FILE + (WINDOWS ? ".exe" : "");
const WITH_IT = MAC ? `${FILE}.app/Contents/Resources/` : "";
const log = () => existsSync(join(data, "log.txt")) ? readFileSync(join(data, "log.txt"), "utf8") : "";
const LATE = ["--include", "../browser/scenes/soft.png", "--version", "1.2.3", "--id", "com.example.table", "--icon", join(root, "scripts/browser/scenes/disk.png")];
const build = (out, ...more) => spawnSync(binary, ["build", entry, "--out", out, "--name", NAME, ...more], { encoding: "utf8", env });

/** Start a built game and wait for something. Returns what `ready` gives. */
async function start(out, ready) {
  rmSync(join(data, "log.txt"), { force: true });
  // These would open a port, if they meant anything to a game
  const [command, ...args] = [...SCREEN, join(out, PROGRAM), "dev", entry, "--inspector", "0", "--mcp-port", "0"];
  const game = spawn(command, args, { cwd: home, env, detached: !WINDOWS, stdio: ["ignore", "pipe", "pipe"] });
  let terminal = "";
  for (const stream of [game.stdout, game.stderr]) stream.on("data", (text) => { terminal += text; });
  try {
    for (let i = 0; i < 1200; i++) {
      const found = ready(game);
      if (found) return found;
      if (game.exitCode !== null) break;
      await sleep(100);
    }
    throw new Error(`Nothing came of the game:\n${terminal}\n${log()}`);
  } finally {
    if (game.exitCode === null) WINDOWS ? game.kill() : process.kill(-game.pid);
    await sleep(500);
  }
}

/** Play until the game has saved. */
function run(out) {
  rmSync(join(saves, "played.json"), { force: true });
  return start(out, () => existsSync(join(saves, "played.json")) && JSON.parse(readFileSync(join(saves, "played.json"), "utf8")));
}

/** Start a game that cannot go on, and wait until it has ended by itself. Returns its message for the player. On Windows nobody closes the message, so there it is what the log has of it. */
async function complaint(out) {
  rmSync(shown, { force: true });
  return start(out, (game) => /\[stopped\]/.test(log()) && (WINDOWS ? log() : game.exitCode === 1 && readFileSync(shown, "utf8")));
}

/** What only one system asks of a program. */
function checkPackage(out) {
  if (MAC) {
    const app = join(out, `${FILE}.app`);
    execFileSync("codesign", ["--verify", "--deep", "--strict", "-vvv", app], { stdio: "inherit" });
    const info = JSON.parse(execFileSync("plutil", ["-convert", "json", "-o", "-", join(app, "Contents/Info.plist")], { encoding: "utf8" }));
    assert.deepEqual([info.CFBundleName, info.CFBundleExecutable, info.CFBundleIdentifier, info.CFBundleVersion, info.CFBundleIconFile], [NAME, "table", "com.example.table", "1.2.3", "icon"]);
    // Apple's own tool can read the icon
    execFileSync("iconutil", ["-c", "iconset", "-o", join(folder, "icon.iconset"), join(app, "Contents/Resources/icon.icns")], { stdio: "inherit" });
    console.log("ok: macOS takes the app, its signature and its icon");
  }
  if (WINDOWS) {
    const [game, arcane] = [readFileSync(join(out, PROGRAM)), readFileSync(binary)];
    // 3 is a program with a console, and 2 one with windows
    const kind = (program) => program.readUInt16LE(program.readUInt32LE(0x3c) + 92);
    assert.deepEqual([kind(arcane), kind(game)], [3, 2]);
    // The start of a PNG of 48 by 48 pixels
    const picture = Buffer.from("89504e470d0a1a0a0000000d494844520000003000000030", "hex");
    assert.deepEqual([arcane.includes(picture), game.includes(picture)], [false, true]);
    console.log("ok: Windows opens no console for the program, and finds an icon in it");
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
  for (const file of ["game/scripts/desktop/scene.js", "game/scripts/browser/scenes/soft.png", "game/icon.png", "licenses.txt"]) {
    assert.ok(inside.includes(WITH_IT + file), file);
  }
  assert.match(readFileSync(join(out, WITH_IT, "licenses.txt"), "utf8"), /^=== V8 /m);
  checkPackage(out);
  assert.deepEqual(inside.filter((path) => /\.ts$|\.test\.|\.arcane\//.test(path)), [], "no sources, tests or saves");
  console.log(`ok: a build of ${inside.length} files and folders, without sources`);

  // A mistake leaves the build that is there
  rmSync(join(project, "scripts/browser/scenes/disk.png"));
  const failed = build(out, ...LATE);
  assert.notEqual(failed.status, 0);
  assert.match(failed.stderr, /disk\.png/);
  assert.ok(existsSync(join(out, WITH_IT, "game/scripts/browser/scenes/disk.png")));
  console.log("ok: a picture that is missing is an error of the build, and the old build stays");

  rmSync(project, { recursive: true });
  const first = await run(out);
  assert.equal(first.hash, wanted);
  assert.equal(first.starts, 1);
  assert.doesNotMatch(log(), /localhost|Failed to read|\[frame\]/);
  assert.match(log(), /^Table: 50% Maré 1\.2\.3, made with Arcane /);
  assert.match(log(), /^Graphics: .+ \(\w+\)$/m);
  console.log("ok: the program plays the same ticks without the project, and opens no port for what it is told");

  const moved = join(folder, "a #new & 20% place");
  mkdirSync(dirname(moved), { recursive: true });
  renameSync(out, moved);
  assert.deepEqual([(await run(moved)).starts, existsSync(join(moved, WITH_IT, "game/scripts/desktop/.arcane"))], [2, false]);
  console.log("ok: saves are outside of the program, and stay when it is moved");

  // What a player sees when a game is broken
  const scene = join(moved, WITH_IT, "game/scripts/desktop/scene.js");
  const code = readFileSync(scene, "utf8");
  writeFileSync(scene, code.replace("const files =", "nobodyKnowsThis(); const files ="));
  const early = await complaint(moved);
  assert.match(early, /The game has a mistake, or a file of it is missing[^]*log\.txt|\[stopped\]/);
  assert.match(log(), /nobodyKnowsThis is not defined/);
  writeFileSync(scene, code.replace("ticker.advance(", "if (world.tick > 60) nobodyKnowsThis(); ticker.advance("));
  const later = await complaint(moved);
  assert.match(later, /cannot go on. What you saved is still there/);
  assert.equal(log().match(/nobodyKnowsThis is not defined/g).length, 1);
  console.log("ok: a broken game says so in a message, and its log says why");
} finally {
  rmSync(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 500 });
}
