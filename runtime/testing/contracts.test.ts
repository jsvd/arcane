/**
 * Contracts that hold across subsystems. Expected values are worked out here, not by the engine.
 * Each subsystem's own tests cover it alone. docs/audits/engine-guarantees.md lists the evidence.
 */
import { describe, it, assert } from "./harness.ts";
import { registerAgent } from "../agent/protocol.ts";
import { loadGame, saveGame, _resetSaveSystem } from "../persistence/save.ts";
import { createRng, createStore, decodeSnapshot, encodeSnapshot } from "../state/index.ts";
import type { GameStore, Rng } from "../state/index.ts";
import { createRecording, emptyFrame, replay } from "./replay.ts";
import type { InputFrame } from "./replay.ts";
import { createTASSession } from "./tas.ts";

// --- Fixture: a corridor with the hero at 0, a rat at 2 and stairs at 3 ---

type Unit = { x: number; hp: number };
type Corridor = { rng: Rng; units: { hero: Unit; rat?: Unit }; phase: "playing" | "won" };
type Action = "step" | "feint";

const start = (): Corridor => ({
  rng: createRng(7),
  units: { hero: { x: 0, hp: 6 }, rat: { x: 2, hp: 7 } },
  phase: "playing",
});

/** Step moves or attacks for 1d6. Feint wastes a die. A living rat next to the hero then hits for 2 on 4+. */
function act(s: Corridor, action: Action): Corridor {
  if (s.phase !== "playing") return s;
  const hero = { ...s.units.hero };
  let rat = s.units.rat && { ...s.units.rat };
  if (action === "feint") s.rng.int(1, 6);
  else if (rat && rat.x === hero.x + 1) rat.hp -= s.rng.int(1, 6);
  else hero.x++;
  if (rat && rat.hp <= 0) rat = undefined;
  if (rat && rat.x === hero.x + 1 && s.rng.int(1, 6) >= 4) hero.hp -= 2;
  return { rng: s.rng, units: rat ? { hero, rat } : { hero }, phase: hero.x === 3 ? "won" : "playing" };
}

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
const NOTICES = [
  ["units.rat.hp", 7, 3],
  ["units.hero.hp", 6, 4],
  ["units.rat.hp", 3, 1],
  ["units.rat", { x: 2, hp: 1 }, undefined],
  ["phase", "playing", "won"],
];

/** Check the visible state, and the RNG cursor by the die it would roll next. Avoids the snapshot codec. */
function assertRow(s: Corridor, [x, hp, ratHp, phase, used]: Row, label: string): void {
  const { hero, rat } = s.units;
  assert.deepEqual([hero.x, hero.hp, rat?.hp ?? null, s.phase], [x, hp, ratHp, phase], `${label}: wrong state`);
  assert.equal(createRng(s.rng.snapshot()).int(1, 6), DICE[used], `${label}: wrong next die`);
}

function watch(store: GameStore<Corridor>): unknown[][] {
  const notices: unknown[][] = [];
  for (const pattern of ["units.*.hp", "units.*", "phase"]) {
    store.observe(pattern, (to, from, { path }) => { notices.push([path, from, to]); });
  }
  return notices;
}

const agentFor = (store: GameStore<Corridor>) => registerAgent<Corridor>({
  name: "corridor",
  store,
  actions: {
    step: { description: "Move or attack", handler: (s) => act(s, "step") },
    feint: { description: "Waste a die", handler: (s) => act(s, "feint") },
  },
});

function play(agent: ReturnType<typeof agentFor>, action: Action): void {
  const result = agent.executeAction(action);
  assert.ok(result.ok, result.error);
}

const press = (action: Action) => emptyFrame({ keysPressed: [action] });
const update = (s: Corridor, frame: InputFrame) => act(s, frame.keysPressed[0] as Action);

