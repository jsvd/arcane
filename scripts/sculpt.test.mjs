// The part of `sculpt()` that needs Node: the script of the guide, its files, workers, and what is painted again.
// What the pictures show is tested in runtime/assets/sculpture.test.ts, in Node and in embedded V8.
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, describe, it } from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath, pathToFileURL } from "node:url";
import { decodePng } from "../runtime/assets/png.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const temporary = mkdtempSync(join(tmpdir(), "arcane-sculpt-"));
after(() => rmSync(temporary, { recursive: true, force: true }));

// As `arcane run` starts Node
const env = { ...process.env, NODE_OPTIONS: `--import=${pathToFileURL(join(root, "runtime/node.mjs"))}` };
const engine = (script) => join(root, "runtime", script);

/** A project with these scripts in tools/, and not the engine, as `arcane new` makes them. */
function project(name, scripts) {
  const folder = join(temporary, name);
  mkdirSync(join(folder, "tools"), { recursive: true });
  writeFileSync(join(folder, "package.json"), '{ "type": "module" }');
  const write = (file, text) => writeFileSync(join(folder, file), text);
  for (const [file, text] of Object.entries(scripts)) write(`tools/${file}`, text);
  const run = (...args) => {
    const { status, stdout, stderr } = spawnSync(process.execPath, ["--no-warnings", ...args], { cwd: folder, encoding: "utf8", env });
    return { status, output: (stdout + stderr).replaceAll("\\", "/").replace(/in [\d.]+ s/, "in 1 s") };
  };
  const files = (at) => (existsSync(join(folder, at)) ? readdirSync(join(folder, at)).sort() : []);
  return { folder, run, write, files, read: (file) => readFileSync(join(folder, file)) };
}

const CUP = `import { ball, lathe, part, sculpt, without } from "@arcane/runtime/assets/sculpt.ts";
import { RED } from "./colors.ts";
const cup = [part(without(lathe([0, 0, 0], [[0, 8], [16, 9]]), ball([0, 0, 17], 7)), RED)];
await sculpt(import.meta.url, { id: "cup", view: { from: "side", tile: 32 }, sprites: { cup: { make: () => cup } } });
await sculpt(import.meta.url, { id: "cup-above", view: { from: "above", tile: 32 }, folder: "../art", edges: "hard", sprites: { cup: { make: () => cup } } });
`;
const COLORS = "export const RED: readonly [number, number, number] = [210, 60, 50];\n";

