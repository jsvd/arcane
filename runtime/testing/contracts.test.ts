/**
 * Contracts that hold across subsystems. Expected values are worked out here, not by the engine.
 * Each subsystem's own tests cover it alone. docs/audits/engine-guarantees.md lists the evidence.
 */
import { describe, it, assert } from "./harness.ts";
import { registerAgent } from "../agent/protocol.ts";
import { createSaveStore } from "../persistence/save.ts";
import { createWorld, defineGame, step } from "../sim/index.ts";
import type { EventOf, StepResult, World } from "../sim/index.ts";
import { createRng } from "../state/rng.ts";
import { createRecording, emptyFrame, replay } from "./replay.ts";
import type { InputFrame } from "./replay.ts";
import { createTASSession } from "./tas.ts";

// --- Fixture: a corridor with the hero at 0, a rat at 2 and stairs at 3 ---

type Unit = { x: number; hp: number };
type Corridor = { units: { hero: Unit; rat?: Unit }; phase: "playing" | "won" };
type Action = "step" | "feint";

const playing = (s: Corridor) => s.phase === "playing" || "The hero has left";

/** Step moves or attacks for 1d6. Feint wastes a die. A living rat next to the hero then hits for 2 on 4+. */
const corridor = defineGame({
  id: "corridor",
  revision: 1,
  turnBased: true,
  events: { damage: { target: ["hero", "rat"], amount: "int" }, defeated: {}, won: {} },
  setup: (): Corridor => ({ units: { hero: { x: 0, hp: 6 }, rat: { x: 2, hp: 7 } }, phase: "playing" }),
  actions: {
    step: {
      description: "Move or attack",
      available: playing,
      run(s, _args, ctx): Corridor {
        const { hero, rat } = s.units;
        if (rat && rat.x === hero.x + 1) {
          const amount = ctx.rng.int(1, 6);
          ctx.emit("damage", { target: "rat", amount });
          return { ...s, units: { hero, rat: { ...rat, hp: rat.hp - amount } } };
        }
        if (hero.x === 2) ctx.emit("won");
        return { units: { ...s.units, hero: { ...hero, x: hero.x + 1 } }, phase: hero.x === 2 ? "won" : "playing" };
      },
    },
    feint: {
      description: "Waste a die",
      available: playing,
      run(s, _args, ctx) {
        ctx.rng.int(1, 6);
        return s;
      },
    },
  },
  reactions: [{
    id: "death",
    on: "damage",
    run(s, { target }, ctx) {
      const { hero, rat } = s.units;
      if (target !== "rat" || !rat || rat.hp > 0) return s;
      ctx.emit("defeated");
      return { ...s, units: { hero } };
    },
  }],
  systems: [{
    id: "rat",
    run(s, ctx) {
      const { hero, rat } = s.units;
      if (!rat || rat.x !== hero.x + 1 || ctx.rng.int(1, 6) < 4) return s;
      ctx.emit("damage", { target: "hero", amount: 2 });
      return { ...s, units: { rat, hero: { ...hero, hp: hero.hp - 2 } } };
    },
  }],
});

const start = () => createWorld(corridor, { seed: 7 });
const act = (world: World<Corridor>, action: Action) => step(corridor, world, [{ type: action }]).world;

/**
 * First 1d6 rolls for seed 7, computed outside the engine by a Python transcription of
 * the seeding and xoshiro128** steps.
 */
const DICE = [2, 4, 3, 2, 4, 3, 4, 3, 6, 2, 4, 2, 3, 3, 2, 2, 4, 4, 2, 5, 1, 5, 6, 4];

/** Hero x, hero HP, rat HP or null, phase, dice used. Worked out by hand from the rules and DICE. */
type Row = [number, number, number | null, Corridor["phase"], number];
const TRACE: Row[] = [
  [1, 6, 7, "playing", 1], // Move. The rat rolls 2 and misses.
  [1, 6, 3, "playing", 3], // Hit for 4. The rat rolls 3 and misses.
  [1, 4, 1, "playing", 5], // Hit for 2. The rat rolls 4 and hits for 2.
  [1, 4, null, "playing", 6], // Hit for 3. The rat dies before it can answer.
  [2, 4, null, "playing", 6],
  [3, 4, null, "won", 6],
];
/** Every event of the six turns, in order and with its cause. Worked out by hand. */
const HIT = { action: "step", index: 0 };
const BITE = { system: "rat" };
const HISTORY = [
  [],
  [{ type: "damage", target: "rat", amount: 4, cause: HIT }],
  [{ type: "damage", target: "rat", amount: 2, cause: HIT }, { type: "damage", target: "hero", amount: 2, cause: BITE }],
  [{ type: "damage", target: "rat", amount: 3, cause: HIT }, { type: "defeated", cause: { reaction: "death", event: 0 } }],
  [],
  [{ type: "won", cause: HIT }],
];

