// The static files of a browser build. check-browser.mjs plays them in a real browser.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, posix } from "node:path";
import { after, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { bitmapFont, distanceFont } from "../runtime/browser/font.ts";
import { buildBrowser, builtInGlyphs, writeBuild } from "./build-browser.mjs";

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
    assert.throws(() => buildBrowser({ entry: outside }), /\.\.\/hero\.png is outside the folder of the entry/);
  });

  it("stops at what a browser cannot show, until that is allowed", () => {
    const entry = game(drawing("R.withMask(() => {}, () => R.drawText('x', 0, 0));", "R.enableGlobalIllumination();"));
    assert.throws(() => buildBrowser({ entry }), (error) => {
      assert.match(error.message, /^A browser cannot show everything/);
      assert.match(error.message, /masks: withMask\(\) does not limit anything/);
      assert.match(error.message, /--allow "masks" --allow "gi"/);
      return true;
    });
    assert.throws(() => buildBrowser({ entry, allow: ["masks"] }), /gi: Global illumination/);
    const { unsupported } = buildBrowser({ entry, allow: ["masks", "gi"] });
    assert.deepEqual(unsupported.map(({ feature }) => feature), ["masks", "gi"]);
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

describe("the built-in font", () => {
  /** FNV-1a. The expected values were made by generate_builtin_font() and generate_builtin_msdf_font() in Rust. */
  const hash = (bytes) => bytes.reduce((sum, byte) => Math.imul(sum ^ byte, 0x01000193) >>> 0, 0x811c9dc5).toString(16);
  const glyphs = Uint8Array.from(builtInGlyphs().match(/../g), (byte) => parseInt(byte, 16));

  it("has the same pixels as in the native window", () => {
    const [bitmap, distances] = [bitmapFont(glyphs), distanceFont(glyphs)];
    assert.deepEqual([bitmap.width, bitmap.height, hash(bitmap.rgba)], [128, 48, "20f0db75"]);
    assert.deepEqual([distances.width, distances.height, hash(distances.rgba)], [256, 96, "92ac224c"]);
  });
});
