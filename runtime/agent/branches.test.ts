import { describe, it, assert } from "../testing/harness.ts";
import { createFileStorage, createSaveStore } from "../persistence/index.ts";
import { createRecorder, defineGame, encodeRecording, step } from "../sim/index.ts";
import type { ActionOf, Recorder } from "../sim/index.ts";
import { branchManifests, replayBranches } from "../testing/branches.ts";
import { createBranchSession, registerAgent } from "./index.ts";
import type { AgentProtocol, BranchSessionConfig, LiveBranch } from "./index.ts";

/** A duel. `armor` is the rule to try. The hero may rest only when wounded. */
const duelWith = ({ armor = 0 } = {}) => defineGame({
  id: armor ? `duel with armor ${armor}` : "duel",
  revision: 1,
  turnBased: true,
  setup: () => ({ hero: { hp: 9 }, goblin: { hp: 6 } }),
  actions: {
    hit: {
      description: "Hit the goblin, which hits back while it lives",
      available: ({ goblin }) => goblin.hp > 0 || "The goblin is dead",
      run(s) {
        const goblin = { hp: s.goblin.hp - (3 - armor) };
        return { goblin, hero: { hp: s.hero.hp - (goblin.hp > 0 ? 1 : 0) } };
      },
    },
  },
});
type Duel = ReturnType<typeof duelWith>;
const hit: ActionOf<Duel> = { type: "hit" };

declare const globalThis: { __arcaneAgent: AgentProtocol<any> };

/** A game after some hits, with everything that a real one connects. `broken` replaces parts of it. */
function play(hits: number, broken: { commitTo?: (main: Recorder<Duel>) => Recorder<Duel>; show?: BranchSessionConfig<Duel>["show"] } = {}) {
  const main = { game: duelWith(), recorder: createRecorder(duelWith(), { seed: 1 }) };
  let branch: LiveBranch<Duel> | null = null;
  const live = () => branch ?? main;
  const fighter = { id: "fighter", version: 1, play: () => ({ goblin }: { goblin: { hp: number } }) => (goblin.hp > 0 ? [hit] : null) };
  const branches = createBranchSession<Duel>({
    rules: { make: duelWith, sets: { usual: {}, armored: { armor: 1 } } },
    policies: [fighter],
    ended: ({ goblin }) => (goblin.hp > 0 ? null : "won"),
    live,
    show: broken.show ?? ((next) => {
      branch = next;
      register();
    }),
  });
  function register() {
    registerAgent({
      game: live().game, world: () => live().recorder.world, branches,
      commit: (result) => (broken.commitTo?.(main.recorder) ?? live().recorder).record(result),
    });
  }
  register();
  for (let i = 0; i < hits; i++) main.recorder.record(step(main.game, main.recorder.world, [hit]));
  /** One tool, as MCP sends it. */
  const ask = (method: string, params: object = {}) => {
    const reply = globalThis.__arcaneAgent.request(method, JSON.stringify(params));
    return { status: Number(reply.slice(0, 3)), body: JSON.parse(reply.slice(3)) };
  };
  return { main: main.recorder, branches, ask, act: () => ask("execute_action", { name: "hit" }) };
}