describe("a script that sculpts", () => {
  it("of the guide: a walk in eight directions that the build takes, on one page to look at", () => {
    const guide = readFileSync(join(root, "templates/default/docs/sculpting.md"), "utf8").replaceAll("\r\n", "\n");
    const [, script] = /```typescript\n(\/\/ tools\/mole\.ts.*?)```/s.exec(guide);
    const { run, read, files } = project("guide", { "mole.ts": script });
    const { status, output } = run("tools/mole.ts");
    assert.match(output, /^src\/assets\/mole\.assets\.json: painted 73 frames of \d+ x \d+ pixels in 1 s\nsrc\/assets\/mole\.assets\.json: made sheet color\./);
    assert.equal(status, 0);
    const module = read("src/assets/built/mole.ts").toString();
    for (const name of ["stand.0", "stand.7", "walk.0", "walk.7", "pot"]) assert.ok(module.includes(`"${name}": {`), name);
    assert.equal(module.match(/"lantern"/g).length, 64, "a point in each frame of the walk");
    assert.equal(files("src/assets/built").length, 3);
    assert.equal(run(engine("assets/build.mjs"), "--page", ".arcane/look.png", "src").output, "src/assets/mole.assets.json: up to date\n.arcane/look.png: 17 sprites. Look at it\n");
    assert.ok(decodePng(read(".arcane/look.png")).height > 300);
  });

  it("paints again only after a change of its code, or of a file that it imports", () => {
    const { run, write, read } = project("changes", { "cup.ts": CUP, "colors.ts": COLORS });
    assert.equal(run("tools/cup.ts").output.match(/painted 1 frames/g).length, 2, "both sheets");
    const { color: { params } } = JSON.parse(read("src/assets/cup.assets.json")).sources;
    assert.equal(params.script, "../../tools/cup.ts");
    const before = read("src/assets/built/cup.ts");
    const upToDate = "src/assets/cup.assets.json: up to date\nart/cup-above.assets.json: up to date\n";
    assert.deepEqual(run("tools/cup.ts"), { status: 0, output: upToDate });
    assert.equal(run(engine("assets/build.mjs"), "--check", "src").status, 0);

    write("tools/colors.ts", COLORS.replace("210", "40"));
    const check = run(engine("assets/build.mjs"), "--check", "src");
    assert.equal(check.status, 1);
    assert.match(check.output, /src\/assets\/cup\.assets\.json: out of date\. \.\.\/\.\.\/tools\/cup\.ts or style\.json has changed since\. Run arcane run tools\/cup\.ts\n/);
    assert.match(run("tools/cup.ts").output, /painted 1 frames/);
    assert.notDeepEqual(read("src/assets/built/cup.ts"), before);

    // The old color gives the old bytes
    write("tools/colors.ts", COLORS);
    run("tools/cup.ts");
    assert.deepEqual(read("src/assets/built/cup.ts"), before);
  });

  it("takes edges and outline from style.json, unless it says something else, and paints again when that changes", () => {
    const { run, write, read } = project("style", { "cup.ts": CUP, "colors.ts": COLORS });
    const alpha = (file) => { const { data } = decodePng(read(file)); let half = 0; for (let i = 3; i < data.length; i += 4) if (data[i] > 0 && data[i] < 255) half++; return half; };
    const sheet = () => `src/assets/built/${/"(cup\.\w+\.png)"/.exec(read("src/assets/built/cup.ts").toString())[1]}`;
    run("tools/cup.ts");
    assert.ok(alpha(sheet()) > 10);
    write("src/assets/style.json", '{ "edges": "hard", "outline": { "color": "#102030" } }');
    assert.match(run(engine("assets/build.mjs"), "--check", "src").output, /cup\.ts or style\.json has changed since/);
    assert.match(run("tools/cup.ts").output, /painted 1 frames/);
    assert.equal(alpha(sheet()), 0);
    const { data } = decodePng(read(sheet()));
    assert.ok(Array.from({ length: data.length / 4 }, (_, i) => [...data.subarray(i * 4, i * 4 + 3)].join()).includes("16,32,48"));
    assert.equal(run(engine("assets/build.mjs"), "--check", "src").status, 0);
    write("src/assets/style.json", '{ "edges": "soft" }');
    const { status, output } = run("tools/cup.ts");
    assert.equal(status, 1);
    assert.match(output, /cup: not painted\n {2}style\.json: edges must be "hard" or "smooth"/);
  });

  it("says what is wrong and keeps the last sheet", () => {
    const { run, write, read, files } = project("wrong", { "cup.ts": CUP, "colors.ts": COLORS });
    run("tools/cup.ts");
    const before = files("src/assets/built");
    write("tools/cup.ts", CUP.replace("make: () => cup", "make: () => []"));
    const { status, output } = run("tools/cup.ts");
    assert.equal(status, 1);
    assert.match(output, /cup: not painted, and the last sheet was kept\n {2}sprites\.cup, frame 0 has no parts/);
    assert.deepEqual(files("src/assets/built"), before);
    // An error in the script itself comes with its line
    write("tools/cup.ts", CUP.replace("make: () => cup", "make: () => { throw new Error('no clay left'); }"));
    assert.match(run("tools/cup.ts").output, /no clay left[^]*tools\/cup\.ts:4/);
    // Somebody painted over a generated picture
    write("tools/cup.ts", CUP);
    write("src/assets/generated/cup.color.png", read("art/generated/cup-above.color.png"));
    assert.match(run("tools/cup.ts").output, /generated\/cup\.color\.png was edited by hand/);
    write("tools/cup.ts", CUP.replaceAll("cup-above", "cup").replace("../art", "../src/assets"));
    assert.match(run("tools/cup.ts").output, /There are two sculptures with the id "cup"/);
  });

  it("uses no function whose last digit depends on the computer", () => {
    // Exact by the standard of JavaScript, or not used for pixels
    const EXACT = new Set(["abs", "ceil", "floor", "imul", "max", "min", "PI", "round", "sqrt", "SQRT2"]);
    for (const file of ["assets/solids.ts", "assets/painter.ts", "assets/sculpture.ts", "assets/image.ts", "sim/trig.ts"]) {
      const code = readFileSync(join(root, "runtime", file), "utf8").replace(/\/\*[^]*?\*\/|\/\/.*/g, "");
      for (const [, name] of code.matchAll(/\bMath\.(\w+)/g)) assert.ok(EXACT.has(name), `${file} uses Math.${name}`);
      assert.ok(!code.includes("**"), `${file} uses **`);
    }
  });
});
