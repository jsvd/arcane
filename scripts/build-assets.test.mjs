// The parts of the asset pipeline that need Node: PNG files, the command and the committed files of the knight.
// The build itself is tested in runtime/assets/build.test.ts, in Node and in embedded V8.
import { createHash } from "node:crypto";
import { cpSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { dirname, join, sep } from "node:path";
import { after, describe, it } from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { decodePng, encodePng } from "../runtime/assets/png.mjs";
import { evaluate } from "./evaluate-interpolation.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const command = join(root, "runtime/assets/build.mjs");
const temporary = mkdtempSync(join(tmpdir(), "arcane-assets-"));
after(() => rmSync(temporary, { recursive: true, force: true }));

describe("PNG files", () => {
  // Written by Pillow 13: 3 x 2 pixels each.
  const colors = [[255, 0, 0], [0, 255, 0], [0, 0, 255], [10, 20, 30], [40, 50, 60], [70, 80, 90]];
  const grays = [0, 51, 102, 153, 204, 255];
  const files = {
    RGB: ["iVBORw0KGgoAAAANSUhEUgAAAAMAAAACCAIAAAASFvFNAAAAFElEQVR4XmP4z8DAAMaMXCJyEAAAMTMD74VpRakAAAAASUVORK5CYII=",
      colors.map((color) => [...color, 255])],
    RGBA: ["iVBORw0KGgoAAAANSUhEUgAAAAMAAAACCAYAAACddGYaAAAAIElEQVR4XmP8z8DAwPifwZiB8b8xI5eI3Ew5OTljEAYATyEFV9j3HGwAAAAASUVORK5CYII=",
      colors.map((color, i) => [...color, i * 51])],
    "4-bit palette with color 1 transparent": ["iVBORw0KGgoAAAANSUhEUgAAAAMAAAACBAMAAABvWnspAAAAElBMVEX/AAAA/wAAAP8KFB4oMjxGUFo6V53yAAAAAnRSTlP/AOW3MEoAAAAOSURBVHheY2SUZzGWAQABGwB1bHJnyAAAAABJRU5ErkJggg==",
      colors.map((color, i) => [...color, i === 1 ? 0 : 255])],
    gray: ["iVBORw0KGgoAAAANSUhEUgAAAAMAAAACCAAAAAC4HznGAAAAEElEQVR4XmNkMDZmmHnmPwAGowLM+ug/EQAAAABJRU5ErkJggg==",
      grays.map((gray) => [gray, gray, gray, 255])],
    "gray with alpha": ["iVBORw0KGgoAAAANSUhEUgAAAAMAAAACCAQAAAA3fa6RAAAAFklEQVR4XmNk+G981vgsw8y0M8b/GQAp0QX+SnCOsgAAAABJRU5ErkJggg==",
      grays.map((gray) => [gray, gray, gray, 255 - gray])],
  };
  for (const [name, [base64, pixels]] of Object.entries(files)) {
    it(`reads ${name}`, () => {
      const { width, height, data } = decodePng(Buffer.from(base64, "base64"));
      assert.deepEqual([width, height, [...data]], [3, 2, pixels.flat()]);
    });
  }

  it("reads a drawn sheet with four kinds of filter as Pillow does", () => {
    const { data } = decodePng(readFileSync(join(root, "demos/sprite-demo/assets/character.png")));
    assert.equal(createHash("sha256").update(data).digest("hex"), "831a457fdd5782560982f4bf45e03208296741cdaa46f00f128c3daa3c8c87ac");
  });

  it("reads what it wrote, and refuses a file that is cut off or damaged", () => {
    const image = { width: 2, height: 1, data: Uint8Array.of(1, 2, 3, 4, 250, 0, 7, 255) };
    const file = encodePng(image);
    assert.deepEqual(decodePng(file), image);
    for (let length = 0; length < file.length; length++) assert.throws(() => decodePng(file.subarray(0, length)), Error);
    for (let at = 0; at < file.length; at++) {
      const damaged = Buffer.from(file);
      damaged[at] ^= 0x10;
      assert.throws(() => decodePng(damaged), Error, `byte ${at}`);
    }
  });
});

/** A copy of the knight's files, and a way to run the command on it with every connection refused. */
function copyKnight(name) {
  const folder = join(temporary, name);
  cpSync(join(root, "demos/knight/assets"), folder, { recursive: true });
  const refuse = 'data:text/javascript,import net from "node:net";net.Socket.prototype.connect=()=>{throw new Error("a build used the network")}';
  const run = (...args) => {
    const { status, stdout, stderr } = spawnSync(process.execPath, ["--no-warnings", "--import", refuse, command, ...args], { cwd: folder, encoding: "utf8" });
    return { status, output: stdout + stderr };
  };
  const built = () => Object.fromEntries(readdirSync(join(folder, "built")).sort().map((file) => [file, readFileSync(join(folder, "built", file), "base64")]));
  const edit = (file, change) => writeFileSync(join(folder, file), change(readFileSync(join(folder, file), "utf8")));
  return { folder, run, built, edit };
}

describe("the command", () => {
  it("finds the committed files of the knight up to date", () => {
    const { status, output } = copyKnight("committed").run("--check");
    assert.equal(output, "knight.assets.json: up to date\n");
    assert.equal(status, 0);
  });

  it("rebuilds only the sheet that changed, without a network", () => {
    const { run, built, edit } = copyKnight("changed");
    const before = built();
    edit("knight.assets.json", (text) => text.replace('"e": "#58e0ff" }, "others"', '"e": "#ff5050" }, "others"'));
    const check = run("--check");
    assert.equal(check.status, 1);
    assert.match(check.output, /out of date/);
    assert.deepEqual(built(), before, "--check must not write");
    assert.deepEqual(run(), {
      status: 0, output: "knight.assets.json: made source glow, sheet emissive. Kept source drawn, source swing, sheet color\n",
    });
    const [color] = Object.keys(before).filter((file) => /^knight\.[0-9a-f]{12}\.png$/.test(file));
    assert.equal(built()[color], before[color]);
    assert.equal(Object.keys(built()).length, Object.keys(before).length, "the old emissive sheet is gone");
    assert.equal(run("--check").status, 0);
  });

  it("builds the same files from nothing", () => {
    const { folder, run, built } = copyKnight("clean");
    const before = built();
    for (const made of ["built", "generated"]) rmSync(join(folder, made), { recursive: true });
    assert.equal(run().status, 0);
    assert.deepEqual(Object.keys(built()), Object.keys(before));
    assert.equal(built()["knight.ts"], before["knight.ts"]);
  });

  it("names the problem, fails and leaves every built file alone", () => {
    const { run, built, edit } = copyKnight("broken");
    const before = built();
    edit("knight.assets.json", (text) => text.replace('"pivot": { "x": 9, "y": 30 }', '"pivot": { "x": 9, "y": 29 }'));
    const { status, output } = run();
    assert.equal(status, 1);
    assert.match(output, /not built, and the last build was kept/);
    assert.match(output, /sprites\.idle, frame 0 \(drawn cell 4\): the feet end at y 30 and the pivot is at y 29/);
    assert.deepEqual(built(), before);
  });

  it("runs an adapter only when asked, and keeps its result", () => {
    const { folder, run, edit } = copyKnight("adapter");
    edit("knight.assets.json", (text) => {
      const manifest = JSON.parse(text);
      manifest.sources.painted = { license: "Apache-2.0", origin: "Test", generator: "painter", version: "3", params: { prompt: "a square" } };
      manifest.sprites.square = { ...manifest.sprites.idle, source: "painted", cells: [0], points: { hand: { x: 1, y: 1 } } };
      return JSON.stringify(manifest);
    });
    writeFileSync(join(folder, "painter.mjs"), `export default { name: "painter", version: "3", generate: (inputs, params, { w, h }) => {
      const data = new Uint8Array(w * h * 4).fill(255);
      data[0] = Math.random() * 255;
      return { width: w, height: h, data };
    } };`);
    assert.match(run().output, /a build never runs painter\. Run it once with --generate painted/);
    assert.equal(run("--generate", "painted", "--adapter", "painter.mjs", "knight.assets.json").status, 0);
    const result = readFileSync(join(folder, "generated/knight.painted.png"));
    rmSync(join(folder, "painter.mjs"));
    assert.equal(run().status, 0);
    assert.deepEqual(readFileSync(join(folder, "generated/knight.painted.png")), result);
  });
});

describe("the game", () => {
  it("never loads the asset build", () => {
    const files = readdirSync(root, { recursive: true, withFileTypes: true })
      .filter((entry) => entry.name.endsWith(".ts") && /^(runtime|demos|templates)$/.test(entry.parentPath.slice(root.length + 1).split(sep)[0]))
      .map((entry) => join(entry.parentPath, entry.name))
      .filter((path) => !path.startsWith(join(root, "runtime/assets/")))
      // Scripts of a demo that make its pictures. The game may not load them either
      .filter((path) => !/^demos\/[^/]+\/tools\//.test(path.slice(root.length + 1).split(sep).join("/")));
    assert.ok(files.length > 200);
    for (const path of files) assert.doesNotMatch(readFileSync(path, "utf8"), /from "[^"]*((runtime|\.\.)\/assets\/(?!(built|sounds)\/)|\.\.\/tools\/)/, path);
  });
});

describe("interpolation of the knight", () => {
  const results = Object.fromEntries(evaluate().map((result) => [`${result.name}, ${result.method}`, result]));

  it("by mixing leaves ghosts and loses the eyes in the attack", () => {
    const { soft, newColors, features } = results["attack 6 to 7, blend"];
    assert.ok(soft > 100 && newColors > 100);
    assert.deepEqual(features.eyes, [0, 2]);
  });

  it("by following movement keeps the colors and lifts the feet off the ground", () => {
    for (const name of ["walk 0 to 2", "walk 2 to 0"]) {
      const { soft, newColors, footY } = results[`${name}, follow`];
      assert.deepEqual({ soft, newColors, footY }, { soft: 0, newColors: 0, footY: -1 });
    }
  });

  it("is refused by the checks in two of four cases. The others need a person to look", () => {
    const check = (method, sprite, pair) => {
      const { run, edit } = copyKnight(`${method}-${sprite}`);
      edit("knight.assets.json", (text) => {
        const manifest = JSON.parse(text);
        const { fixes, channels, ...source } = manifest.sources.swing;
        manifest.sources.swing = { ...source, params: { method, pairs: [pair] } };
        manifest.sprites = { [sprite]: manifest.sprites[sprite] };
        manifest.sprites[sprite].cells[1] = ["swing", 0];
        return JSON.stringify(manifest);
      });
      return run().output;
    };
    assert.match(check("blend", "attack", [6, 7]), /pixel \(15, 1\) has alpha 128, and alpha is "hard"/);
    assert.match(check("follow", "walk", [0, 2]), /frame 1 \(swing cell 0\): the feet end at y 29 and the pivot is at y 30/);
    assert.match(check("blend", "walk", [0, 2]), /: made /);
    assert.match(check("follow", "attack", [6, 7]), /: made /);
  });
});
