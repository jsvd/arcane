// The static files of a browser build. check-browser.mjs plays them in a real browser.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, posix } from "node:path";
import { after, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { bitmapFont, distanceFont } from "../runtime/browser/font.ts";
import { glyphs as builtInGlyphs } from "../runtime/browser/native.ts";
import { buildBrowser, writeBuild } from "../runtime/browser/build.mjs";
import { newProject } from "./browser/project.mjs";
import { generate } from "./generate-native.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const temporary = mkdtempSync(join(tmpdir(), "arcane-build-"));
after(() => rmSync(temporary, { recursive: true }));

const hunt = join(root, "demos/two-storey-ruin/hunt-visual.ts");
const names = (files) => [...files.keys()].map((path) => path.replace(/^build-[0-9a-f]{12}\//, ""));

let games = 0;
/** A small game outside of the repository, as its package name sees the engine. */
function game(source, others = {}) {
  const folder = join(temporary, `game${games++}`);
  for (const [path, content] of Object.entries({ "main.ts": source, ...others })) {
    mkdirSync(dirname(join(folder, path)), { recursive: true });
    writeFileSync(join(folder, path), content);
  }
  return join(folder, "main.ts");
}
const drawing = (code, before = "") => `import * as R from "@arcane/runtime/rendering";\n${before}\nR.onFrame(() => { ${code} });\n`;

describe("a browser build", () => {
  const { files } = buildBrowser({ entry: hunt, title: "Hunt & <relic>" });

  it("has every module that it imports, by addresses that work under any path", () => {
    let imports = 0;
    for (const [path, content] of files) {
      if (!path.endsWith(".js")) continue;
      for (const [, name] of content.toString().matchAll(/(?:^(?:import|export|\}) .*?from |^import |\bimport\()["']([^"']+)["']/gm)) {
        assert.match(name, /^\.\.?\//, `${path} imports ${name}`);
        assert.ok(files.has(posix.join(posix.dirname(path), name)), `${path} imports ${name}, which is not there`);
        imports++;
      }
    }
    assert.ok(imports > 200);
    const page = files.get("index.html").toString();
    assert.match(page, /<title>Hunt &#38; &#60;relic&#62;<\/title>/);
    for (const [, address] of page.matchAll(/(?:src|href)="([^"]+)"/g)) {
      if (!address.startsWith("data:")) assert.ok(files.has(address), address);
    }
  });

  it("leaves out the agent and the test tools, unless it is for debugging", () => {
    const debug = names(buildBrowser({ entry: hunt, debug: true }).files);
    const tools = (paths) => paths.filter((path) => /^engine\/(agent|testing)\//.test(path));
    assert.deepEqual(tools(names(files)), []);
    assert.ok(tools(debug).includes("engine/agent/protocol.js"));
    assert.doesNotMatch([...files.values()].join(""), /__arcanePage/);
  });

  it("has the color of the game around the picture before anything is drawn", () => {
    const entry = game(drawing("R.setBackgroundColor({ r: 1, g: 0.5, b: 0 });"));
    assert.match(buildBrowser({ entry }).files.get("index.html").toString(), /^html \{.* background: rgb\(255, 128, 0\); \}$/m);
  });

  it("is the same every time, and has another folder after any change", () => {
    const again = buildBrowser({ entry: hunt, title: "Hunt & <relic>" }).files;
    assert.deepEqual([...again], [...files]);
    const folder = (source) => [...buildBrowser({ entry: game(source) }).files.keys()][0].split("/")[0];
    const drawn = drawing("R.drawText('one', 0, 0);");
    assert.equal(folder(drawn), folder(drawn));
    assert.notEqual(folder(drawn), folder(drawn.replace("one", "two")));
  });

  it("has the files that the game loaded or that were named, and no others", () => {
    const assets = { "art/hero.png": "png", "art/unused.png": "png", "later/one.txt": "1", "later/two/three.wav": "3", "secret.txt": "?" };
    const entry = game(drawing("", 'R.loadTexture("art/hero.png");'), assets);
    const included = (options) => names(buildBrowser({ entry, ...options }).files).filter((path) => path.startsWith("files/"));
    assert.deepEqual(included(), ["files/art/hero.png"]);
    assert.deepEqual(included({ include: ["later"] }), ["files/art/hero.png", "files/later/one.txt", "files/later/two/three.wav"]);
    assert.throws(() => buildBrowser({ entry, include: ["nothing"] }), /--include nothing: .* does not exist/);
  });

  it("refuses a game that loads what is not there, or lies outside", () => {
    assert.throws(() => buildBrowser({ entry: game(drawing("", 'R.loadTexture("hero.png");')) }), /loads hero\.png, and .* does not exist/);
    const outside = game(drawing("", 'R.loadTexture("../hero.png");'), { "../hero.png": "png" });
    assert.throws(() => buildBrowser({ entry: outside }), /\.\.\/hero\.png is outside .*, so it is not published/);
    const absolute = game(drawing("", 'R.loadTexture("/hero.png");'));
    assert.throws(() => buildBrowser({ entry: absolute }), /\/hero\.png is an absolute path/);
  });

  it("finds files of the project beside the folder of the entry", () => {
    const main = game("", {
      "package.json": "{}", "assets/hero.png": "png", "assets/level.txt": "#", "src/visual.ts": drawing("", 'R.loadTexture("../assets/hero.png");'),
    });
    const { files } = buildBrowser({ entry: join(dirname(main), "src/visual.ts"), include: ["../assets/level.txt"] });
    assert.deepEqual(names(files).filter((path) => path.startsWith("files/")), ["files/assets/hero.png", "files/assets/level.txt"]);
    const start = [...files].find(([path]) => path.endsWith("/main.js"));
    const folder = /new URL\("([^"]+)"/.exec(start[1])[1];
    assert.equal(posix.join(folder, "../assets/hero.png"), "files/assets/hero.png");
    assert.match(start[1].toString(), /texts: \["\.\.\/assets\/level\.txt"\]/);
  });

  it("stops at what a browser cannot show, until that is allowed", () => {
    const entry = game(drawing("", "R.addPostProcessEffect('glitter');\nR.addPostProcessEffect('dust');"));
    assert.throws(() => buildBrowser({ entry }), (error) => {
      assert.match(error.message, /^A browser cannot show everything/);
      assert.match(error.message, /the effect "glitter": The browser host does not know it/);
      assert.match(error.message, /--allow "the effect \\"glitter\\"" --allow "the effect \\"dust\\""/);
      return true;
    });
    assert.throws(() => buildBrowser({ entry, allow: ['the effect "glitter"'] }), /the effect "dust"/);
    const { unsupported } = buildBrowser({ entry, allow: ['the effect "glitter"', 'the effect "dust"'] });
    assert.deepEqual(unsupported.map(({ feature }) => feature), ['the effect "glitter"', 'the effect "dust"']);
  });

  it("refuses physics, and an entry that shows nothing", () => {
    const physics = game(drawing("", 'import { createPhysicsWorld } from "@arcane/runtime/physics";\ncreatePhysicsWorld();'));
    assert.throws(() => buildBrowser({ entry: physics }), /There is no physics in Node and in a browser/);
    assert.throws(() => buildBrowser({ entry: game("export {};") }), /does not call onFrame\(\)/);
  });

  it("replaces an old build and nothing else", () => {
    const out = join(temporary, "out");
    writeBuild(files, out);
    const { files: other } = buildBrowser({ entry: game(drawing("")) });
    writeBuild(other, out);
    assert.deepEqual(readdirSync(out).sort(), [[...other.keys()][0].split("/")[0], "index.html"].sort());
    writeFileSync(join(out, "notes.txt"), "mine");
    assert.throws(() => writeBuild(files, out), /has other files, such as notes\.txt/);
  });
});

describe("a project of a user", () => {
  for (const template of ["default", "structured"]) {
    it(`builds from the ${template} template with nothing but its own files`, () => {
      const project = newProject(join(temporary, template), template);
      const run = spawnSync(process.execPath, ["runtime/browser/build.mjs", "src/visual.ts", "--out", "dist"], { cwd: project, encoding: "utf8" });
      assert.equal(run.status, 0, run.stderr);
      const [folder] = readdirSync(join(project, "dist")).filter((name) => name !== "index.html");
      assert.ok(existsSync(join(project, "dist", folder, "game/visual.js")));
      assert.ok(existsSync(join(project, "dist", folder, "engine/browser/native.js")));
      const written = readdirSync(join(project, "dist"), { recursive: true }).filter((name) => name.endsWith(".js"));
      for (const name of written) assert.ok(!readFileSync(join(project, "dist", name), "utf8").includes(root), `${name} knows this checkout`);
    });
  }

  it("can be made of the light benchmark, whose own files send nothing", () => {
    const { files, unsupported } = buildBrowser({ entry: join(root, "scripts/lighting/benchmark/index.ts") });
    assert.deepEqual(unsupported, []);
    const own = [...files].filter(([path]) => /^build-[0-9a-f]{12}\/game\//.test(path));
    assert.deepEqual(own.map(([path]) => posix.basename(path)).sort(),
      ["browser-meter.js", "index.js", "measure.js", "page.js", "report.js", "scene.js", "window-meter.js"]);
    for (const [path, content] of own) assert.doesNotMatch(content.toString(), /fetch|XMLHttpRequest|WebSocket|EventSource|sendBeacon|\.src\b/, path);
  });
});

describe("the copy of the native renderer", () => {
  it("is up to date", () => {
    const path = join(root, "runtime/browser/native.ts");
    assert.ok(readFileSync(path, "utf8") === generate(), "Run node scripts/generate-native.mjs and commit runtime/browser/native.ts");
  });
});

describe("the built-in font", () => {
  /** FNV-1a. The expected values were made by generate_builtin_font() and generate_builtin_msdf_font() in Rust. */
  const hash = (bytes) => bytes.reduce((sum, byte) => Math.imul(sum ^ byte, 0x01000193) >>> 0, 0x811c9dc5).toString(16);
  const glyphs = Uint8Array.from(builtInGlyphs.match(/../g), (byte) => parseInt(byte, 16));

  it("has the same pixels as in the native window", () => {
    const [bitmap, distances] = [bitmapFont(glyphs), distanceFont(glyphs)];
    assert.deepEqual([bitmap.width, bitmap.height, hash(bitmap.rgba)], [128, 48, "20f0db75"]);
    assert.deepEqual([distances.width, distances.height, hash(distances.rgba)], [256, 96, "92ac224c"]);
  });
});
