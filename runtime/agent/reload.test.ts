import { describe, it, assert } from "../testing/harness.ts";
import { createRecorder, createWorld, defineGame, replay, step } from "../sim/index.ts";
import type { StepResult, World } from "../sim/index.ts";
import { _physicsWorld, _ruleScope } from "../sim/rule-scope.ts";
import { registerAgent } from "./protocol.ts";
import type { SimAgentConfig } from "./types.ts";

type State = { hero: { hp: number; gold: number }; log: number[] };

/** A fight with random damage, so that a lost random cursor shows. `power` stands for an edited rule. */
const fight = ({ id = "fight", power = 0, setup = (): any => ({ hero: { hp: 20, gold: 0 }, log: [] }) as State, invariants = [] as any[] } = {}) =>
  defineGame({
    id,
    revision: 1,
    turnBased: true,
    setup,
    invariants,
    actions: {
      hit: {
        description: "Get hit",
        run(s: any, _args, ctx) {
          const amount = ctx.rng.int(1, 3) + power;
          return { ...s, hero: { ...s.hero, hp: s.hero.hp - amount }, log: [...s.log, amount] };
        },
      },
    },
  });
type Fight = ReturnType<typeof fight>;

/** What one version of the code does when it is loaded. */
function load(game: Fight, extra: Partial<SimAgentConfig<Fight>> = {}, seed = 5) {
  let world = createWorld(game, { seed });
  let commits = 0;
  const commit = (result: StepResult<Fight>) => {
    world = result.world;
    commits++;
  };
  const agent = registerAgent({ game, world: () => world, commit, ...extra });
  return { agent, hit: () => commit(step(game, world, [{ type: "hit" }])), get world() { return world; }, get commits() { return commits; } };
}

/** Take the world from old code to new code, as `arcane dev` does. Returns the reason if it does not work. */
function reload(old: ReturnType<typeof load>, next: ReturnType<typeof load>): string | undefined {
  const { kept, error } = JSON.parse(old.agent.keepWorld());
  assert.equal(error, undefined);
  return JSON.parse(next.agent.restoreWorld(kept)).error;
}

const played = (ticks: number, ...args: Parameters<typeof load>) => {
  const game = load(...args);
  for (let i = 0; i < ticks; i++) game.hit();
  return game;
};

