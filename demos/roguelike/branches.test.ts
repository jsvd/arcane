import { describe, it, assert } from "../../runtime/testing/harness.ts";
import { createRecorder, decodeRecording, encodeRecording, replay, step } from "../../runtime/sim/index.ts";
import type { World } from "../../runtime/sim/index.ts";
import { branchManifests, branchesText, compareBranches, replayBranches } from "../../runtime/testing/index.ts";
import type { BranchPlan } from "../../runtime/testing/index.ts";
import { encounter, routes, type Action, type Encounter } from "./encounter.ts";
import { encounterEnded, encounterRules, encounterWith, fighter } from "./encounter-rules.ts";

type Plan = BranchPlan<typeof encounter>;
const [left, right, down] = (["left", "right", "down"] as const).map((direction): Action => ({ type: "move", direction }));

const parent = createRecorder(encounter, { seed: 1 });
for (const action of routes.damage) parent.record(step(encounter, parent.world, [action]));
const recording = parent.recording();

const rules = (name: string, as = name) =>
  ({ name: as, game: encounterWith(encounterRules.sets[name]), options: encounterRules.sets[name] });
/** Usual rules and others, from turn 2 with the rest of the damage route unless the test says otherwise. */
const compare = (name: string, more: Partial<Plan> = {}) => compareBranches(encounter, recording, {
  tick: 2, branches: [rules("unchanged"), rules(name, name === "unchanged" ? "again" : name)],
  play: { inputs: routes.damage.slice(2).map((action) => [action]) }, ended: encounterEnded, ...more,
});
/** Hero x and HP, skeleton x and HP. */
const row = ({ state: { game: { player, entities: [enemy] } } }: World<Encounter>) => [player.pos.x, player.hp, enemy.pos.x, enemy.hp];
const end = (name: string, { recording }: ReturnType<typeof compare>["branches"][number]) =>
  row(replay(encounterWith(encounterRules.sets[name]), recording).world);

