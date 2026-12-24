// What an artist needs from the prototype of #106: edit a key, make the frames next to it again, keep everything else.
// The interpolator runs only through --generate. Every build here is the plain command of the engine.
import { spawnSync } from "node:child_process";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, describe, it } from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath, pathToFileURL } from "node:url";
import { cellRect } from "../../runtime/assets/sheet.ts";
import { crop } from "../../runtime/assets/image.ts";
import { decodePng } from "../../runtime/assets/png.mjs";
import { createRecorder, replay, step } from "../../runtime/sim/index.ts";
import { evaluate, manifest, smithFolder, verdicts } from "./evaluate.mjs";
import { smithGame } from "./smith.ts";

const here = dirname(fileURLToPath(import.meta.url));
const temporary = mkdtempSync(join(tmpdir(), "arcane-inbetween-"));
after(() => rmSync(temporary, { recursive: true, force: true }));

const evaluated = evaluate();

/** Makes a build fail if it so much as loads the interpolator. */
const DISABLED = `data:text/javascript,${encodeURIComponent(`import { registerHooks } from "node:module";
registerHooks({ load: (url, context, next) => { if (/gated-flow|adapter/.test(url)) throw new Error("a build ran the interpolator"); return next(url, context); } });`)}`;

/** A copy of the smith and the command on it. */
function copySmith(name) {
  const folder = join(temporary, name);
  cpSync(smithFolder, folder, { recursive: true });
  const run = (options, ...args) => {
    const { status, stdout, stderr } = spawnSync(process.execPath, ["--no-warnings", ...options, join(here, "../../runtime/assets/build.mjs"), ...args, "smith.assets.json"], { cwd: folder, encoding: "utf8" });
    return { status, output: stdout + stderr };
  };
  const file = (path) => readFileSync(join(folder, path));
  const edit = (path, change) => writeFileSync(join(folder, path), change(file(path).toString()));
  const cells = () => {
    const { sheets } = JSON.parse(file("built/smith.build.json"));
    return { sheet: decodePng(file(`built/${sheets.color.file}`)), text: file("built/smith.ts").toString() };
  };
  return {
    folder, file, edit, cells,
    build: (...args) => run(["--import", DISABLED], ...args),
    generate: (source, options = []) => run(options, "--generate", source, "--adapter", join(here, "adapter.mjs")),
    definition: async () => (await import(`${pathToFileURL(join(folder, "built/smith.ts"))}?${Math.random()}`)).smith,
  };
}

/** The head of the hammer one pixel further to the right in the key of the impact. */
const moveHammer = (text) => {
  const lines = text.split("\n");
  for (let row = 1 + 33; row < 1 + 43; row++) lines[row] = `${lines[row].slice(0, 46)}.${lines[row].slice(46, 55)}`;
  return lines.join("\n");
};

/** Pixels of every frame of every sprite in a built sheet. */
function frames({ sheet }, { sprites }) {
  return Object.fromEntries(Object.entries(sprites).flatMap(([name, sprite]) => sprite.frames.map((frame, i) => [`${name} ${i}`, Buffer.from(crop(sheet, frame).data).toString("base64")])));
}

