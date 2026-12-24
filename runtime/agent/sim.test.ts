import { describe, it, assert } from "../testing/harness.ts";
import { encodeSnapshot } from "../state/snapshot-codec.ts";
import { createWorld, defineGame, step } from "../sim/index.ts";
import type { ActionOf, EventOf, StepResult } from "../sim/index.ts";
import { clearInputOverride, setInputOverride } from "../rendering/input.ts";
import { isKeyPressed } from "../rendering/index.ts";
import { registerAgent } from "./protocol.ts";

/** A knight who draws random damage, so a lost or extra draw changes everything after it. */
const duel = defineGame({
  id: "duel",
  revision: 1,
  turnBased: true,
  events: { equipped: { item: ["club", "sword"] }, damage: { target: ["knight", "ogre"], amount: "int" }, defeated: {} },
  setup: () => ({ knight: 20, ogre: 16, bonus: 0 }),
  actions: {
    equip: {
      description: "Take a weapon",
      args: { item: ["club", "sword"] },
      run(s, { item }, ctx) {
        ctx.emit("equipped", { item });
        return { ...s, bonus: item === "sword" ? 3 : 1 };
      },
    },
    attack: {
      description: "Hit the ogre",
      available: (s) => s.ogre > 0 || "The ogre is already dead",
      run(s, _args, ctx) {
        const amount = ctx.rng.int(1, 6) + s.bonus;
        ctx.emit("damage", { target: "ogre", amount });
        return { ...s, ogre: Math.max(0, s.ogre - amount) };
      },
    },
    curse: { description: "Hit a bug", run: () => { throw new Error("no such spell"); } },
  },
  systems: [{
    id: "ogre",
    run(s, ctx) {
      if (s.ogre === 0) return s;
      const amount = ctx.rng.int(1, 4);
      ctx.emit("damage", { target: "knight", amount });
      return { ...s, knight: s.knight - amount };
    },
  }],
  reactions: [{
    id: "victory",
    on: "damage",
    run(s, { target }, ctx) {
      if (target === "ogre" && s.ogre === 0) ctx.emit("defeated");
      return s;
    },
  }],
});
type Result = StepResult<typeof duel>;

/** The live side of a game: one world, one commit. */
function session() {
  let world = createWorld(duel, { seed: 13 });
  const shown: EventOf<typeof duel>[] = [];
  const commit = (result: Result) => {
    world = result.world;
    shown.push(...result.events);
  };
  const agent = registerAgent({ game: duel, world: () => world, commit });
  return { getWorld: () => world, commit, shown, agent };
}