describe("other rules for the skeleton, from turn 2 of the encounter", () => {
  it("finds no difference between the usual rules and themselves, or the run that they came from", () => {
    const { first, changedActions, control, branches: [mine, again] } = compare("unchanged");
    assert.deepEqual([first, control, changedActions], [null, null, []]);
    assert.equal(mine.recording.hashes!.length, 5);
    assert.deepEqual(mine.recording.hashes, again.recording.hashes);
    assert.deepEqual(mine.recording.hashes, recording.hashes!.slice(2));
  });

  it("shows that a skeleton with short sight does not follow at turn 3", () => {
    // Six tiles apart: inside the usual range of 6, outside 4. The README has the usual turn: 9 to 8
    const { from, first, explanations: [usual, short], changedActions, branches: [mine, theirs] } = compare("short-sight");
    assert.deepEqual([from.tick, from.world], [2, recording.hashes![2]]);
    assert.deepEqual(first, { tick: 3, fields: [{ path: "state.game.entities[0].pos.x", values: [8, 9] }], ended: null });
    assert.deepEqual([usual!.from, usual!.to, usual!.attribution], [9, 8, "complete"]);
    assert.deepEqual(usual!.writes.map(({ by, causes }) => [by, causes.length]), [["system:enemies", 1]]);
    assert.ok(usual!.writes[0].reads!.some(({ path, value }) => path === "state.game.player.pos.x" && value === 3));
    assert.deepEqual([short!.from, short!.to, short!.writes, short!.attribution], [9, 9, [], "complete"]);
    assert.deepEqual([changedActions, end("unchanged", mine), end("short-sight", theirs)], [[], [5, 16, 6, 2], [6, 20, 7, 10]]);
  });

  it("shows that a wounded skeleton steps back instead of hitting at turn 6", () => {
    const { first, explanations: [usual, retreat], branches: [mine, theirs] } = compare("retreat", { field: "state.game.player.hp" });
    assert.equal(first!.tick, 6);
    const values = Object.fromEntries(first!.fields.map(({ path, values }) => [path, values]));
    assert.deepEqual(values["state.game.player.hp"], [16, 20]);
    assert.deepEqual(values["state.game.entities[0].pos.x"], [6, 7]);
    assert.deepEqual([usual!.from, usual!.to, usual!.writes[0].by], [20, 16, "system:enemies"]);
    assert.deepEqual([retreat!.from, retreat!.to, retreat!.writes], [20, 20, []]);
    assert.deepEqual([end("unchanged", mine), end("retreat", theirs)], [[5, 16, 6, 2], [5, 20, 7, 2]]);
    // The skeleton has 2 HP after the hit, so a threshold of 2 changes nothing
    const brave = compare("unchanged", { branches: [rules("unchanged"), { name: "brave", game: encounterWith({ retreatBelow: 2 }) }] });
    assert.equal(brave.first, null);
  });

  it("checks every promise of the encounter in both branches", () => {
    for (const { contracts } of compare("retreat").branches) {
      const verdicts = Object.fromEntries(contracts.results.map(({ property, verdict }) => [property.id, verdict]));
      for (const { id } of encounter.invariants!) assert.equal(verdicts[id], "passed-within-bounds", id);
      assert.equal(contracts.results.find(({ property }) => property.id === "one-turn-per-action")!.applicable, 4);
    }
  });

  // The usual hero kills the skeleton at turn 7 and takes the stairs at turn 8. The other one still chases it.
  const inputs = [...routes.damage.slice(2), right, down, right].map((action) => [action]);

  it("records an input that only one branch refuses, and how that branch went on", () => {
    const over = { tick: 9, action: right, reason: "The encounter is over" };
    const stop = compare("retreat", { play: { inputs } });
    assert.deepEqual(stop.branches.map(({ refused }) => refused), [[{ ...over, then: "stop" }], []]);
    assert.deepEqual(stop.branches.map(({ outcome, recording }) => [outcome, recording.ticks.length]), [["won", 6], ["played", 7]]);
    assert.deepEqual(stop.changedActions.map(({ tick, actions }) => [tick, ...actions]), [[9, null, [right]]]);

    const skip = compare("retreat", { play: { inputs, refused: "skip" } });
    assert.equal(skip.branches[0].refused[0].then, "skip");
    const hidden = [[left], [left], ...inputs]; // The second one is into the wall, at turn 4
    assert.deepEqual(compare("retreat", { play: { inputs: hidden, refused: "skip" } }).branches.map(({ refused }) => refused[0]),
      [0, 1].map(() => ({ tick: 4, action: left, reason: "A wall is in the way", then: "skip" })));

    const handed = compare("retreat", { play: { inputs: [[left], [left], [right]], refused: fighter } });
    assert.deepEqual(handed.branches.map(({ refused, outcome }) => [refused[0].tick, refused[0].then, outcome]),
      [[4, "fighter v1", "won"], [4, "fighter v1", "won"]]);
    assert.deepEqual(handed.play, { kind: "fixed", ticks: 3, refused: "fighter v1" });
  });

  it("lets a policy react, so that later actions differ too", () => {
    const { play, first, changedActions, branches } = compare("retreat", { play: { policy: fighter } });
    assert.deepEqual(play, { kind: "policy", policy: "fighter v1" });
    assert.equal(first!.tick, 6);
    // The next hit kills the usual skeleton. The hero then goes down to the stairs, or right after the other one
    assert.deepEqual(changedActions[0], { tick: 8, actions: [[down], [right]] });
    assert.deepEqual(branches.map(({ outcome, refused }) => [outcome, refused]), [["won", []], ["won", []]]);
  });

  it("exports two manifests that show the same difference from their text alone", () => {
    for (const more of [{}, { play: { policy: fighter } }]) {
      const comparison = compare("retreat", more);
      const files = JSON.parse(JSON.stringify(branchManifests(comparison)));
      assert.deepEqual(files.map(({ options }: any) => options), [{}, { retreatBelow: 3 }]);
      assert.deepEqual(replayBranches(encounterWith, files), comparison.first);
    }
    assert.equal(replayBranches(encounterWith, JSON.parse(JSON.stringify(branchManifests(compare("unchanged"))))), null);
  });

  it("does not change the run that it started from", () => {
    const [world, text] = [parent.world, encodeRecording(parent.recording())];
    compare("retreat");
    compare("short-sight", { play: { policy: fighter } });
    assert.equal(parent.world, world);
    assert.equal(encodeRecording(parent.recording()), text);
    assert.equal(replay(encounter, decodeRecording<typeof encounter>(text)).divergence, null);
  });

  it("says all of it in a few lines", () => {
    const text = branchesText(compare("retreat", { play: { inputs }, field: "state.game.player.hp" }));
    for (const line of [
      "First difference at tick 6 (unchanged | retreat):", "  state.game.player.hp: 16 | 20",
      "  refused for tick 9: move right. The encounter is over. Then: stop", "  retreat: stays 20. No rule changed it",
      "Control: unchanged played twice is the same",
    ]) assert.ok(text.split("\n").includes(line), `${line}\nis not in\n${text}`);
    assert.match(text, /unchanged: 20 -> 16 by system:enemies \(demos\/roguelike\/encounter\.ts:\d+\)/);
    assert.ok(text.split("\n").length < 30);
  });

  it("refuses rules that do not exist and names the ones that do", () => {
    assert.throws(() => encounterWith({ alertRadus: 3 } as any), /Unknown rule "alertRadus"\. Use alertRadius or retreatBelow/);
    assert.throws(() => encounterWith({ retreatBelow: -1 }), /whole number/);
    assert.equal(encounterWith({ alertRadius: 6 }), encounter);
  });
});