describe("the committed smith", () => {
  it("is up to date, builds from the cached frames alone, and never makes a missing one", () => {
    const { build, generate, folder } = copySmith("cached");
    assert.match(generate("swing", ["--import", DISABLED]).output, /a build ran the interpolator/, "the lock works");
    assert.deepEqual(build("--check"), { status: 0, output: "smith.assets.json: up to date\n" });
    rmSync(join(folder, "built"), { recursive: true });
    assert.equal(build().status, 0);
    rmSync(join(folder, "generated/smith.swing.png"));
    const { status, output } = build();
    assert.equal(status, 1);
    assert.match(output, /sources\.swing: a build never runs gated-flow/);
  });

  it("holds cached frames that the prototype still makes", () => {
    for (const { name, motion, cell, results } of evaluated) {
      const cached = decodePng(readFileSync(join(smithFolder, `generated/smith.${motion}.png`)));
      assert.deepEqual(crop(cached, cellRect(cached, manifest.frame, cell)).data, results["gated, hard"].image.data, name);
    }
  });

  it("names no hidden frame, so the prototype cannot read one", () => {
    assert.doesNotMatch(readFileSync(join(smithFolder, "smith.assets.json"), "utf8"), /hand\//);
  });
});

describe("editing the key of the impact", () => {
  it("makes only the frames next to it again and keeps the others and the reviewed cells", async () => {
    const { build, generate, edit, file, cells, definition } = copySmith("edit");
    const before = { cells: cells(), definition: await definition() };
    const others = ["generated/smith.raise.png", "generated/smith.breath.png", "generated/smith.step.png", "fixes/breath-0.png", "fixes/step-0.png"];
    const kept = others.map(file);
    edit("keys/impact.txt", moveHammer);

    const stale = build();
    assert.equal(stale.status, 1);
    assert.deepEqual(stale.output.match(/sources\.\w+(?=: generated)/g), ["sources.swing", "sources.recover"]);
    assert.deepEqual(cells(), before.cells, "the last build stays");

    for (const source of ["swing", "recover"]) assert.equal(generate(source).status, 0);
    assert.deepEqual(build(), {
      status: 0, output: "smith.assets.json: made sheet color. Kept source rest, source high, source impact, source low, source lunge, " +
        "source raise, source swing, source recover, source breath, source step\n",
    });
    assert.deepEqual(others.map(file), kept);

    const after = { cells: cells(), definition: await definition() };
    const [old, now] = [before, after].map((build) => frames(build.cells, build.definition));
    // Frames 8 to 10 of the strike show the edited key itself.
    assert.deepEqual(Object.keys(old).filter((name) => old[name] !== now[name]), ["strike 7", "strike 8", "strike 9", "strike 10", "strike 11"]);
    assert.deepEqual({ ...after.definition, primarySheet: "" }, { ...before.definition, primarySheet: "" }, "pivots, points, shapes and timing");
  });

  it("asks before a reviewed cell covers a frame that was made again", () => {
    const { build, generate, edit, file, cells } = copySmith("review");
    const before = { cells: cells(), fix: file("fixes/step-0.png") };
    // One pixel of the forward boot in the key of the step.
    edit("keys/lunge.txt", (text) => text.replace("kmmmk", "kmkmk"));
    assert.equal(generate("step").status, 0);
    const { status, output } = build();
    assert.equal(status, 1);
    assert.match(output, /sources\.step\.fixes\[0\]: fixes\/step-0\.png was made for another version of cell 0/);
    assert.doesNotMatch(output, /breath/);
    assert.deepEqual({ cells: cells(), fix: file("fixes/step-0.png") }, before);
  });
});

/** The same sheet with the hidden drawings instead of the frames of the prototype. This is also how an artist goes back. */
function restoreDrawings({ edit }) {
  edit("smith.assets.json", (text) => {
    const json = JSON.parse(text);
    for (const [name, source] of Object.entries(json.sources)) {
      if (source.generator !== "gated-flow") continue;
      json.sources[name] = { ...json.sources.rest, inputs: [`hand/${name}.txt`] };
    }
    return JSON.stringify(json);
  });
}

describe("a game on the smith", () => {
  // Frame 8 of the strike is the impact. It begins after 8 frames of 1/12 s, which are 40 ticks of 1/60 s.
  // The tick that has the action is the first of them.
  const inputs = { 30: "strike", 200: "step", 260: "strike" };
  const hits = [30 + 39, 260 + 39];
  function play(sheet) {
    const game = smithGame(sheet);
    const recorder = createRecorder(game, { seed: 1 }, { checkpointEvery: 1 });
    const struck = [];
    for (let tick = 1; tick <= 400; tick++) {
      const result = step(game, recorder.world, inputs[tick] ? [{ type: inputs[tick] }] : []);
      recorder.record(result);
      if (result.events.some((event) => event.type === "struck")) struck.push(result.world.tick);
    }
    return { game, recording: recorder.recording(), struck };
  }

  it("has the same pivots, shapes, event ticks and replay with drawn, made and edited frames", async () => {
    const drawn = copySmith("drawn");
    restoreDrawings(drawn);
    assert.equal(drawn.build().status, 0);
    const edited = copySmith("edited");
    edited.edit("keys/impact.txt", moveHammer);
    for (const source of ["swing", "recover"]) edited.generate(source);
    assert.equal(edited.build().status, 0);

    const original = await drawn.definition();
    const run = play(original);
    assert.deepEqual(run.struck, hits);
    for (const other of [copySmith("made"), edited]) {
      const definition = await other.definition();
      assert.notEqual(definition.primarySheet, original.primarySheet, "other pixels");
      assert.deepEqual({ ...definition, primarySheet: "" }, { ...original, primarySheet: "" });
      assert.deepEqual(play(definition).struck, run.struck);
      assert.equal(replay(smithGame(definition), run.recording).divergence, null);
    }
  });

  it("notices a hammer box that touches the anvil a frame early", async () => {
    const sheet = structuredClone(await copySmith("control").definition());
    const run = play(sheet);
    sheet.sprites.strike.frames[7].shapes.hammer = sheet.sprites.strike.frames[8].shapes.hammer;
    const { divergence } = replay(smithGame(sheet), run.recording);
    assert.equal(divergence.tick, hits[0] - 5);
  });
});

describe("the measured frames", () => {
  const byName = Object.fromEntries(evaluated.map((one) => [one.name, one.results]));

  it("pass the rule for adoption in no motion", () => {
    assert.deepEqual(verdicts(evaluated).filter(({ passes }) => passes), []);
  });

  it("are torn wherever the hammer turns, and there a person keeps drawing", () => {
    for (const name of ["raise 1", "raise 2", "swing", "recover"]) assert.ok(byName[name]["gated, hard"].pieces >= 4, name);
  });

  it("come nearest to the drawing in the step, with the planted foot in place", () => {
    const made = byName.step["gated, hard"];
    assert.ok(made.wrong * 4 < byName.step["nearest key"].wrong);
    assert.deepEqual(made.foot, { drift: 0, wrong: 0 });
  });
});
