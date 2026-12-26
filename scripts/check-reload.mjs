// Node 24. Edit a running game in a real window, 100 times and in every bad way, and check that it goes on.
// ARCANE_BIN=target/debug/arcane node scripts/check-reload.mjs [edits]
//
// Needs a GPU or a software driver, and xvfb-run on Linux, like smoke-demos.mjs. The edits are made in a copy of the engine's
// TypeScript, so that no other window reloads and the repository stays as it is.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { binary, openWindow, root, shownTick, sleep } from "./agent/window.mjs";

const edits = Number(process.argv[2] ?? 100);
const copy = mkdtempSync(join(tmpdir(), "arcane-reload-"));
for (const path of ["runtime", "templates", "demos/roguelike", "scripts/agent/reload-game.ts"]) {
  mkdirSync(dirname(join(copy, path)), { recursive: true });
  cpSync(join(root, path), join(copy, path), { recursive: true });
}
const read = (path) => readFileSync(join(copy, path), "utf8");
const write = (path, text) => writeFileSync(join(copy, path), text);
/** Replace one piece of a file. A piece that is not there once would test nothing. */
function edit(path, from, to) {
  const parts = read(path).split(from);
  assert.equal(parts.length, 2, `${path} should have ${JSON.stringify(from)} once`);
  write(path, parts.join(to));
}
const report = (values) => {
  const sorted = [...values].sort((a, b) => a - b);
  const at = (q) => sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))];
  return `median ${at(0.5)}, 95% ${at(0.95)}, longest ${sorted.at(-1)}`;
};
let window;

/** Reload and expect an outcome. Returns the answer. */
async function reload(status, params = {}) {
  const { body } = await window.call("hot_reload", params);
  assert.equal(body.status, status, JSON.stringify(body));
  return body;
}
const stats = async () => (await window.call("get_frame_stats")).body;
const observe = async (...paths) => (await window.call("observe", { paths })).body;
async function until(what, done) {
  for (let i = 0; i < 300; i++) {
    if (await done()) return;
    await sleep(50);
  }
  throw new Error(`Waited too long until ${what}`);
}

// --- A real-time game: many edits, and what they may leave behind ---

const GAME = "scripts/agent/reload-game.ts";
const SETUP = "setup: () => ({ walked: 0, jumps: 0, hang: false }), // SETUP";
const SAVE = "scripts/agent/.arcane/saves/arcane_save_slot1.json";

