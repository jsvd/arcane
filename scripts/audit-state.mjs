// Node 24. Backs the numbered claims in docs/audits/state-ownership.md.
// node scripts/audit-state.mjs
// Each probe records what the code does today, including behavior the audit argues against.
// A claim that starts with "fixed" checks the behavior that replaced a finding.
// A failure means the audit is out of date.
import assert from "node:assert/strict";
import { globSync, readFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { registerAgent } from "../runtime/agent/index.ts";
import { createSaveStore } from "../runtime/persistence/save.ts";
import { clearInputOverride, setInputOverride } from "../runtime/rendering/input.ts";
import { createRng, createStore, push, removeWhere, set, transaction, update } from "../runtime/state/index.ts";
import { createRecorder, defineGame, replay, step } from "../runtime/sim/index.ts";
import { clearDrawCalls, disableDrawCallCapture, enableDrawCallCapture, getDrawCalls } from "../runtime/testing/visual.ts";
import { createRoguelikeGame, movePlayer } from "../demos/roguelike/roguelike.ts";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (path) => readFileSync(join(root, path), "utf8");
const sources = (pattern) => globSync(pattern, { cwd: root })
  .filter((path) => !path.endsWith(".test.ts")).sort();
const matching = (files, regex) => files.filter((path) => regex.test(read(path)));

let failures = 0;
function claim(id, text, probe, expected) {
  let actual;
  try {
    actual = probe();
    assert.deepEqual(actual, expected);
    console.log(`ok    ${id}  ${text}`);
  } catch (error) {
    failures++;
    console.log(`STALE ${id}  ${text}\n      expected ${JSON.stringify(expected)}\n      actual   ${JSON.stringify(actual) ?? error}`);
  }
}

// --- Adoption (A) ---

const demoFiles = sources("demos/**/*.ts");
const demoNames = (files) => [...new Set(files.map((path) => path.split("/")[1]))];
const gameCode = [...demoFiles, ...sources("templates/default/src/*.ts")];

claim("A1", "fixed: no demo or template creates a store or gives an agent one", () => ({
  demos: demoNames(globSync("demos/**/*.ts", { cwd: root })).length,
  store: demoNames(matching(gameCode, /\bcreateStore\(/)),
  storeBackedAgents: matching(gameCode, /registerAgent(?:<\w+>)?\([^]*?\bstore\b\s*[,:]/),
}), { demos: 31, store: [], storeBackedAgents: [] });

claim("A2", "no demo or template observes a store, reads its history or enables its index",
  () => matching(gameCode, /\.observe\(|\.getHistory\(|enableComponentIndex|getEntitiesWithComponent/), []);

claim("A3", "no demo or template uses the rule system",
  () => matching(gameCode, /\bapplyRule\b|\bsystem\(|\bextend\(/), []);

claim("A4", "no op captures or restores the physics world",
  () => matching(sources("core/src/scripting/*.rs"), /op_\w*physics_state/), []);

// --- Owners outside the game state (O) ---

const moduleState = sources("runtime/**/*.ts")
  .filter((path) => basename(path) !== "harness.ts")
  .map((path) => [path, read(path).match(/^(?:let \w+.*|const \w+(?::[^=]+)? = (?:new (?:Map|Set)\b.*|\[\];))$/gm)?.length ?? 0])
  .filter(([, count]) => count > 0);
const variables = moduleState.reduce((sum, [, count]) => sum + count, 0);
console.log(`\ninfo  ${variables} mutable module-level bindings in ${moduleState.length} runtime modules`);
for (const [path, count] of moduleState) console.log(`      ${String(count).padStart(3)}  ${path}`);

const bridge = read("core/src/scripting/render_ops.rs").match(/pub struct RenderBridgeState \{([^]*?)\n\}/)[1];
const reload = read("cli/src/commands/dev.rs").match(/\nfn reload_runtime\([^]*?\n\}/)[0];
const bridgeFields = [...bridge.matchAll(/^ {4}pub (\w+):/gm)].map(([, name]) => name);
const kept = bridgeFields.filter((name) => !new RegExp(`\\bb\\.${name}\\b`).test(reload));
console.log(`info  ${kept.length} of ${bridgeFields.length} host bridge fields are not reset by a hot reload\n      ${kept.join(", ")}\n`);

claim("O1", "tilemaps, camera, bounds, ambient light, GI and playing sounds survive a hot reload (source only)", () => ({
  kept: ["tilemaps", "camera_x", "camera_bounds", "ambient_light", "gi_enabled", "msdf_fonts"].every((name) => kept.includes(name)),
  stopsAudio: reload.includes("StopAll"),
}), { kept: true, stopsAudio: false });

// --- Trace of a hit in the generated roguelike (T) ---

await import("../demos/roguelike/roguelike-visual.ts");
const agent = globalThis.__arcaneAgent;
function frame(key) {
  clearDrawCalls();
  setInputOverride({ keysPressed: key ? [key] : [] });
  globalThis.__frameCallback();
  return getDrawCalls().filter((call) => call.type === "text").map((call) => call.content);
}
/** Put the first enemy to the right of the hero, through the reference that inspection returns. */
function stageFight() {
  const game = agent.getState();
  const [enemy] = game.entities;
  enemy.pos = { x: game.player.pos.x + 1, y: game.player.pos.y };
  return { heroHp: game.player.hp, enemyHp: enemy.hp, enemyAttack: enemy.attack };
}
const outcome = ({ player, entities, turn, messages }) => ({ player, entities, turn, messages });

enableDrawCallCapture();
try {
  claim("T1", "a key press and an agent action resolve the same hit, and inspection returns live state", () => {
    const start = stageFight();
    const labels = frame("ArrowRight");
    const byKey = structuredClone(outcome(agent.getState()));
    agent.rewind();
    stageFight();
    const result = agent.executeAction("move", '{"direction":"right"}');
    assert.deepEqual(outcome(agent.getState()), byKey);
    return {
      ok: result.ok,
      enemyLost: start.enemyHp - byKey.entities[0].hp,
      retaliated: start.heroHp - byKey.player.hp === start.enemyAttack,
      hudShowsNewHp: labels.includes(`HP: ${byKey.player.hp}/${byKey.player.maxHp}`),
    };
  }, { ok: true, enemyLost: 5, retaliated: true, hudShowsNewHp: true });

  claim("T2", "the defeat label never appears because the view tests a phase the rules do not have", () => {
    agent.rewind();
    agent.getState().player.hp = 1;
    stageFight();
    const labels = frame("ArrowRight");
    return { phase: agent.getState().phase, label: labels.some((text) => text.startsWith("DEFEATED")) };
  }, { phase: "dead", label: false });
} finally {
  clearInputOverride();
  disableDrawCallCapture();
}

claim("T3", "fixed: movePlayer leaves the visibility grid of the state it was given alone", () => {
  const before = createRoguelikeGame(1);
  const visible = JSON.stringify(before.fov.visible);
  const after = movePlayer(before, "right");
  return { sameGrid: before.fov === after.fov, inputUnchanged: JSON.stringify(before.fov.visible) === visible };
}, { sameGrid: false, inputUnchanged: true });

claim("T4", "fixed: a save keeps the RNG cursor and refuses a value it cannot keep", () => {
  const saves = createSaveStore({ version: 1 });
  const rng = createRng(1);
  rng.int(1, 6);
  const refused = saves.save({ rng, hp: NaN });
  saves.save({ rng });
  return { refused: refused.message, sameDie: saves.load().state.rng.int(1, 6) === rng.int(1, 6) };
}, { refused: "Invalid snapshot at $.hp: expected a finite number", sameDie: true });

// --- Rejected mutation (R) ---

const reject = () => { throw new Error("rejected"); };

claim("R1", "rejection keeps state identity, history, index and observers", () => {
  const store = createStore({ entities: { hero: { hp: 10 } } });
  store.enableComponentIndex("entities");
  const before = store.getState();
  let calls = 0;
  store.observe("entities.*.hp", () => calls++);
  const { valid } = store.dispatch([set("entities.hero.hp", 0), update("entities.hero", reject)]);
  return [valid, store.getState() === before, store.getHistory().length, [...store.getEntitiesWithComponent("hp")], calls];
}, [false, true, 0, ["hero"], 0]);

claim("R2", "a write through a captured reference survives rejection", () => {
  const store = createStore({ hp: 10, bag: { gold: 5 } });
  const { bag } = store.getState();
  const { valid } = store.dispatch([update("hp", () => { bag.gold = 0; return reject(); })]);
  return [valid, store.getState().bag.gold, store.getHistory().length];
}, [false, 0, 0]);

claim("R3", "an RNG outside the state keeps the draw of a rejected mutation", () => {
  const rng = createRng(1);
  const before = rng.snapshot();
  createStore({ hp: 10 }).dispatch([update("hp", () => { rng.int(1, 6); return reject(); })]);
  return rng.snapshot() === before;
}, false);

claim("R4", "the caller of createStore and set keeps write access to committed state and history", () => {
  const initial = { hp: 10 };
  const aliased = createStore(initial);
  initial.hp = 1;
  const item = { charges: 3 };
  const store = createStore({ item: null });
  store.dispatch([set("item", item)]);
  item.charges = 0;
  return [aliased.getState().hp, store.getState().item.charges, store.getHistory()[0].diff.entries[0].to.charges];
}, [1, 0, 0]);

claim("R5", "a throwing observer escapes dispatch after the commit and silences later observers", () => {
  const store = createStore({ hp: 10 });
  let later = 0;
  store.observe("hp", reject);
  store.observe("hp", () => later++);
  let thrown = false;
  try { store.dispatch([set("hp", 9)]); } catch { thrown = true; }
  return [thrown, store.getState().hp, store.getHistory().length, later];
}, [true, 9, 1, 0]);

claim("R6", "a misspelled leaf commits a new field, and a bad array index commits with an empty diff", () => {
  const store = createStore({ player: { hp: 10 }, enemies: [1, 2] });
  const leaf = store.dispatch([set("player.hpp", 5)]);
  const index = store.dispatch([set("enemies.goblin", 5)]);
  return [leaf.valid, store.getState().player, index.valid, index.diff.entries.length, Object.keys(store.getState().enemies)];
}, [true, { hp: 10, hpp: 5 }, true, 0, ["0", "1", "NaN"]]);

claim("R7", "set throws on a cyclic value while the mutation is built, before any transaction", () => {
  const value = {};
  value.self = value;
  try { set("item", value); } catch (error) { return error.name; }
}, "TypeError");

// --- Observers and event order (E) ---

claim("E1", "a nested dispatch shows the second observer the newest change first", () => {
  const store = createStore({ hp: 10 });
  const seen = [];
  store.observe("hp", (hp) => { if (hp === 8) store.dispatch([set("hp", 7)]); });
  store.observe("hp", (hp) => seen.push(hp));
  store.dispatch([set("hp", 8)]);
  return { seen, live: store.getState().hp };
}, { seen: [7, 8], live: 7 });

claim("E2", "two observers that answer each other overflow the stack and leave every step committed", () => {
  const store = createStore({ a: 0, b: 0 });
  store.observe("a", () => store.dispatch([update("b", (n) => n + 1)]));
  store.observe("b", () => store.dispatch([update("a", (n) => n + 1)]));
  let error;
  try { store.dispatch([set("a", 1)]); } catch (e) { error = e.name; }
  return { error, manyCommitted: store.getHistory().length > 100 };
}, { error: "RangeError", manyCommitted: true });

claim("E3", "removing a dead enemy from an array reads as damage to the next one", () => {
  const store = createStore({ enemies: [{ id: "skeleton", hp: 10 }, { id: "rat", hp: 3 }] });
  const seen = [];
  store.observe("enemies.*.hp", (to, from, { path }) => seen.push([path, from, to]));
  store.dispatch([removeWhere("enemies", (enemy) => enemy.id === "skeleton")]);
  return seen;
}, [["enemies.0.hp", 10, 3]]);

claim("E4", "an observer of hp misses a spawn, which reports only the parent path", () => {
  const store = createStore({ enemies: [] });
  let calls = 0;
  store.observe("enemies.*.hp", () => calls++);
  store.dispatch([push("enemies", { hp: 3 })]);
  return calls;
}, 0);

claim("E5", "replaceState leaves a value derived by an observer stale", () => {
  const store = createStore({ equipment: "Dagger" });
  let attack = 5;
  store.observe("equipment", (item) => { attack = item === "Sword" ? 6 : 5; });
  const before = store.getState();
  store.dispatch([set("equipment", "Sword")]);
  store.replaceState(before);
  return [store.getState().equipment, attack];
}, ["Dagger", 6]);

// --- History (H) ---

claim("H1", "getHistory returns the live array, so a reader can erase the record", () => {
  const store = createStore({ hp: 10 });
  store.dispatch([set("hp", 9)]);
  store.getHistory().length = 0;
  return store.getHistory().length;
}, 0);

claim("H2", "reapplying recorded mutations does not reproduce a draw from a captured RNG", () => {
  const rng = createRng(3);
  const store = createStore({ roll: 0 });
  store.dispatch([update("roll", () => rng.int(1, 1_000_000))]);
  const again = transaction({ roll: 0 }, store.getHistory()[0].mutations);
  return again.state.roll === store.getState().roll;
}, false);

// --- Replay (P) ---

const ids = (nextId) => defineGame({
  id: "ids", revision: 1, tickRate: 30, setup: () => ({ ids: [] }), actions: {},
  systems: [{ id: "add", run: (s) => ({ ids: [...s.ids, nextId(s)] }) }],
});
const pure = ids((s) => s.ids.length);
const record = (game) => {
  const recorder = createRecorder(game, { seed: 1 }, { checkpointEvery: 1 });
  for (let i = 0; i < 2; i++) recorder.record(step(game, recorder.world, []));
  return recorder.recording();
};
const refusal = (run) => {
  try {
    return run();
  } catch (error) {
    return error.message;
  }
};

claim("P1", "fixed: a recording keeps the tick rate, and a replay refuses another one",
  () => refusal(() => replay({ ...pure, tickRate: 60 }, record(pure))).includes("the game now has tickRate 60"), true);

claim("P2", "fixed: a replay refuses a tick past the end",
  () => refusal(() => replay(pure, record(pure), { to: 99 })), "Cannot stop at tick 99. This recording covers ticks 0 to 2");

claim("P3", "fixed: a rule that reads module state is reported at its first tick", () => {
  let nextId = 0;
  const { tick, difference } = replay(ids(() => 0), record(ids(() => nextId++))).divergence;
  const counting = ids(() => nextId++);
  return [tick, difference.path, replay(counting, record(counting)).divergence.tick];
}, [2, "state.ids[1]", 1]);

claim("P4", "inspector JSON shows an RNG in the state as an empty object", () => {
  const protocol = registerAgent({ name: "probe", getState: () => ({ rng: createRng(1) }), setState() {} });
  return JSON.stringify(protocol.getState());
}, '{"rng":{}}');

claim("P5", "an RNG handle advances the input state of a rule, and a plain PRNGState does not", () => {
  const withHandle = { rng: createRng(1) };
  const drawHandle = ({ rng }) => rng.int(1, 1_000_000);
  const withData = { rng: createRng(1).snapshot() };
  const drawData = ({ rng }) => createRng(rng).int(1, 1_000_000);
  return [drawHandle(withHandle) === drawHandle(withHandle), drawData(withData) === drawData(withData)];
}, [false, true]);

console.log(failures ? `\n${failures} stale claim(s)` : "\nAll claims hold");
process.exitCode = failures ? 1 : 0;