describe("registerAgent with a step game", () => {
  it("resolves key presses, agent calls and headless steps the same, illegal actions included", () => {
    // Key, action name, JSON arguments and the reason if it is refused.
    const script: [string, string, string, string?][] = [
      ["a", "attack", "{}"],
      ["x", "equip", '{"item":"axe"}', 'equip: "item" must be one of club, sword, not "axe"'],
      ["s", "equip", '{"item":"sword"}'],
      ["a", "attack", ""],
      ["f", "fly", "{}", 'Unknown action "fly". Use equip, attack, curse'],
      ["a", "attack", "{}"],
      ["a", "attack", "{}", "The ogre is already dead"],
    ];
    const keys = {
      a: { type: "attack" }, s: { type: "equip", item: "sword" },
      x: { type: "equip", item: "axe" }, f: { type: "fly" },
    } as unknown as Record<string, ActionOf<typeof duel>>;

    const player = session();
    const viaAgent = session();
    let headless = createWorld(duel, { seed: 13 });
    const headlessEvents: EventOf<typeof duel>[] = [];
    const frame = () => {
      for (const [key, action] of Object.entries(keys)) {
        if (isKeyPressed(key)) player.commit(step(duel, player.getWorld(), [action]));
      }
    };

    try {
      for (const [key, name, args, refusal] of script) {
        setInputOverride({ keysPressed: [key] });
        frame();

        const before = viaAgent.getWorld();
        const preview = viaAgent.agent.simulateAction(name, args);
        assert.equal(viaAgent.getWorld(), before);
        const executed = viaAgent.agent.executeAction(name, args);
        assert.deepEqual([executed.ok, executed.error], [refusal === undefined, refusal]);
        assert.deepEqual([preview.ok, preview.error, preview.state], [executed.ok, refusal, executed.state]);

        const result = step(duel, headless, [keys[key]]);
        assert.equal(result.rejected[0]?.reason, refusal);
        headless = result.world;
        headlessEvents.push(...result.events);

        assert.equal(encodeSnapshot(viaAgent.getWorld()), encodeSnapshot(headless), `agent, ${name} ${args}`);
        assert.equal(encodeSnapshot(player.getWorld()), encodeSnapshot(headless), `player, ${name} ${args}`);
      }
    } finally {
      clearInputOverride();
    }
    assert.deepEqual(viaAgent.shown, headlessEvents);
    assert.deepEqual(player.shown, headlessEvents);
    assert.equal(headless.tick, 4);
    assert.deepEqual(headless.state, { knight: 12, ogre: 0, bonus: 3 });
    // The draws of seed 13, as int(1, 6) for the knight and int(1, 4) for the ogre: 6 2, 4, 3 2, 2.
    assert.deepEqual(headlessEvents.map((event) => event.type === "damage" ? event.amount : event.type),
      [6, 2, "equipped", 4, 6, 2, 5, "defeated"]);
  });

  it("lists actions with their arguments", () => {
    assert.deepEqual(session().agent.listActions(), [
      {
        name: "equip", description: "Take a weapon", args: [{ name: "item", type: '"club" | "sword"' }],
        availability: "available",
        choices: [{ args: { item: "club" }, available: true }, { args: { item: "sword" }, available: true }],
      },
      { name: "attack", description: "Hit the ogre", availability: "available" },
      { name: "curse", description: "Hit a bug", availability: "available" },
    ]);
  });

  it("returns the events of an executed and a simulated action", () => {
    const { agent, shown } = session();
    const expected = { type: "equipped", item: "club", cause: { action: "equip", index: 0 } };
    assert.deepEqual(agent.simulateAction("equip", '{"item":"club"}').events![0], expected);
    assert.deepEqual(shown, []);
    assert.deepEqual(agent.executeAction("equip", '{"item":"club"}').events![0], expected);
    assert.deepEqual(shown[0], expected);
  });

  it("changes nothing for malformed arguments or a throwing rule", () => {
    const { agent, getWorld, shown } = session();
    const world = getWorld();
    const error = (name: string, args: string) => agent.executeAction(name, args).error!;
    assert.match(error("attack", "{"), /^Invalid JSON args/);
    assert.equal(error("attack", "[1]"), "Invalid JSON args: expected an object");
    assert.equal(error("attack", '{"type":"equip"}'), 'Invalid JSON args: "type" is the action name, not an argument');
    assert.equal(error("curse", "{}"), 'Action "curse" failed: no such spell');
    assert.equal(getWorld(), world);
    assert.deepEqual(shown, []);
  });

  it("reports the same reason from preview and execution for any thrown value", () => {
    const thrown: Record<string, unknown> = { error: new Error("blocked"), string: "blocked", null: null, opaque: Object.create(null) };
    const throws = defineGame({
      id: "throws", revision: 1, setup: () => ({ hp: 10 }),
      actions: Object.fromEntries(Object.entries(thrown).map(([name, value]) => [name, { description: name, run: () => { throw value; } }])),
    });
    const world = createWorld(throws, { seed: 1 });
    const agent = registerAgent({ game: throws, world: () => world, commit: () => { throw new Error("committed"); } });
    for (const [name, reason] of [["error", "blocked"], ["string", "blocked"], ["null", "null"], ["opaque", "unknown error"]]) {
      for (const attempt of [agent.simulateAction, agent.executeAction]) {
        assert.deepEqual(attempt(name), {
          status: "rejected", ok: false, tick: 0, state: { hp: 10 }, code: "error", error: `Action "${name}" failed: ${reason}`,
        });
      }
    }
  });

  it("rewinds through commit, random cursor included", () => {
    const { agent, getWorld } = session();
    const start = getWorld();
    const first = agent.executeAction("attack");
    agent.rewind();
    assert.deepEqual(getWorld(), start);
    assert.deepEqual(agent.executeAction("attack"), first);
  });

  it("does not invite a retry when showing the events fails after the commit", () => {
    let world = createWorld(duel, { seed: 13 });
    const agent = registerAgent({
      game: duel, world: () => world,
      commit: (result) => { world = result.world; throw new Error("no sound device"); },
    });
    const result = agent.executeAction("attack");
    assert.equal(result.ok, true);
    assert.equal(world.tick, 1);
    assert.match(result.error!, /Action committed, but commit then failed: no sound device/);

    const refusing = registerAgent({ game: duel, world: () => world, commit: () => { throw new Error("paused"); } });
    assert.equal(refusing.executeAction("attack").ok, false);
    assert.equal(world.tick, 1);
  });
});