/** Check the visible state, and the RNG cursor by the die it would roll next. Avoids the snapshot codec. */
function assertRow(world: World<Corridor>, [x, hp, ratHp, phase, used]: Row, label: string): void {
  const { hero, rat } = world.state.units;
  assert.deepEqual([hero.x, hero.hp, rat?.hp ?? null, world.state.phase], [x, hp, ratHp, phase], `${label}: wrong state`);
  assert.equal(createRng(world.rng).int(1, 6), DICE[used], `${label}: wrong next die`);
}

/** The live side of a game: one world, and the one commit that players and agents share. */
function session(first: World<Corridor> = start()) {
  let world = first;
  const events: EventOf<typeof corridor>[][] = [];
  const commit = (result: StepResult<typeof corridor>) => {
    world = result.world;
    events.push([...result.events]);
  };
  const agent = registerAgent({ game: corridor, world: () => world, commit });
  return { agent, commit, events, world: () => world };
}

function play(agent: ReturnType<typeof session>["agent"], action: Action): void {
  const result = agent.executeAction(action);
  assert.ok(result.ok, result.error);
}

const press = (action: Action) => emptyFrame({ keysPressed: [action] });
const update = (world: World<Corridor>, frame: InputFrame) => act(world, frame.keysPressed[0] as Action);

describe("one hand-calculated trace", () => {
  it("holds for player steps", () => {
    const player = session();
    TRACE.forEach((row, i) => {
      player.commit(step(corridor, player.world(), [{ type: "step" }]));
      assertRow(player.world(), row, `turn ${i + 1}`);
    });
    assert.deepEqual(player.events, HISTORY, "a different fight");
  });

  it("holds for agent actions, with both actions previewed before each one", () => {
    const live = session();
    TRACE.forEach(([x, hp, ratHp, phase], i) => {
      const before = live.world();
      live.agent.simulateAction("feint");
      const preview = live.agent.simulateAction("step").state;
      assert.deepEqual(
        [preview.units.hero.x, preview.units.hero.hp, preview.units.rat?.hp ?? null, preview.phase],
        [x, hp, ratHp, phase], `preview ${i + 1}: wrong state`);
      assert.equal(live.world(), before, `preview ${i + 1}: changed the world`);
      play(live.agent, "step");
      assertRow(live.world(), TRACE[i], `turn ${i + 1}`);
    });
    assert.deepEqual(live.events, HISTORY, "a different fight");
  });

  it("holds for a replay and for a frame-stepped session", () => {
    const tas = createTASSession(start(), update);
    TRACE.forEach((row, i) => assertRow(tas.step(press("step")), row, `frame ${i}`));
    const result = replay(createRecording<World<Corridor>>(TRACE.map(() => press("step"))), update, start(), {
      assertFrame: TRACE.map((row, frame) => ({ frame, check: (w: World<Corridor>) => assertRow(w, row, `replay ${frame}`) })),
    });
    assert.equal(result.error, undefined);
    assert.equal(result.framesPlayed, 6);
  });

  it("holds when every turn is saved, loaded and resumed", () => {
    const saves = createSaveStore<World<Corridor>>({ version: 1 });
    let world = start();
    TRACE.forEach((row, i) => {
      assert.deepEqual(saves.save(world), { ok: true });
      const loaded = saves.load();
      if (!loaded.ok) throw new Error(loaded.message);
      const resumed = session(loaded.state);
      play(resumed.agent, "step");
      world = resumed.world();
      assertRow(world, row, `turn ${i + 1}`);
      assert.deepEqual(resumed.events, [HISTORY[i]]);
    });
  });

  it("repeats after a rewind", () => {
    const live = session();
    for (const attempt of [1, 2, 3]) {
      TRACE.forEach((row, i) => {
        play(live.agent, "step");
        assertRow(live.world(), row, `attempt ${attempt} turn ${i + 1}`);
      });
      live.agent.rewind();
      assertRow(live.world(), [0, 6, 7, "playing", 0], `attempt ${attempt}: rewound`);
    }
  });

  it("changes nothing for a refused action or an unsaveable world", () => {
    const live = session();
    for (const action of ["step", "step", "step", "step", "step", "step"] as const) play(live.agent, action);
    const won = live.world();
    for (const attempt of [live.agent.simulateAction, live.agent.executeAction]) {
      assert.equal(attempt("feint").error, "The hero has left");
    }
    assert.equal(live.world(), won);
    assert.equal(live.events.length, 6);

    const broken = session({ ...start(), state: { units: { hero: { x: 0, hp: NaN } }, phase: "playing" } });
    for (const attempt of [broken.agent.simulateAction, broken.agent.executeAction]) {
      assert.equal(attempt("step").error, "The given world failed: state.units.hero.hp is NaN");
    }
    assert.deepEqual(broken.events, []);
  });
});

