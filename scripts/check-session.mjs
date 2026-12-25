// Node 24. One session with a running game, from start to end: pause, go back, fork, reload bad and good code, compare
// other rules, play on in one of them, and get the original back.
// ARCANE_BIN=target/debug/arcane node scripts/check-session.mjs
//
// Needs a GPU or a software driver, and xvfb-run on Linux, like smoke-demos.mjs. check-reload.mjs and check-branches.mjs try each part in more
// ways. This one shows that they work after each other. The numbers are those of demos/roguelike/README.md.
import assert from "node:assert/strict";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { openWindow, root, sleep } from "./agent/window.mjs";

// The edits are made in a copy, so that the repository stays as it is
const copy = mkdtempSync(join(tmpdir(), "arcane-session-"));
for (const path of ["runtime", "demos/roguelike"]) cpSync(join(root, path), join(copy, path), { recursive: true });
const RULES = join(copy, "demos/roguelike/encounter.ts");
const SAVE = join(copy, "demos/roguelike/.arcane/saves/arcane_save_run.json");
mkdirSync(dirname(SAVE), { recursive: true });
writeFileSync(SAVE, "a save of the player");
const original = readFileSync(RULES, "utf8");
/** Save the rules with one piece replaced. */
function edit(from, to) {
  const parts = original.split(from);
  assert.equal(parts.length, 2, `encounter.ts should have ${JSON.stringify(from)} once`);
  writeFileSync(RULES, parts.join(to));
}

let window;
async function call(name, args) {
  const { isError, body } = await window.call(name, args);
  assert.equal(isError, false, JSON.stringify(body));
  return body;
}
const press = (...keys) => call("play_frames", { steps: keys.flatMap((key) => [{ keys: [key], frames: 1 }, { frames: 1 }]), probes: [], paths: ["game.turn"] });
const units = ["game.player.hp", "game.player.pos.x", "game.entities.enemy_0.hp", "game.entities.enemy_0.pos.x"];
/** The turn, and HP and x of the hero and the skeleton. */
async function look() {
  const { tick, view } = await call("observe", { paths: units });
  return [tick, ...units.map((path) => view[path])];
}
const say = (text) => console.log(`ok    ${text}`);

try {
  window = await openWindow(join(copy, "demos/roguelike/encounter-visual.ts"));
  for (let i = 0; i < 300 && (await call("observe")).frame < 5; i++) await sleep(50);

  await press("Space", "Space");
  await call("pause");
  const parent = await call("observe");
  await sleep(300);
  assert.equal((await call("observe")).frame, parent.frame);
  assert.deepEqual(await look(), [2, 20, 2, 10, 9]);
  /** Nothing of the session so far may have changed the game that it started from. */
  const isIntact = async () => {
    assert.equal((await call("observe")).world, parent.world);
    assert.equal(readFileSync(SAVE, "utf8"), "a save of the player");
  };
  say("paused at turn 2, before the skeleton sees the hero");

  await call("compare_branches", { branches: ["unchanged", "unchanged"], tick: 1 });
  await call("resume_branch", { branch: "unchanged", tick: 1 });
  assert.deepEqual((await call("observe", { paths: ["equipment", "focusUntil"] })).view, { equipment: "Sword", focusUntil: 0 });
  await call("discard_branches");
  await isIntact();
  say("back to turn 1, after the sword and before Focus, and to turn 2 again");

  await press("f", "Space", "Space", "Space", "Space");
  assert.deepEqual(await look(), [6, 20, 5, 10, 6]);
  assert.equal(await call("get_state", { path: "game.phase" }), "won");
  await press("b");
  await isIntact();
  say("a fork escaped over the stairs, and its parent still waits at turn 2");

  for (const [what, from, to, error] of [
    ["code that cannot be read", "Skeleton moves.", 'Skeleton moves."', /Parse error/],
    ["a state with a new field and no migration", 'equipment: "Dagger", focusUntil: 0,', 'equipment: "Dagger", focusUntil: 0, mana: 3,', /state\.mana is new/],
  ]) {
    edit(from, to);
    const { body } = await window.call("hot_reload");
    assert.equal(body.status, "refused", JSON.stringify(body));
    assert.match(body.error, error);
    await isIntact();
    say(`refused ${what}: ${body.error.split("\n")[0].slice(0, 90)}`);
  }

  edit('(state.equipment === "Sword" ? 1 : 0)', '(state.equipment === "Sword" ? 3 : 0)');
  const { status, state, tick } = await call("hot_reload");
  assert.deepEqual([status, state, tick], ["reloaded", "kept", 2]);
  await isIntact();
  say("a stronger sword is loaded, at the same turn");

  const right = [{ type: "move", direction: "right" }];
  const { first } = await call("compare_branches", { branches: ["unchanged", "short-sight"], inputs: Array(4).fill(right) });
  assert.deepEqual([first.tick, first.fields.find(({ path }) => path.endsWith("pos.x") && path.includes("entities")).values], [3, [8, 9]]);
  await call("resume_branch", { branch: "unchanged", tick: 6 });
  assert.deepEqual(await look(), [6, 20, 5, 0, 6]); // 5 + 3 + 2 takes all 10 HP, so nobody hits back
  await call("resume_branch", { branch: "short-sight" });
  assert.deepEqual(await look(), [3, 20, 3, 10, 9]);
  await press("ArrowUp");
  assert.deepEqual(await look(), [4, 20, 3, 10, 9]);
  await press("x");
  await isIntact();
  say("with short sight the skeleton stays where it is from turn 3 on. Keys took over there, and X went back");

  writeFileSync(RULES, original);
  assert.deepEqual(await call("hot_reload").then(({ status, state }) => [status, state]), ["reloaded", "kept"]);
  await isIntact();
  await call("resume");
  const { frame } = await call("observe");
  await sleep(300);
  assert.ok((await call("observe")).frame > frame, "the game does not go on");
  await press("Space", "Space", "Space", "Space");
  assert.deepEqual(await look(), [6, 16, 5, 2, 6]);
  assert.equal(readFileSync(SAVE, "utf8"), "a save of the player");
  say("with the old rules again, the original run ends as the README says: 16 HP against 2");
  assert.doesNotMatch(window.log, /\[frame\] Error|panicked|\[watchdog\]|Render error/);
} catch (error) {
  console.error(window?.log.slice(-6000));
  throw error;
} finally {
  window?.close();
  rmSync(copy, { recursive: true, force: true });
}