describe("a reload of a step game", () => {
  it("goes on at the same tick with the same random draws", () => {
    const old = played(3, fight());
    const next = load(fight());
    assert.equal(reload(old, next), undefined);
    assert.deepEqual(next.world, old.world);
    assert.equal(next.world.tick, 3);
    assert.equal(next.commits, 1);
    next.hit();
    assert.deepEqual(next.world, played(4, fight()).world);
  });

  it("plays the next tick with the new rules", () => {
    const old = played(2, fight());
    const next = load(fight({ power: 10 }));
    assert.equal(reload(old, next), undefined);
    next.hit();
    const [, , third] = played(3, fight()).world.state.log;
    assert.deepEqual(next.world.state.log, [...old.world.state.log, third + 10]);
  });

  const withMana = () => fight({ setup: () => ({ hero: { hp: 20, gold: 0, mana: 5 }, log: [] }) });
  const addMana = {
    version: 2, description: "add mana",
    up: (data: any) => ({ ...data, hero: { ...data.hero, mana: 1 } }),
  };

  it("migrates a copy when the version is raised, by the rules of saves", () => {
    const old = played(2, fight());
    const before = old.world;
    const next = load(withMana(), { saves: { version: 2, migrations: [addMana] } });
    assert.equal(reload(old, next), undefined);
    assert.equal(next.world.tick, 2);
    assert.deepEqual(next.world.state.hero, { ...before.state.hero, mana: 1 });
    assert.equal(old.world, before);
    assert.ok(!("mana" in old.world.state.hero));
  });

  /** Every refusal has to leave the new code at its own start, with a reason. */
  function refused(old: ReturnType<typeof load>, next: ReturnType<typeof load>, reason: RegExp) {
    const start = next.world;
    assert.match(reload(old, next) ?? "it was accepted", reason);
    assert.equal(next.world, start);
    assert.equal(next.commits, 0);
  }

  it("refuses a state with another shape under the same version, and names the field", () => {
    refused(played(1, fight()), load(withMana()), /state\.hero\.mana is new\..*Raise saves\.version in registerAgent to 2/);
    refused(played(1, withMana()), load(fight()), /state\.hero\.mana is gone/);
    refused(played(1, fight()), load(fight({ setup: () => ({ hero: { hp: "20", gold: 0 }, log: [] }) })),
      /state\.hero\.hp was a number and is a string/);
  });

  it("does not take a value that comes and goes, a list or another start for a changed shape", () => {
    const target = (value: unknown, log: number[] = []) =>
      fight({ setup: () => ({ hero: { hp: 20, gold: 0 }, log, target: value }) });
    assert.equal(reload(played(1, target(null)), load(target("ogre"))), undefined);
    assert.equal(reload(played(1, target(null)), load(target(null, [1, 2]))), undefined);
    assert.equal(reload(played(1, fight(), {}, 1), load(withMana(), {}, 2)), undefined);
  });

  it("refuses a version that the new code cannot read", () => {
    const v3 = { saves: { version: 3 } };
    refused(played(1, fight(), v3), load(fight(), { saves: { version: 2 } }), /future-version.*version 3.*up to version 2/);
    refused(played(1, fight()), load(fight(), v3), /migration-failed.*No migration from version 1 to 2/);
  });

  it("refuses a state that the checks or invariants of the new code reject", () => {
    const old = played(3, fight());
    refused(old, load(fight(), { saves: { version: 1, validate: () => { throw new Error("too few potions"); } } }), /too few potions/);
    refused(old, load(fight(), { saves: { version: 1, missingContent: () => ["iron_sword"] } }), /iron_sword/);
    refused(old, load(fight({
      invariants: [{ id: "full-hp", revision: 1, description: "HP is full", state: (s: State) => s.hero.hp === 20 || `HP is ${s.hero.hp}` }],
    })), /"full-hp": HP is \d+/);
  });

  it("keeps a state that the old code itself would not save, because the edit may repair it", () => {
    const old = played(2, fight(), { saves: { version: 1, validate: (s: State) => { if (s.hero.hp < 20) throw new Error("hurt"); } } });
    assert.equal(reload(old, load(fight())), undefined);
  });

  it("refuses the world of another game", () => {
    refused(played(1, fight()), load(fight({ id: "chess" })), /was "fight" and is now "chess"/);
  });

  it("lets a game put the world in place itself, for example in a new recorder", () => {
    const old = played(3, fight());
    const game = fight();
    let recorder = createRecorder(game, { seed: 5 });
    const config = { game, world: () => recorder.world, commit: (result: StepResult<Fight>) => recorder.record(result) };
    const { kept } = JSON.parse(old.agent.keepWorld());
    assert.match(JSON.parse(registerAgent(config).restoreWorld(kept)).error, /recording is at tick 0/);

    const agent = registerAgent({ ...config, restore: (world: World<any>) => { recorder = createRecorder(game, { world }); } });
    assert.equal(JSON.parse(agent.restoreWorld(kept)).error, undefined);
    assert.ok(agent.executeAction("hit").ok);
    const result = replay(game, recorder.recording());
    assert.equal(result.divergence, null);
    assert.equal(result.world.tick, 4);
  });

  it("notices when the world did not become the live one", () => {
    const next = load(fight(), { restore: () => {} });
    assert.match(reload(played(1, fight()), next)!, /did not become the live one/);
  });

  it("knows a changed shape also when the game registered again later on", () => {
    const game = fight();
    const old = played(2, game);
    const agent = registerAgent({ game, world: () => old.world, commit: () => {} });
    refused({ ...old, agent }, load(withMana()), /state\.hero\.mana is new/);
  });

  it("can be kept after a script was stopped in the middle of a rule", () => {
    const old = played(1, fight());
    _ruleScope.active = true; // Its finally blocks did not run
    try {
      assert.equal(reload(old, load(fight())), undefined);
    } finally {
      _ruleScope.active = false;
    }
  });

  it("says why there is no world to keep", () => {
    const variables = registerAgent({ name: "variables", getState: () => 1, setState: () => {} });
    assert.match(JSON.parse(variables.keepWorld()).error, /does not run on step/);
    assert.match(JSON.parse(variables.restoreWorld("{}")).error, /does not run on step/);
    const game = played(1, fight());
    _physicsWorld.exists = true;
    try {
      assert.match(JSON.parse(game.agent.keepWorld()).error, /physics/);
    } finally {
      _physicsWorld.exists = false;
    }
  });
});