describe("comparing rules in a live game", () => {
  it("plays the ticks after the shared one with both rules, and leaves the game alone", () => {
    const { main, ask } = play(2);
    const { world } = main;
    const { status, body } = ask("compare_branches", { branches: ["usual", "armored"], tick: 0, field: "goblin.hp" });
    assert.equal(status, 200);
    assert.deepEqual([body.format, body.version, body.from.tick, body.play], ["arcane.branches", 1, 0, { kind: "fixed", ticks: 2, refused: "stop" }]);
    assert.deepEqual(body.first, { tick: 1, fields: [{ path: "state.goblin.hp", values: [3, 4] }], ended: null });
    assert.deepEqual(body.explanations.map((why: any) => [why.from, why.to, why.writes[0].by]), [[6, 3, "action:hit"], [6, 4, "action:hit"]]);
    assert.deepEqual(body.branches.map(({ game, options, outcome }: any) => [game.id, options, outcome]),
      [["duel", {}, "won"], ["duel with armor 1", { armor: 1 }, "played"]]);
    assert.equal(body.control, null);
    assert.equal(body.manifests, undefined);
    assert.equal(main.world, world);
    assert.equal(ask("observe").body.tick, 2);
  });

  it("finds no difference between the same rules", () => {
    const { first, branches } = play(2).ask("compare_branches", { branches: ["usual", "usual"], tick: 0 }).body;
    assert.equal(first, null);
    assert.deepEqual(branches.map(({ name }: any) => name), ["usual", "usual-2"]);
    assert.equal(branches[0].world, branches[1].world);
  });

  it("takes other options, inputs, policies and names, and reports a refused input", () => {
    const { ask } = play(1);
    const tough = { rules: "armored", options: { armor: 2 }, name: "tough" };
    const { body } = ask("compare_branches", { branches: ["usual", tough], inputs: [[hit], [hit]], refused: "fighter" });
    assert.deepEqual([body.from.tick, body.branches[1].name, body.branches[1].options], [1, "tough", { armor: 2 }]);
    assert.deepEqual(body.branches[0].refused, [{ tick: 3, action: hit, reason: "The goblin is dead", then: "fighter v1" }]);
    const adaptive = ask("compare_branches", { branches: ["usual", tough], policy: "fighter" }).body;
    // 3 HP left: one hit for 3, or three hits for 1
    assert.deepEqual([adaptive.play, adaptive.branches.map(({ ticks }: any) => ticks)], [{ kind: "policy", policy: "fighter v1" }, [1, 3]]);
  });

  it("gives manifests that another process can play, and text", () => {
    const { ask, branches } = play(2);
    const { body } = ask("compare_branches", { branches: ["usual", "armored"], tick: 0, manifests: true, text: true });
    assert.match(body.text, /^Both start at tick 0/);
    assert.deepEqual(body.manifests, JSON.parse(JSON.stringify(branchManifests(branches.comparison!))));
    assert.equal(replayBranches(duelWith, body.manifests)!.tick, 1);
  });

  it("says what is wrong with a question", () => {
    const { ask } = play(1);
    const refuse = (params: object, status: number, error: RegExp, method = "compare_branches") => {
      const { status: got, body } = ask(method, params);
      assert.equal(got, status, JSON.stringify(body));
      assert.match(body.error, error);
    };
    const pair = ["usual", "armored"];
    refuse({}, 400, /"branches" must be two/);
    refuse({ branches: ["usual"] }, 400, /"branches" must be two/);
    refuse({ branches: ["usual", { rules: "armored", armor: 2 }] }, 400, /"branches" must be two/);
    refuse({ branches: pair, inputs: [hit] }, 400, /"inputs" must be a list of ticks/);
    refuse({ branches: pair, inputs: [[hit]], policy: "fighter" }, 422, /not both/);
    refuse({ branches: ["usual", "giant"] }, 422, /Unknown rules "giant"\. Use usual, armored/);
    refuse({ branches: pair, policy: "wizard" }, 422, /Unknown policy "wizard"\. Use fighter/);
    refuse({ branches: pair }, 422, /nothing after tick 1 to play/);
    refuse({ branches: pair, tick: 5, inputs: [[hit]] }, 422, /This recording covers ticks 0 to 1/);
    refuse({ branch: "armored" }, 422, /Compare two branches first/, "resume_branch");
    refuse({}, 400, /"branch" must be the name/, "resume_branch");
    const game = duelWith();
    const { world } = createRecorder(game, { seed: 1 });
    registerAgent({ game, world: () => world, commit: () => {} });
    refuse({ branches: pair }, 501, /needs "branches" in registerAgent/);
  });
});