describe("one hand-calculated trace", () => {
  it("holds for player dispatches", () => {
    const store = createStore(start());
    const notices = watch(store);
    TRACE.forEach((row, i) => {
      const result = store.dispatch([
        { type: "step", path: "root", description: "Step", apply: (s) => act(s, "step") },
      ]);
      assert.ok(result.valid, result.error?.message);
      assertRow(store.getState() as Corridor, row, `turn ${i + 1}`);
    });
    assert.deepEqual(notices, NOTICES, "observers saw a different fight");
  });

  it("holds for agent actions, with both actions previewed before each one", () => {
    const store = createStore(start());
    const notices = watch(store);
    const agent = agentFor(store);
    TRACE.forEach((row, i) => {
      agent.simulateAction("feint");
      assertRow(agent.simulateAction("step").state, row, `preview ${i + 1}`);
      play(agent, "step");
      assertRow(store.getState() as Corridor, row, `turn ${i + 1}`);
    });
    assert.deepEqual(notices, NOTICES, "observers saw a different fight");
  });

  it("holds for a replay and for a frame-stepped session", () => {
    const session = createTASSession(start(), update);
    TRACE.forEach((row, i) => assertRow(session.step(press("step")), row, `frame ${i}`));
    const result = replay(createRecording<Corridor>(TRACE.map(() => press("step"))), update, start(), {
      assertFrame: TRACE.map((row, frame) => ({ frame, check: (s: Corridor) => assertRow(s, row, `replay ${frame}`) })),
    });
    assert.equal(result.error, undefined);
    assert.equal(result.framesPlayed, 6);
  });

  it("holds when every turn is saved, loaded and resumed in a new store", () => {
    _resetSaveSystem();
    let store = createStore(start());
    TRACE.forEach((row, i) => {
      // saveGame alone drops an RNG handle without an error, so save the encoded snapshot.
      saveGame(encodeSnapshot(store.getState()));
      const loaded = loadGame<string>();
      assert.ok(loaded.ok, loaded.error);
      store = createStore<Corridor>({ rng: createRng(0), units: { hero: { x: 9, hp: 9 } }, phase: "won" });
      store.replaceState(decodeSnapshot<Corridor>(loaded.state!));
      play(agentFor(store), "step");
      assertRow(store.getState() as Corridor, row, `turn ${i + 1}`);
    });
    _resetSaveSystem();
  });

  it("repeats after a rewind, with the component index back at the start", () => {
    const store = createStore(start());
    store.enableComponentIndex("units");
    const agent = agentFor(store);
    for (const attempt of [1, 2, 3]) {
      assert.deepEqual([...store.getEntitiesWithComponent("hp")], ["hero", "rat"], `attempt ${attempt}: index`);
      TRACE.forEach((row, i) => {
        play(agent, "step");
        assertRow(store.getState() as Corridor, row, `attempt ${attempt} turn ${i + 1}`);
      });
      assert.deepEqual([...store.getEntitiesWithComponent("hp")], ["hero"], `attempt ${attempt}: index`);
      agent.rewind();
    }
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

  const unhurt = (s: Corridor) => s.phase === "won" && s.units.hero.hp === 6;
  const inputs = [press("step"), press("feint")];

  it("finds a shortest unhurt win that an agent can then play in the live store", () => {
    // The direct route is hit once, as in TRACE. Three feints line up two misses and a kill in two hits.
    assert.equal(outcome(Array.from({ length: 6 }, () => "step")), 4);
    let shortest = 0;
    while (!sequences(shortest).some((actions) => outcome(actions) === 6)) shortest++;
    assert.equal(shortest, 8);

    const store = createStore(start());
    const notices = watch(store);
    const agent = agentFor(store);
    const session = createTASSession(store.getState() as Corridor, update);

    assert.equal(session.findInput({ goal: unhurt, inputs, maxFrames: shortest - 1 }).status, "not-within-frames",
      "search claims a win that enumeration rules out");
    const result = session.findInput({ goal: unhurt, inputs, maxFrames: 10 });
    assert.equal(result.status, "found", "search missed a win that enumeration found");
    if (result.status !== "found") return;
    const plan = result.inputs.map((frame) => frame.keysPressed[0] as Action);
    assert.equal(plan.length, shortest, "search found a longer win than enumeration");
    assert.equal(outcome(plan), 6, "the plan does not win unhurt under the hand model");

    assertRow(store.getState() as Corridor, [0, 6, 7, "playing", 0], "after searching");
    for (const action of plan) play(agent, action);
    assert.ok(unhurt(store.getState() as Corridor), "the plan failed in the live store");
    assert.deepEqual(notices.filter(([path]) => path === "phase"), [["phase", "playing", "won"]]);
    assert.deepEqual(notices.filter(([path]) => path === "units.hero.hp"), []);
  });

  it("never reports a win as out of reach when a limit cut the search short", () => {
    const session = createTASSession(start(), update);
    const seen = new Set<string>();
    for (let maxStates = 1; maxStates <= 151; maxStates += 10) {
      const { status } = session.findInput({ goal: unhurt, inputs, maxFrames: 8, maxStates });
      assert.ok(status !== "not-within-frames", `limit ${maxStates}: reported a reachable win as out of reach`);
      seen.add(status);
    }
    assert.deepEqual([...seen], ["incomplete", "found"]);
  });
});
