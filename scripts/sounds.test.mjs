// The part of `sounds()` and `listen()` that needs Node: the scripts of the guide, their files, and what is made again.
// What the blocks sound like is tested in runtime/assets/sound.test.ts, in Node and in embedded V8.
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, describe, it } from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const temporary = mkdtempSync(join(tmpdir(), "arcane-sounds-"));
after(() => rmSync(temporary, { recursive: true, force: true }));

// As `arcane run` starts Node
const env = { ...process.env, NODE_OPTIONS: `--import=${pathToFileURL(join(root, "runtime/node.mjs"))}` };
const engine = (script) => join(root, "runtime", script);

/** A project with these files, and not the engine, as `arcane new` makes them. */
function project(name, sources) {
  const folder = join(temporary, name);
  for (const at of ["tools", "src"]) mkdirSync(join(folder, at), { recursive: true });
  writeFileSync(join(folder, "package.json"), '{ "type": "module" }');
  const write = (file, text) => writeFileSync(join(folder, file), text);
  for (const [file, text] of Object.entries(sources)) write(file, text);
  const run = (...args) => {
    const { status, stdout, stderr } = spawnSync(process.execPath, ["--no-warnings", ...args], { cwd: folder, encoding: "utf8", env });
    return { status, output: (stdout + stderr).replaceAll("\\", "/") };
  };
  const files = () => (existsSync(join(folder, "src/assets/sounds")) ? readdirSync(join(folder, "src/assets/sounds")).sort() : []);
  return { run, write, files, read: (file) => readFileSync(join(folder, file)), remove: (file) => rmSync(join(folder, file)) };
}

const guide = readFileSync(join(root, "templates/default/docs/making-sounds.md"), "utf8").replaceAll("\r\n", "\n");
const ofGuide = (name) => new RegExp(`\`\`\`typescript\\n(// tools/${name}\\.ts.*?)\`\`\``, "s").exec(guide)[1];
const PING = `import { sin, sounds, strike } from "@arcane/runtime/assets/sound.ts";
import { PITCH } from "./pitch.ts";
await sounds(import.meta.url, { id: "ping", sounds: { ping: { seconds: 0.4, versions: 2, make: (version) => (t) => strike(t, 0.05) * sin(PITCH * version, t) } } });
`;
const ping = { "tools/ping.ts": PING, "tools/pitch.ts": "export const PITCH = 700;\n" };
const PINGS = ["ping-1.wav", "ping-2.wav", "ping.sounds.json", "ping.ts"];

describe("a script that makes sounds", () => {
  it("of the guide: files that nothing is wrong with, and a game that is heard in one file", () => {
    const game = `import { loadSounds, onFrame, isKeyDown } from "@arcane/runtime/rendering";
import { forge } from "./assets/sounds/forge.ts";
const sound = loadSounds(forge, { basePath: "assets/sounds/" });
let i = 0;
onFrame(() => { if (isKeyDown("ArrowRight") && i % 20 === 0) sound.play("step"); if (i === 400) sound.play("hammer"); i++; });
`;
    const { run, files, read } = project("guide", { "tools/forge.ts": ofGuide("forge"), "tools/listen.ts": ofGuide("listen"), "src/visual.ts": game });
    const made = run("tools/forge.ts");
    assert.equal(made.status, 0, made.output);
    assert.doesNotMatch(made.output, /Look at:/);
    assert.match(made.output, /src\/assets\/sounds: 9 files, \d+ KB\n$/);
    assert.equal(files().length, 11);
    const heard = run("tools/listen.ts");
    assert.match(heard.output, /^\.arcane\/game\.wav\n16 sounds\. The loudest moment is at 6\.\d s/);
    for (const [file, times] of [["step-1", 4], ["step-4", 3], ["hammer-1", 1]]) assert.match(heard.output, new RegExp(`assets/sounds/${file}\\.wav +${times} `));
    assert.equal(read(".arcane/game.wav").toString("latin1", 0, 4), "RIFF");
  });

  it("makes them again only after a change of its code, of a file that it imports, or of a sound", () => {
    const { run, write, files, read, remove } = project("changes", ping);
    assert.match(run("tools/ping.ts").output, /ping-2\.wav/);
    assert.deepEqual(files(), PINGS);
    const first = read("src/assets/sounds/ping-1.wav"), again = () => run("tools/ping.ts").output, upToDate = "src/assets/sounds/ping.sounds.json: up to date\n";
    assert.equal(again(), upToDate);
    write("tools/pitch.ts", "export const PITCH = 900;\n");
    const check = run(engine("assets/build.mjs"), "--check", "src");
    assert.equal(check.status, 1);
    assert.equal(check.output, "src/assets/sounds/ping.sounds.json: out of date. ../../../tools/ping.ts has changed since. Run arcane run tools/ping.ts\n");
    assert.match(again(), /2 files/);
    assert.notDeepEqual(read("src/assets/sounds/ping-1.wav"), first);
    remove("src/assets/sounds/ping-2.wav");
    assert.match(run(engine("assets/build.mjs"), "--check", "src").output, /ping-2\.wav is missing, or is not what \.\.\/\.\.\/\.\.\/tools\/ping\.ts made/);
    assert.match(again(), /2 files/);
    assert.deepEqual(run(engine("assets/build.mjs"), "--check", "src"), { status: 0, output: upToDate });
  });

  it("takes away its own files when a sound is gone, and never one of somebody else", () => {
    const { run, write, files } = project("others", { ...ping });
    run("tools/ping.ts");
    write("src/assets/sounds/music.ogg", "not ours");
    write("tools/ping.ts", PING.replace("versions: 2, ", ""));
    assert.equal(run("tools/ping.ts").status, 0);
    assert.deepEqual(files(), ["music.ogg", "ping.sounds.json", "ping.ts", "ping.wav"]);
    write("src/assets/sounds/pong.wav", "not ours");
    write("tools/ping.ts", PING.replace("sounds: { ping:", "sounds: { pong: { seconds: 0.1, make: () => (t) => sin(500, t) }, ping:"));
    const { status, output } = run("tools/ping.ts");
    assert.equal(status, 1);
    assert.equal(output, "ping: not made, and the last sounds were kept\n  src/assets/sounds/pong.wav is there already, and this script did not make it. Take another name or folder\n");
    assert.deepEqual(files(), ["music.ogg", "ping.sounds.json", "ping.ts", "ping.wav", "pong.wav"]);
  });

  it("with a mistake keeps the last sounds, and another script cannot take their name", () => {
    const { run, write, read } = project("mistakes", ping);
    run("tools/ping.ts");
    const before = read("src/assets/sounds/ping-1.wav");
    write("tools/ping.ts", PING.replace("PITCH * version", "PITCH / 0 * 0"));
    const { status, output } = run("tools/ping.ts");
    assert.equal(status, 1);
    assert.match(output, /sounds\.ping \(version 1\): make\(\) gave NaN at 0\.000 s/);
    assert.deepEqual(read("src/assets/sounds/ping-1.wav"), before);
    write("tools/other.ts", PING);
    assert.match(run("tools/other.ts").output, /ping\.sounds\.json was made by \.\.\/\.\.\/\.\.\/tools\/ping\.ts\. Give one of the two another id/);
  });
});
