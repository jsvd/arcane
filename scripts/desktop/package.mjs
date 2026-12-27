// Node 24. Make The Museum Cat for the system that this runs on, as people get it, and start it as they do:
// ARCANE_BIN=target/release/arcane node scripts/desktop/package.mjs dist/games
//
// It packs the build, unpacks it somewhere else, and starts that with the means of the system: `open` on macOS and `start`
// on Windows. The game must then run for ten seconds. It uses the real folder for saves, so it writes a new log there.
// In dist/games are the archive, the log, and a picture of the screen if the system allows one.
import assert from "node:assert/strict";
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { binary, root, sleep } from "../agent/window.mjs";

const NAME = "The Museum Cat";
const [WINDOWS, MAC] = [process.platform === "win32", process.platform === "darwin"];
const system = { win32: "Windows", darwin: "macOS", linux: "Linux" }[process.platform];
const out = resolve(process.argv[2] ?? "dist/games");
const game = join(root, "demos/museum-cat");
const place = mkdtempSync(join(tmpdir(), "arcane-package-"));
const [build, elsewhere] = [join(place, NAME), join(place, "elsewhere")];
for (const folder of [out, elsewhere]) mkdirSync(folder, { recursive: true });
const run = (command, args, options) => execFileSync(command, args, { stdio: "inherit", ...options });
// Git brings another tar along, which knows no zip and takes C: for the name of a computer
const tar = WINDOWS ? join(process.env.SystemRoot, "System32/tar.exe") : "tar";
const powershell = (script) => spawnSync("powershell", ["-NoProfile", "-Command", script], { stdio: "inherit" });

run(binary, ["build", join(game, "src/visual.ts"), "--out", build, "--name", NAME, "--version", "1.0.0", "--id", "game.arcane.museum-cat", "--icon", join(game, "assets/icon.png")]);

const archive = join(out, `The-Museum-Cat-${system}-${process.arch}.${WINDOWS || MAC ? "zip" : "tar.gz"}`);
rmSync(archive, { force: true });
if (MAC) {
  // Only this keeps all that an app has on macOS
  run("ditto", ["-c", "-k", "--keepParent", join(build, `${NAME}.app`), archive]);
  run("ditto", ["-x", "-k", archive, elsewhere]);
  run("codesign", ["--verify", "--deep", "--strict", join(elsewhere, `${NAME}.app`)]);
} else {
  run(tar, [WINDOWS ? "-acf" : "-czf", archive, NAME], { cwd: place });
  run(tar, ["-xf", archive], { cwd: elsewhere });
}
rmSync(build, { recursive: true });

const data = MAC ? join(homedir(), "Library/Application Support") : WINDOWS ? process.env.APPDATA : process.env.XDG_DATA_HOME ?? join(homedir(), ".local/share");
const log = join(data, NAME, "log.txt");
const said = () => existsSync(log) ? readFileSync(log, "utf8") : "";
rmSync(log, { force: true });
if (MAC) run("open", [join(elsewhere, `${NAME}.app`)]);
else if (WINDOWS) run("cmd", ["/c", "start", "", join(elsewhere, NAME, `${NAME}.exe`)]);
else spawn("xvfb-run", ["-a", "-s", "-screen 0 1280x800x24", join(elsewhere, NAME, NAME)], { stdio: "ignore", detached: true }).unref();

const stop = () => WINDOWS ? spawnSync("taskkill", ["/f", "/im", `${NAME}.exe`]) : spawnSync("pkill", ["-f", join(elsewhere, NAME)]);
const isRunning = () => WINDOWS
  ? spawnSync("tasklist", ["/fi", `imagename eq ${NAME}.exe`], { encoding: "utf8" }).stdout.includes(".exe")
  : spawnSync("pgrep", ["-f", join(elsewhere, NAME)]).status === 0;
try {
  for (let i = 0; i < 600 && !/^Graphics: /m.test(said()); i++) await sleep(100);
  await sleep(10_000);
  console.log(said());
  // Not every computer lets a program take a picture of its screen
  if (MAC) spawnSync("screencapture", ["-x", join(out, "screen-macOS.png")]);
  if (WINDOWS) {
    powershell(`Add-Type -AssemblyName System.Windows.Forms, System.Drawing
      $size = [System.Windows.Forms.SystemInformation]::VirtualScreen
      $picture = New-Object System.Drawing.Bitmap $size.Width, $size.Height
      [System.Drawing.Graphics]::FromImage($picture).CopyFromScreen($size.Location, [System.Drawing.Point]::Empty, $size.Size)
      $picture.Save('${join(out, "screen-Windows.png")}')
      [System.Drawing.Icon]::ExtractAssociatedIcon('${join(elsewhere, NAME, `${NAME}.exe`)}').ToBitmap().Save('${join(out, "icon-Windows.png")}')`);
  }
  writeFileSync(join(out, `log-${system}.txt`), said());
  assert.match(said(), /^The Museum Cat 1\.0\.0, made with Arcane /);
  assert.match(said(), /^Graphics: /m);
  assert.doesNotMatch(said(), /\[stopped\]|\[frame\]|Failed to read|panicked/);
  assert.ok(isRunning(), "the game still runs");
  console.log(`ok: ${archive} plays`);
} finally {
  stop();
  await sleep(1000);
  rmSync(place, { recursive: true, force: true, maxRetries: 10, retryDelay: 500 });
}
