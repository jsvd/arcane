// The page with all assets of a game: what it finds, what it calls wrong, and that names of files cannot become code.
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, describe, it } from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { encodePng } from "../runtime/assets/png.mjs";
import { encodeWav } from "../runtime/assets/wav.ts";

const root = join(dirname(fileURLToPath(import.meta.url)), ".."), tool = join(root, "runtime/assets/gallery.mjs");
const temporary = mkdtempSync(join(tmpdir(), "arcane-gallery-"));
after(() => rmSync(temporary, { recursive: true, force: true }));

const picture = encodePng({ width: 2, height: 2, data: new Uint8ClampedArray(16).fill(200) });
const tone = encodeWav([Float64Array.from({ length: 3200 }, (_, i) => Math.sin(i / 5) / 2)]);
function project(name, files) {
  const folder = join(temporary, name);
  for (const [file, content] of Object.entries(files)) {
    mkdirSync(dirname(join(folder, file)), { recursive: true });
    writeFileSync(join(folder, file), content);
  }
  const run = (...args) => {
    const { status, stdout, stderr } = spawnSync(process.execPath, ["--no-warnings", tool, ...args], { cwd: folder, encoding: "utf8" });
    return { status, output: (stdout + stderr).replaceAll("\\", "/") };
  };
  const data = (file = ".arcane/assets.html") => JSON.parse(/<script type="application\/json" id="data">(.*?)<\/script>/s.exec(readFileSync(join(folder, file), "utf8"))[1]);
  return { folder, run, data };
}
const GAME = `import { loadSound, loadTexture, onFrame } from "@arcane/runtime/rendering";
const hero = loadTexture("assets/pack/hero.png");
loadSound("assets/gone.wav");
let i = 0;
onFrame(() => { if (++i === 100) loadSound("assets/late.wav"); if (i === 100000) loadTexture("assets/end.png"); });
`;

describe("the page with all assets", () => {
  const { folder, run, data } = project("game", {
    "package.json": '{ "type": "module" }', "LICENSE": "MIT, for the code", "src/visual.ts": GAME,
    "src/assets/pack/hero.png": picture, "src/assets/pack/License.txt": "\n# CC0 1.0, by Ana\nmore",
    "src/assets/late.wav": tone, "src/assets/end.png": picture, "src/assets/old.png": picture, "src/assets/song.ogg": "OggS",
    "node_modules/other/logo.png": picture, "dist/web/hero.png": picture,
  });
  const { status, output } = run();
  const of = Object.fromEntries(data().assets.map((asset) => [asset.path, asset]));

  it("names a missing file, one without a license, and one that nobody loads", () => {
    assert.equal(status, 1, "a missing file is an error for a script");
    assert.match(output, /Missing, although the game asked for it:\n {2}src\/assets\/gone\.wav\n/);
    assert.match(output, /Without a license:\n {2}src\/assets\/end\.png\n {2}src\/assets\/late\.wav\n {2}src\/assets\/old\.png\n {2}src\/assets\/song\.ogg\n/);
    assert.match(output, /Named nowhere in the source, and not loaded:\n {2}src\/assets\/old\.png\n {2}src\/assets\/song\.ogg\n/);
    assert.match(output, /Not loaded in what was played, but named in the source:\n {2}src\/assets\/end\.png\n/);
  });

  it("knows size, loudness, license and use of each, and leaves out packages and builds", () => {
    assert.deepEqual(Object.keys(of), ["end.png", "late.wav", "old.png", "pack/hero.png", "song.ogg"].map((name) => `src/assets/${name}`));
    const hero = of["src/assets/pack/hero.png"], late = of["src/assets/late.wav"];
    assert.deepEqual([hero.kind, hero.use, hero.license, hero.origin, hero.bytes], ["picture", "loaded", "CC0 1.0, by Ana", "src/assets/pack/License.txt", picture.length]);
    assert.deepEqual([late.kind, late.use, late.seconds, late.loud], ["sound", "loaded", 0.1, -9]);
    assert.equal(hero.address, "../src/assets/pack/hero.png");
    assert.ok(existsSync(join(folder, ".arcane", hero.address)));
  });

  it("can be one file, with everything in it", () => {
    run("--one-file", "--out", "look.html");
    assert.ok(data("look.html").assets.every(({ address }) => /^data:(image|audio)\/\w+;base64,/.test(address)));
  });

  it("shows the sprites of a built sheet, the script behind a sound, and no sources", () => {
    const knight = join(temporary, "knight.html"), cat = join(temporary, "cat.html"), read = (file) => JSON.parse(/id="data">(.*?)<\/script>/s.exec(readFileSync(file, "utf8"))[1]).assets;
    assert.equal(run(join(root, "demos/knight"), "--play", join(root, "demos/knight/knight-visual.ts"), "--out", knight).status, 0);
    const [sheet, glow] = read(knight);
    assert.deepEqual(sheet.animations.map(({ name, fps, frames }) => [name, fps, frames.length]), [["idle", 2, 2], ["walk", 8, 4], ["attack", 10, 3]]);
    assert.deepEqual([sheet.license, sheet.use, glow.use, read(knight).length], ["Apache-2.0", "loaded", "named", 2], "the demo draws without the glow");
    const museum = run(join(root, "demos/museum-cat"), "--out", cat);
    assert.equal(museum.status, 0);
    assert.match(museum.output, /Loaded in five seconds of src\/visual\.ts, and so downloaded by a browser build: 68 files/);
    assert.doesNotMatch(museum.output, /Missing|Without a license|Named nowhere/);
    assert.equal(read(cat).find(({ path }) => path.endsWith("meow-1.wav")).made, "tools/sounds.ts");
  });

  it("says which pictures do not fit style.json, and a check fails for them", () => {
    const hard = { width: 24, height: 24, data: new Uint8ClampedArray(24 * 24 * 4).map((_, i) => { const x = (i >> 2) % 24, y = Math.floor(i / 96); return x > 3 && x < 20 && y > 3 && y < 20 ? 255 : 0; }) };
    const { run, data } = project("style", { "package.json": "{}", "src/assets/style.json": '{ "edges": "smooth", "exceptions": { "old.png": "From the first version" } }', "src/assets/new.png": encodePng(hard), "src/assets/old.png": encodePng(hard) });
    assert.match(run().output, /Does not fit style\.json:\n {2}src\/assets\/new\.png: its edges are hard, like those of pixel art\n/);
    assert.deepEqual(data().assets.map(({ strange }) => strange.length), [1, 0]);
    assert.equal(run().status, 0);
    assert.equal(run("--check").status, 1);
  });

  it("says when the game stops, and still shows the files", () => {
    const { run, data } = project("broken", { "package.json": '{ "type": "module" }', "src/visual.ts": 'throw new Error("no level");', "src/assets/a.png": picture });
    assert.match(run().output, /src\/visual\.ts stopped while it was played: no level/);
    assert.equal(data().assets.length, 1);
  });

  it("keeps a strange name as text", { skip: process.platform === "win32" && "Windows has no such names" }, () => {
    const { run, data, folder } = project("strange", { "src/assets/<b>#1?.png": picture, "package.json": "{}" });
    assert.match(run().output, /No game was played/);
    const page = readFileSync(join(folder, ".arcane/assets.html"), "utf8");
    assert.ok(!page.includes("<b>#1"));
    assert.deepEqual(data().assets.map(({ path, address }) => [path, address]), [["src/assets/<b>#1?.png", "../src/assets/%3Cb%3E%231%3F.png"]]);
  });
});