describe("search against exhaustive enumeration", () => {
  /** Play one sequence with numbers and the dice table only. Returns the hero's HP on a win, or -1. */
  function outcome(actions: readonly Action[]): number {
    let x = 0, hp = 6, rat = 7, die = 0;
    for (const action of actions) {
      if (x === 3) return -1; // Already won, so a shorter sequence counts instead.
      if (action === "feint") die++;
      else if (x === 1 && rat > 0) rat -= DICE[die++];
      else x++;
      if (x === 1 && rat > 0 && DICE[die++] >= 4) hp -= 2;
    }
    return x === 3 ? hp : -1;
  }

  /** Every sequence of one length, in binary order. */
  const sequences = (length: number) => Array.from({ length: 2 ** length }, (_, code) =>
    Array.from({ length }, (_, i): Action => (code >> i) & 1 ? "feint" : "step"));

  const unhurt = ({ state }: World<Corridor>) => state.phase === "won" && state.units.hero.hp === 6;
  const inputs = [press("step"), press("feint")];

  it("finds a shortest unhurt win that an agent can then play in the live game", () => {
    // The direct route is hit once, as in TRACE. Three feints line up two misses and a kill in two hits.
    assert.equal(outcome(Array.from({ length: 6 }, () => "step")), 4);
    let shortest = 0;
    while (!sequences(shortest).some((actions) => outcome(actions) === 6)) shortest++;
    assert.equal(shortest, 8);

    const live = session();
    const tas = createTASSession(live.world(), update);

    assert.equal(tas.findInput({ goal: unhurt, inputs, maxFrames: shortest - 1 }).status, "not-within-frames",
      "search claims a win that enumeration rules out");
    const result = tas.findInput({ goal: unhurt, inputs, maxFrames: 10 });
    assert.equal(result.status, "found", "search missed a win that enumeration found");
    if (result.status !== "found") return;
    const plan = result.inputs.map((frame) => frame.keysPressed[0] as Action);
    assert.equal(plan.length, shortest, "search found a longer win than enumeration");
    assert.equal(outcome(plan), 6, "the plan does not win unhurt under the hand model");

    assertRow(live.world(), [0, 6, 7, "playing", 0], "after searching");
    for (const action of plan) play(live.agent, action);
    assert.ok(unhurt(live.world()), "the plan failed in the live game");
    const events = live.events.flat();
    assert.equal(events.filter(({ type }) => type === "won").length, 1);
    assert.deepEqual(events.filter((event) => event.type === "damage" && event.target === "hero"), []);
  });

  it("never reports a win as out of reach when a limit cut the search short", () => {
    const tas = createTASSession(start(), update);
    const seen = new Set<string>();
    for (let maxStates = 1; maxStates <= 251; maxStates += 10) {
      const { status } = tas.findInput({ goal: unhurt, inputs, maxFrames: 8, maxStates });
      assert.ok(status !== "not-within-frames", `limit ${maxStates}: reported a reachable win as out of reach`);
      seen.add(status);
    }
    assert.deepEqual([...seen], ["incomplete", "found"]);
  });
});
