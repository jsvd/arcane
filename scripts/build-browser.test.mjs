// The static files of a browser build. check-browser.mjs plays them in a real browser.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, posix } from "node:path";
import { after, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { decodePng, encodePng } from "../runtime/assets/png.mjs";
import { bitmapFont, distanceFont } from "../runtime/browser/font.ts";
import { glyphs as builtInGlyphs } from "../runtime/browser/native.ts";
import { buildBrowser, writeBuild } from "../runtime/browser/build.mjs";
import { makeIcons } from "../runtime/browser/icon.mjs";
import { ENGLISH } from "../runtime/browser/words.ts";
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

  it("can go on a home screen, with a name and icons of the sizes that phones want", () => {
    // Red, green, blue and nothing, 2 × 2
    const data = Uint8Array.from([255, 0, 0, 255, 0, 255, 0, 255, 0, 0, 255, 255, 9, 9, 9, 0]);
    const source = drawing("", "R.setBackgroundColor({ r: 1, g: 1, b: 0 });");
    const entry = game(source, { "icon.png": encodePng({ width: 2, height: 2, data }), "wide.png": encodePng({ width: 2, height: 1, data: data.slice(8) }) });
    const build = (icon) => buildBrowser({ entry, title: 'The "Cat"', icon: icon && join(dirname(entry), icon) }).files;
    const page = (files) => files.get("index.html").toString();
    const files = build("icon.png");
    const [, place] = /<link rel="manifest" href="([^"]+)">/.exec(page(files));
    const manifest = JSON.parse(files.get(place).toString());
    assert.deepEqual([manifest.name, manifest.display, manifest.background_color], ['The "Cat"', "fullscreen", "rgb(255, 255, 0)"]);
    // Everything in the manifest is relative to it
    assert.equal(posix.join(posix.dirname(place), manifest.start_url), "./");
    assert.match(page(files), /<meta name="apple-mobile-web-app-title" content="The &#34;Cat&#34;">/);
    assert.match(page(files), /<link rel="apple-touch-icon" href="build-[0-9a-f]{12}\/icon-180\.png">/);
    assert.deepEqual(manifest.icons.map(({ sizes }) => sizes), ["180x180", "192x192", "512x512"]);
    for (const { src, sizes } of manifest.icons) {
      const { width, height, data } = decodePng(files.get(posix.join(posix.dirname(place), src)));
      assert.equal(`${width}x${height}`, sizes);
      const at = (x, y) => [...data.subarray((Math.floor(y * width) * width + Math.floor(x * width)) * 4).subarray(0, 4)];
      // Sharp, and the hole has the color behind the game
      assert.deepEqual([at(0.1, 0.1), at(0.51, 0.49), at(0.49, 0.51), at(0.9, 0.9)], [[255, 0, 0, 255], [0, 255, 0, 255], [0, 0, 255, 255], [255, 255, 0, 255]]);
    }
    // Without an icon it still has a name, and the phone makes a picture of the page
    assert.doesNotMatch(page(build()), /apple-touch-icon/);
    assert.throws(() => build("wide.png"), /--icon .*wide\.png: An icon has to be square, and this one is 2 × 1/);
    assert.throws(() => build("main.ts"), /--icon .*main\.ts: /);
    assert.throws(() => build("none.png"), /--icon: .*none\.png does not exist/);
  });

  it("says what the page itself has to say in the languages of a file", () => {
    const pt = Object.fromEntries(Object.keys(ENGLISH).map((key) => [key, `${key} <em> português`]));
    const texts = { "words.json": JSON.stringify({ pt }), "short.json": JSON.stringify({ pt: { ...pt, stopped: "" } }), "broken.json": "{" };
    const entry = game(drawing(""), texts);
    const build = (words) => buildBrowser({ entry, words: words && join(dirname(entry), words) }).files;
    const read = (files, name) => [...files].find(([path]) => path.replace(/^build-[0-9a-f]{12}\//, "") === name)[1].toString();
    assert.match(read(build("words.json"), "main.js"), /words: \{"en":\{"noScript":.*"pt":\{"noScript":"noScript <em> português"/);
    // Without a script nobody can choose, so all of them are there
    assert.match(read(build("words.json"), "index.html"), /<span lang="en">This game needs JavaScript\.<\/span><br><span lang="pt">noScript &#60;em&#62; português<\/span>/);
    assert.doesNotMatch(read(build(), "main.js"), /words:/);
    assert.match(read(build(), "index.html"), /<noscript><p class="message"><span lang="en">This game needs JavaScript\.<\/span><\/p>/);
    assert.throws(() => build("short.json"), /--words .*short\.json: "pt" has no text for stopped\. In English: The game stopped\./);
    assert.throws(() => build("broken.json"), /--words .*broken\.json: /);
    assert.throws(() => build("none.json"), /--words: .*none\.json does not exist/);
  });

  it("makes a large icon smaller without losing thin lines", () => {
    // Every second column is white: the average is grey, and not only one of the two
    const size = 1024;
    const data = new Uint8Array(size * size * 4).map((_, i) => i % 4 === 3 || Math.floor(i / 4) % 2 ? 255 : 0);
    const icons = makeIcons(encodePng({ width: size, height: size, data }), { r: 0, g: 0, b: 0 });
    const middle = decodePng(icons.get(512)).data.subarray((256 * 512 + 256) * 4).subarray(0, 4);
    assert.deepEqual([...middle], [128, 128, 128, 255]);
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

  it("refuses an entry that shows nothing", () => {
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
      const run = spawnSync(process.execPath, [join(root, "runtime/browser/build.mjs"), "src/visual.ts", "--out", "dist"], { cwd: project, encoding: "utf8" });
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