async function checkManyEdits() {
  const original = read(GAME);
  // A picture of one transparent pixel and a sound of no length
  write("scripts/agent/hero.png", Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64"));
  write("scripts/agent/step.wav", Buffer.from("UklGRiQAAABXQVZFZm10IBAAAAABAAEARKwAAIhYAQACABAAZGF0YQAAAAA=", "base64"));
  mkdirSync(join(copy, dirname(SAVE)), { recursive: true });
  write(SAVE, "a save of the player");

  window = await openWindow(join(copy, GAME));
  await until("the game runs", async () => (await observe()).tick > 10);

  // Paused, so that the world has to be exactly the same
  await window.call("play_frames", { steps: [{ keys: ["d"], frames: 7 }, { keys: ["Space"], frames: 5 }] });
  await window.call("pause");
  const first = await stats();
  const start = await observe("walked", "jumps");
  assert.deepEqual(start.view, { walked: 7, jumps: 1 });
  const times = [], memory = [window.memory()];
  for (let i = 1; i <= edits; i++) {
    // In one step, as many editors save. The watcher can still look because of the edit before. A file that is just being
    // written would be empty then: the engine refuses it and loads it a moment later, and the numbers here would be off by one
    write(`${GAME}.new`, original.replace("const STEP = 1;", `const STEP = ${i + 1};`));
    renameSync(join(copy, `${GAME}.new`), join(copy, GAME));
    if (i % 2) {
      const { revision, tick, state, ms } = await reload("reloaded", { revision: i });
      assert.deepEqual({ revision, tick, state }, { revision: i + 1, tick: start.tick, state: "kept" });
      times.push(ms);
    } else {
      // Nobody asks, so this is up to the file watcher. It may also still have the edit before to look at.
      await until(`the watcher loads edit ${i}`, async () => (await stats()).revision === i + 1);
    }
    memory.push(window.memory());
  }
  await sleep(500);
  const last = await stats();
  assert.deepEqual([last.revision, last.textures, last.paused], [edits + 1, first.textures, true]);
  assert.equal((await observe()).world, start.world, "the world changed");
  const { image, body: { tick } } = await window.call("capture_frame");
  assert.equal(shownTick(image), tick);
  const loads = window.log.split("[hot-reload] Revision").length - 1;
  assert.equal(loads, edits, "an edit was loaded twice");

  const { body: played } = await window.call("play_frames", {
    steps: [{ keys: ["Space"], frames: 1 }, { keys: ["d"], frames: 60 }, { frames: 60 }], paths: ["walked", "jumps"],
  });
  assert.equal(played.tick, start.tick + 121, "a frame did not play one tick");
  assert.equal(played.probes.frames - played.frames[0].probes.frames, 120, "the frame callback runs more than once");
  assert.deepEqual(played.view, { walked: 7 + 60 * (edits + 1), jumps: 2 });
  const settled = memory[Math.floor(edits / 5)];
  const grown = memory.at(-1) - settled;
  console.log(`ok    ${edits} edits keep tick ${tick}, load once each and play with the last rule. ${last.textures} textures before and after`);
  console.log(`      ms per requested reload: ${report(times)}`);
  console.log(`      resident MiB at the start ${memory[0]}, after ${Math.floor(edits / 5)} edits ${settled}, at the end ${memory.at(-1)}, most ${Math.max(...memory)}`);
  assert.ok(grown < 60, `memory grew by ${grown} MiB`);

  await window.call("resume");
  await checkBadEdits(original);
  assert.equal(readFileSync(join(copy, SAVE), "utf8"), "a save of the player");
  console.log("ok    the save file is as it was");
}

async function checkBadEdits(original) {
  write(GAME, original);
  await reload("reloaded");
  const spoil = 'import { createFileStorage as files } from "../../runtime/persistence/index.ts";\nfiles().write("arcane_save_slot1", "spoiled");\n';
  const bad = {
    "a syntax error": [(s) => `${s}\nlet = ;`, /Parse error/],
    "an exception while loading, after a write to a save": [(s) => `${s}\n${spoil}throw new Error("no such boss");`, /no such boss/],
    "an exception in the first frame": [(s) => s.replace("frames++;", 'throw new Error("no such font");'), /no such font/],
    "a loop that never ends while loading": [(s) => `${s}\nfor (;;) {}`, /within 10 s/],
    "a new field without a version": [(s) => s.replace("walked: 0,", "walked: 0, mana: 5,"), /state\.mana is new/],
    "a version without a migration": [(s) => s.replace("world: () => world, commit,", "world: () => world, commit, saves: { version: 2 },"), /No migration from version 1 to 2/],
    "an empty file": [() => "", /never calls onFrame/],
  };
  for (const [name, [change, reason]] of Object.entries(bad)) {
    const { revision } = await stats();
    const before = await observe();
    write(GAME, change(original));
    assert.notEqual(read(GAME), original);
    const answer = await reload("refused");
    assert.match(answer.error, reason, name);
    assert.equal(answer.revision, revision);
    await until(`the game goes on after ${name}`, async () => {
      const after = await observe();
      return after.probes.frames > before.probes.frames && after.tick > before.tick;
    });
    await sleep(400); // The watcher looks at the same edit now
    assert.deepEqual(await reload("refused"), answer, "the same code was tried again");
    const { body, image } = await window.call("capture_frame");
    assert.equal(shownTick(image), body.tick);
    console.log(`ok    ${name}: revision ${revision} plays on. ${answer.error.split("\n")[0].slice(0, 110)}`);
  }

  const migrated = original.replace(SETUP, SETUP.replace("walked: 0,", "walked: 0, mana: 5,")).replace("world: () => world, commit,",
    'world: () => world, commit, saves: { version: 2, migrations: [{ version: 2, description: "add mana", up: (s: any) => ({ ...s, mana: 3 }) }] },');
  const old = await observe("walked");
  write(GAME, migrated);
  const done = await reload("reloaded");
  assert.equal(done.state, "kept");
  assert.ok(done.tick >= old.tick);
  assert.deepEqual((await observe("walked", "mana")).view, { walked: old.view.walked, mana: 3 });
  console.log("ok    a new version with a migration goes on, with the new field");

  write(GAME, original);
  assert.match((await reload("refused")).error, /future-version/);
  const stale = await window.call("hot_reload", { revision: done.revision - 1, state: "reset" });
  assert.deepEqual([stale.isError, stale.body.code, stale.body.revision], [true, "stale", done.revision]);
  const reset = await reload("reloaded", { state: "reset", revision: done.revision });
  assert.equal(reset.state, "reset");
  assert.deepEqual((await observe("walked")).view, { walked: 0 });
  console.log("ok    older code refuses the newer state, a stale request does nothing, and a reset starts over");

  await window.call("execute_action", { name: "hang" });
  await until("the watchdog stops the frame", async () => (await stats()).paused);
  const hung = await observe();
  await sleep(300);
  assert.equal((await observe()).tick, hung.tick);
  write(GAME, original.replace("while (world.state.hang) { /* An endless loop */ }", ""));
  const fixed = await reload("reloaded");
  assert.deepEqual([fixed.state, fixed.tick], ["kept", hung.tick]);
  await until("the repaired game runs", async () => (await observe()).tick > hung.tick);
  console.log(`ok    a frame that never ends is stopped, and repaired code goes on from tick ${hung.tick}`);
  assert.doesNotMatch(window.log, /panicked|Render error|Validation Error/);
}

// --- The roguelike encounter, at the turn before the hit ---

async function checkEncounter() {
  window = await openWindow(join(copy, "demos/roguelike/encounter-visual.ts"));
  await until("the game runs", async () => (await observe()).frame > 5);
  const act = async (name, args) => {
    const { body } = await window.call("execute_action", { name, args });
    assert.equal(body.status, "committed", JSON.stringify(body));
  };
  const units = ["game.player.hp", "game.entities.enemy_0.hp"];
  await act("equip");
  await act("focus");
  for (let i = 0; i < 3; i++) await act("move", { direction: "right" });
  const before = await observe();
  assert.equal(before.tick, 5);

  // The sword gets 3 attack instead of 1, so the hit takes 10 of 10 HP instead of 8, and nobody hits back
  edit("demos/roguelike/encounter.ts", '(state.equipment === "Sword" ? 1 : 0)', '(state.equipment === "Sword" ? 3 : 0)');
  assert.deepEqual([(await reload("reloaded")).tick, (await observe()).world], [5, before.world]);
  edit("demos/roguelike/encounter.ts", "Skeleton moves.", 'Skeleton moves."');
  await reload("refused");
  await act("move", { direction: "right" });
  const { tick, view } = await observe(...units);
  assert.deepEqual([tick, view], [6, { [units[0]]: 20, [units[1]]: 0 }]);
  console.log("ok    the encounter goes on at turn 5 with a stronger sword, also after a failed edit");
}

// --- What `arcane new --structured` makes ---

async function checkTemplate() {
  // In the copy, so that the templates of this repository are used and not those inside the binary
  execFileSync(binary, ["new", "cellar", "--structured"], { cwd: copy });
  window = await openWindow(join(copy, "cellar/src/visual.ts"));
  // Two turns: a recorder that was not replaced would take the world after one turn for its next step
  for (let i = 0; i < 2; i++) assert.equal((await window.call("execute_action", { name: "attack" })).body.status, "committed");
  const before = await observe();
  edit("cellar/src/content.ts", "hp: 15", "hp: 12");
  const { state, tick } = await reload("reloaded");
  assert.deepEqual([state, tick, (await observe()).world], ["kept", 2, before.world]);
  console.log("ok    a new structured project goes on at turn 2 after an edit");
}

try {
  await checkManyEdits();
  window.close();
  await checkEncounter();
  window.close();
  await checkTemplate();
} catch (error) {
  console.error(window?.log.slice(-6000));
  throw error;
} finally {
  window?.close();
  rmSync(copy, { recursive: true, force: true });
}