describe("playing on in a branch", () => {
  it("gives control at the first difference with the rules of the branch, and goes back to the game as it was", () => {
    const { main, ask, act, branches } = play(2);
    const [world, text] = [main.world, encodeRecording(main.recording())];
    const before = ask("observe").body;
    ask("compare_branches", { branches: ["usual", "armored"], tick: 0 });

    const resumed = ask("resume_branch", { branch: "armored" }).body;
    assert.deepEqual([resumed.status, resumed.branch, resumed.tick], ["resumed", "armored", 1]);
    assert.deepEqual(ask("observe", { paths: ["goblin.hp"] }).body.view, { "goblin.hp": 4 });
    assert.equal(act().body.changes.find(({ path }: any) => path === "goblin.hp").after, 2);
    assert.deepEqual([main.world === world, branches.branch], [true, "armored"]);

    // The other one, from another tick, and then the first one anew
    assert.equal(ask("resume_branch", { branch: "usual", tick: 0 }).body.tick, 0);
    assert.equal(act().body.changes.find(({ path }: any) => path === "goblin.hp").after, 3);
    assert.deepEqual([ask("resume_branch", { branch: "armored" }).body.tick, ask("resume_branch", { branch: "none" }).status], [1, 422]);
    assert.match(ask("compare_branches", { branches: ["usual", "armored"] }).body.error, /The branch "armored" is live/);

    const back = ask("discard_branches").body;
    assert.deepEqual(back, { status: "discarded", branch: null, tick: 2, world: before.world });
    assert.equal(main.world, world);
    assert.equal(encodeRecording(main.recording()), text);
    assert.deepEqual([branches.comparison, branches.branch], [null, null]);
    assert.equal(ask("resume_branch", { branch: "armored" }).status, 422);
    assert.equal(ask("discard_branches").status, 200);
  });

  it("keeps the save files of the game that waits", () => {
    const { main, ask, act } = play(1);
    const saves = createSaveStore({ version: 1, storage: createFileStorage() });
    assert.equal(saves.save(main.world.state, { slot: "duel" }).ok, true);
    const file = saves.readRaw("duel");
    ask("compare_branches", { branches: ["usual", "armored"], inputs: [[hit]] });
    ask("resume_branch", { branch: "armored" });
    act();
    const refused = saves.save({ hero: { hp: 0 }, goblin: { hp: 0 } }, { slot: "duel" });
    assert.equal(refused.ok, false);
    assert.match((refused as { message: string }).message, /the branch "armored" is live/);
    assert.throws(() => saves.remove("duel"), /Discard the branches first/);
    assert.equal(saves.readRaw("duel"), file);
    ask("discard_branches");
    assert.equal(saves.readRaw("duel"), file);
    assert.equal(saves.save(main.world.state, { slot: "duel" }).ok, true);
    saves.remove("duel");
  });

  it("takes back steps that a wrong commit put into the game that waits", () => {
    const { main, ask, act } = play(1, { commitTo: (main) => main });
    const [world, text] = [main.world, encodeRecording(main.recording())];
    ask("compare_branches", { branches: ["usual", "armored"], inputs: [[hit]] });
    // Tick 1, so that the step of the branch looks like the next one of the game that waits
    ask("resume_branch", { branch: "armored", tick: 1 });
    act();
    assert.notEqual(main.world, world);
    assert.match(ask("discard_branches").body.error, /Steps of the branch went into the game that waited/);
    assert.equal(main.world, world);
    assert.equal(encodeRecording(main.recording()), text);
    assert.equal(ask("discard_branches").status, 200);
  });

  it("notices when the game did not switch", () => {
    const { ask, branches } = play(1, { show: () => {} });
    ask("compare_branches", { branches: ["usual", "armored"], inputs: [[hit]] });
    assert.match(ask("resume_branch", { branch: "armored" }).body.error, /did not become the live game/);
    assert.equal(branches.branch, null);
    const saves = createSaveStore({ version: 1, storage: createFileStorage() });
    assert.equal(saves.save({}, { slot: "after" }).ok, true);
    saves.remove("after");
  });

  it("refuses a reload, which would lose the game that waits", () => {
    const { ask } = play(1);
    ask("compare_branches", { branches: ["usual", "usual"], inputs: [[hit]] });
    ask("resume_branch", { branch: "usual" });
    assert.match(JSON.parse(globalThis.__arcaneAgent.keepWorld()).refused, /The branch "usual" is live/);
    ask("discard_branches");
    assert.equal(typeof JSON.parse(globalThis.__arcaneAgent.keepWorld()).kept, "string");
  });
});
