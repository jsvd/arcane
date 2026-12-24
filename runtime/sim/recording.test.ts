import { describe, it, assert } from "../testing/harness.ts";
import { registerAgent } from "../agent/protocol.ts";
import { host } from "../host/index.ts";
import {
  createBody, createPhysicsWorld, destroyPhysicsWorld, getBodyState, raycast, stepPhysics,
} from "../physics/index.ts";
import { getCamera, getDeltaTime, getViewportSize, isKeyDown, isTextureLoaded } from "../rendering/index.ts";
import { createRng } from "../state/rng.ts";
import { decodeSnapshot, encodeSnapshot } from "../state/snapshot-codec.ts";
import { _hashWorld, _worldDifference } from "./compare.ts";
import {
  cos, createRecorder, createWorld, decodeRecording, defineGame, encodeRecording, replay, sin, step,
} from "./index.ts";
import type { ActionOf, Recorder, Recording, StepResult, World } from "./index.ts";

type State = { room: string; gold: number; torches: { lit: boolean; left: number }[]; luck: number };
type Options = { room: string; torches: number };

/** One tick burns the lit torches. `sell` and `find` in one tick do not give the same in both orders. */
const cave = defineGame({
  id: "cave",
  revision: 3,
  tickRate: 30,
  setup: (rng, { room, torches }: Options): State => ({
    room, gold: rng.int(1, 6), torches: Array.from({ length: torches }, () => ({ lit: false, left: 3 })), luck: 0,
  }),
  actions: {
    light: {
      description: "Light a torch",
      args: { torch: "int" },
      available: (s, { torch }) => (s.torches[torch]?.left ?? 0) > 0 || "That torch is used up",
      run: (s, { torch }) => ({ ...s, torches: s.torches.map((t, i) => (i === torch ? { ...t, lit: true } : t)) }),
    },
    find: { description: "Find 10 gold", run: (s) => ({ ...s, gold: s.gold + 10 }) },
    double: { description: "Double the gold", run: (s) => ({ ...s, gold: s.gold * 2 }) },
  },
  systems: [{
    id: "burn",
    run: (s, ctx) => ({
      ...s,
      luck: ctx.rng.int(1, 100),
      torches: s.torches.map((t) => (t.lit ? { lit: t.left > 1, left: t.left - 1 } : t)),
    }),
  }],
});
type Cave = typeof cave;
type Action = ActionOf<Cave>;

const start = { seed: 7, options: { room: "well", torches: 2 } };
/** First 1d6 for seed 7, from DICE in testing/contracts.test.ts, computed outside the engine. */
const FIRST_GOLD = 2;
const [light0, light1]: Action[] = [{ type: "light", torch: 0 }, { type: "light", torch: 1 }];
const [find, double]: Action[] = [{ type: "find" }, { type: "double" }];
const run: Action[][] = [[light0], [find, double], [], [double, find], [light1], []];

function record(ticks: readonly Action[][], options?: Parameters<typeof createRecorder>[2]): Recorder<Cave> {
  const recorder = createRecorder(cave, start, options);
  for (const actions of ticks) recorder.record(step(cave, recorder.world, actions));
  return recorder;
}

/** The cave with one rule changed and nobody raising the revision. */
const changed = (system: (s: State, ctx: { rng: { float(): number } }) => State): Cave => ({
  ...cave,
  systems: [...cave.systems!, { id: "later", after: ["burn"], run: system }],
} as Cave);

function failure(attempt: () => unknown): string {
  try {
    attempt();
  } catch (error) {
    return (error as Error).message;
  }
  throw new Error("It did not fail");
}

describe("createWorld options", () => {
  it("reach setup, and the same options give the same world", () => {
    const world = createWorld(cave, start);
    assert.equal(world.state.room, "well");
    assert.equal(world.state.gold, FIRST_GOLD);
    assert.deepEqual(createWorld(cave, { seed: 7, options: { room: "well", torches: 2 } }), world);
  });

  it("must be plain data, and cannot change after the start", () => {
    assert.throws(() => createWorld(cave, { seed: 7, options: { room: "well", torches: NaN } }), /options\.torches is NaN/);
    const options = { room: "well", torches: 1 };
    createWorld(cave, { seed: 7, options });
    assert.throws(() => { options.torches = 2; }, /read only/);
  });
});

describe("a recording", () => {
  it("replays from its text alone, with every tick checked", () => {
    const recorder = record(run);
    const recording = decodeRecording<Cave>(encodeRecording(recorder.recording()));
    assert.deepEqual([recording.game, recording.revision, recording.tickRate], ["cave", 3, 30]);
    assert.deepEqual(recording.start, start);
    assert.deepEqual(recording.ticks, run);
    const { world, checked, divergence } = replay(cave, recording);
    assert.equal(divergence, null);
    assert.equal(checked, 7);
    assert.deepEqual(world, recorder.world);
    // 2, then (2 + 10) * 2 = 24, then 24 * 2 + 10 = 58.
    assert.equal(world.state.gold, 58);
    assert.deepEqual(world.state.torches, [{ lit: false, left: 0 }, { lit: true, left: 1 }]);
  });

  it("keeps the order of actions in one tick", () => {
    const gold = (actions: Action[]) => {
      const { world, divergence } = replay(cave, record([actions]).recording());
      assert.equal(divergence, null);
      return world.state.gold;
    };
    assert.equal(gold([find, double]), 24);
    assert.equal(gold([double, find]), 14);
  });

  it("leaves out refused actions and the turns that did not happen", () => {
    const bad = { type: "light", torch: 9 } as const;
    const recorder = record([[bad, find], [bad], [{ type: "light", torch: NaN }, double]]);
    assert.deepEqual(recorder.recording().ticks, [[find], [], [double]]);
    assert.equal(replay(cave, recorder.recording()).divergence, null);

    const { tickRate: _, ...rest } = cave;
    const turns = { ...rest, turnBased: true } as Cave;
    const recorded = createRecorder(turns, start);
    for (const actions of [[find], [bad], [], [double]]) recorded.record(step(turns, recorded.world, actions));
    assert.deepEqual(recorded.recording().ticks, [[find], [double]]);
    assert.equal(replay(turns, recorded.recording()).world.tick, 2);
  });

  it("may be empty", () => {
    const { world, checked, divergence } = replay(cave, record([]).recording());
    assert.deepEqual([world.tick, checked, divergence], [0, 1, null]);
  });

  it("may start from a loaded save", () => {
    const saved = encodeSnapshot(record(run.slice(0, 3)).world);
    const recorder = createRecorder(cave, { world: decodeSnapshot<World<State>>(saved) }, { checkpointEvery: 2 });
    for (const actions of run.slice(3)) recorder.record(step(cave, recorder.world, actions));
    const recording = decodeRecording<Cave>(encodeRecording(recorder.recording()));
    assert.deepEqual(recording.checkpoints?.map(({ tick }) => tick), [4, 6]);
    const { world, divergence } = replay(cave, recording);
    assert.equal(divergence, null);
    assert.deepEqual(world, record(run).world);
  });

  it("shares what checkpoints have in common", () => {
    const room = "x".repeat(10_000);
    const recorder = createRecorder(cave, { seed: 1, options: { room, torches: 200 } }, { checkpointEvery: 1 });
    const size = () => encodeRecording(recorder.recording()).length;
    recorder.record(step(cave, recorder.world, []));
    const before = size();
    for (let i = 0; i < 10; i++) recorder.record(step(cave, recorder.world, []));
    // Ten more worlds. Each repeats the room text but only points at the 200 torches.
    assert.ok(size() - before < 10 * (room.length + 200 * 16), `${size() - before}`);
    assert.equal(replay(cave, decodeRecording<Cave>(encodeRecording(recorder.recording()))).divergence, null);
  });
});

describe("createRecorder", () => {
  it("records what a game commits, from keys and from an agent, and starts over on a rewind", () => {
    const recorder = createRecorder(cave, start);
    let world = recorder.world;
    const commit = (result: StepResult<Cave>) => {
      world = result.world;
      recorder.record(result);
    };
    const agent = registerAgent({ game: cave, world: () => world, commit });
    commit(step(cave, world, [find]));
    assert.ok(agent.executeAction("light", '{"torch":1}').ok);
    assert.deepEqual(recorder.recording().ticks, [[find], [light1]]);
    assert.deepEqual(replay(cave, recorder.recording()).world, world);
    agent.rewind();
    commit(step(cave, world, [double]));
    assert.deepEqual(recorder.recording().ticks, [[double]]);
  });

  it("keeps branches apart when it goes back, also to one that was left", () => {
    const base = createRecorder(cave, start, { checkpointEvery: 1 });
    const play = (...actions: Action[]) => {
      base.record(step(cave, base.world, actions));
      return base.world;
    };
    const one = play(find);
    const two = play(find);
    base.rewind(one);
    play(double);
    play(double);
    assert.deepEqual(base.recording().ticks, [[find], [double], [double]]);
    base.rewind(two);
    assert.deepEqual(base.recording().ticks, [[find], [find]]);
    assert.deepEqual(base.recording().checkpoints?.map(({ tick }) => tick), [0, 1, 2]);
    const { world, divergence } = replay(cave, base.recording());
    assert.equal(divergence, null);
    assert.deepEqual(world, two);
  });

  it("refuses a step or a world that does not belong to the run", () => {
    const recorder = record([[find], [find]]);
    const other = record(run).world;
    assert.throws(() => recorder.record(step(cave, other, [])), /at tick 2, but this step ended at tick 7. Call rewind/);
    assert.throws(() => recorder.rewind(other), /The world at tick 6 is not in this recording/);
    assert.throws(() => createRecorder(cave, start, { checkpointEvery: 0 }), /checkpointEvery must be/);
  });

  it("does not depend on later changes to the actions it was given", () => {
    const action = { type: "light", torch: 0 } as { type: "light"; torch: number };
    const recorder = record([[action]]);
    action.torch = 1;
    assert.deepEqual(recorder.recording().ticks, [[light0]]);
  });
});

describe("replay reports", () => {
  // Gold passes 24 in tick 4. From then on, this game loses a piece per tick.
  const leaky = changed((s) => (s.gold > 24 ? { ...s, gold: s.gold - 1 } : s));

  it("the first tick that differs, with the field, both values and the actions", () => {
    const { world, checked, divergence } = replay(leaky, record(run, { checkpointEvery: 1 }).recording());
    assert.deepEqual(divergence, {
      tick: 4,
      lastMatch: 3,
      actions: [double, find],
      difference: { path: "state.gold", expected: 58, actual: 57 },
      message: "Tick 4: state.gold is 57, but the recording has 58. " +
        'Actions of this tick: [{"type":"double"},{"type":"find"}]',
    });
    assert.equal(checked, 5);
    assert.equal(world.state.gold, 57);
  });

  it("the same tick from hashes alone, and how to see the field", () => {
    const { divergence } = replay(leaky, record(run).recording());
    assert.deepEqual([divergence?.tick, divergence?.lastMatch, divergence?.difference], [4, 3, null]);
    assert.match(divergence!.message, /^Tick 4: the world differs.*Record with checkpointEvery: 1.*"double"/);
  });

  it("that the cause may be earlier when ticks in between were not checked", () => {
    const recording = record(run, { hashes: false, checkpointEvery: 3 }).recording();
    assert.equal(recording.hashes, undefined);
    const { divergence } = replay(leaky, recording);
    assert.deepEqual([divergence?.tick, divergence?.lastMatch], [6, 3]);
    assert.match(divergence!.message, /cannot check tick 5, so the cause may be earlier/);
  });

  it("nothing checked when the recording has nothing to compare with", () => {
    const { checked, divergence } = replay(leaky, record(run, { hashes: false }).recording());
    assert.deepEqual([checked, divergence], [0, null]);
  });

  it("a start that differs as tick 0", () => {
    const rich = { ...cave, setup: (...args: Parameters<Cave["setup"]>) => ({ ...cave.setup(...args), luck: 1 }) } as Cave;
    const { divergence } = replay(rich, record(run, { checkpointEvery: 1 }).recording());
    assert.equal(divergence?.message, "Tick 0: state.luck is 1, but the recording has 0. Actions of this tick: []");
  });

  it("a random draw that nothing else shows", () => {
    // The extra draw comes last, so the state of tick 1 is right and only the cursor has moved on.
    const wasteful = changed((s, { rng }) => (rng.float(), s));
    const { divergence } = replay(wasteful, record(run, { checkpointEvery: 1 }).recording());
    assert.match(divergence!.message, /^Tick 1: rng\.s0 is/);
  });

  it("an action that the rules now refuse, even without hashes", () => {
    const wet = { ...cave, actions: { ...cave.actions, light: { ...cave.actions.light, available: () => "It is wet" } } } as Cave;
    const { divergence } = replay(wet, record(run, { hashes: false }).recording());
    assert.deepEqual([divergence?.tick, divergence?.actions], [1, [light0]]);
    assert.match(divergence!.message, /^Tick 1: \{"type":"light","torch":0\} was refused: It is wet/);
  });

  it("the likely cause when only the last digits differ", () => {
    const { checkpoints, ...rest } = record([[]], { hashes: false, checkpointEvery: 1 }).recording();
    const [first, second] = checkpoints!;
    const nudged = { ...second, state: { ...second.state, luck: second.state.luck * (1 + 2 ** -52) } };
    const { divergence } = replay(cave, { ...rest, checkpoints: [first, nudged] });
    assert.match(divergence!.message, /^Tick 1: state\.luck is .*Only the last digits differ.*Math\.sin.*use sin and cos/);
  });

  it("a rule that depends on something outside the world", () => {
    let calls = 0;
    const impure = changed((s) => ({ ...s, luck: s.luck + ++calls }));
    const recorder = createRecorder(impure, start, { checkpointEvery: 1 });
    recorder.record(step(impure, recorder.world, []));
    assert.equal(replay(impure, recorder.recording()).divergence?.difference?.path, "state.luck");
  });
});

describe("replay refuses", () => {
  const recording = record(run).recording();
  const replayed = (game: Partial<Cave>, edit: Partial<Recording<Cave>> = {}) =>
    failure(() => replay({ ...cave, ...game } as Cave, { ...recording, ...edit } as Recording<Cave>));

  it("another game, revision or rate, and says which", () => {
    assert.equal(replayed({ id: "mine" }), 'This recording is from "cave" revision 3, not from "mine"');
    assert.match(replayed({ revision: 4 }),
      /"cave" revision 3, but the game is at revision 4.*Replay it with revision 3, or record again/);
    assert.match(replayed({ tickRate: 60 }), /at tickRate 30, but the game now has tickRate 60/);
  });

  it("a tick outside the recording instead of passing", () => {
    assert.equal(replay(cave, recording, { to: 2 }).world.state.gold, 24);
    assert.equal(replay(cave, recording, { to: 0 }).world.tick, 0);
    for (const to of [99, -1, 1.5]) {
      assert.throws(() => replay(cave, recording, { to }), /Cannot stop at tick .*covers ticks 0 to 6/);
    }
  });

  it("damaged data, with the place", () => {
    assert.match(replayed({}, { version: 2 as 1 }), /"version" is 2. This engine reads version 1/);
    assert.match(replayed({}, { hashes: recording.hashes!.slice(1) }), /"hashes" must have 7 entries/);
    assert.match(replayed({}, { ticks: [[find], [{} as Action]] }), /ticks\[1\] must be a list of actions/);
    assert.match(replayed({}, { start: { seed: NaN } as unknown as typeof start }), /start\.seed must be a number/);
    assert.match(replayed({}, { checkpoints: [record([...run, []]).world] }), /checkpoints\[0\] is at tick 7.*ticks 0 to 6/);
    assert.throws(() => decodeRecording(encodeSnapshot({ frames: [] })), /"format" must be "arcane\.recording"/);
    assert.throws(() => decodeRecording("{"), /invalid JSON/);
  });

  it("to hide a rule that throws, and names the tick", () => {
    const broken = changed((s) => { if (s.gold > 20) throw new Error("no such room"); return s; });
    assert.equal(failure(() => replay(broken, recording)), 'Tick 2: System "later" failed: no such room');
  });

  it("a tick without actions in a turn-based game", () => {
    const { tickRate: _, ...rest } = cave;
    const { tickRate: __, hashes: ___, ...plain } = recording;
    assert.throws(() => replay({ ...rest, turnBased: true } as Cave, plain), /tick 3 has no actions/);
  });
});

describe("comparing worlds", () => {
  const world = (state: unknown, seed = 1): World<unknown> => ({ tick: 0, rng: createRng(seed).snapshot(), state });
  const base = { a: 1, list: [{ hp: 1 }, { hp: 2 }], "two words": true as boolean | undefined };

  it("finds the first field that differs and gives different hashes", () => {
    const cases: [unknown, string][] = [
      [{ ...base, a: 2 }, "state.a"],
      [{ ...base, a: "1" }, "state.a"],
      [{ ...base, list: [{ hp: 1 }, { hp: 3 }] }, "state.list[1].hp"],
      [{ ...base, list: [{ hp: 1 }] }, "state.list.length"],
      [{ ...base, list: { 0: { hp: 1 }, 1: { hp: 2 } } }, "state.list"],
      [{ ...base, "two words": false }, 'state["two words"]'],
      [{ ...base, extra: null }, "state.extra"],
    ];
    for (const [state, path] of cases) {
      assert.equal(_worldDifference(world(base), world(state))?.path, path);
      assert.notEqual(_hashWorld(world(state)), _hashWorld(world(base)), path);
    }
    assert.match(_worldDifference(world(base), world(base, 2))!.path, /^rng\./);
    assert.notEqual(_hashWorld(world(base, 2)), _hashWorld(world(base)));
    // A rule can tell these apart: 1 / 0 and 1 / -0 differ.
    assert.deepEqual(_worldDifference(world(0), world(-0)), { path: "state", expected: 0, actual: -0 });
    assert.notEqual(_hashWorld(world(0)), _hashWorld(world(-0)));
  });

  it("ignores key order, sharing and fields that are undefined", () => {
    const pos = { x: 1, y: 2 };
    for (const [a, b] of [
      [{ x: 1, y: 2 }, { y: 2, x: 1 }],
      [{ from: pos, to: pos }, { from: { ...pos }, to: { ...pos } }],
      [{ x: 1, target: undefined }, { x: 1 }],
    ]) {
      assert.equal(_worldDifference(world(a), world(b)), null);
      assert.equal(_hashWorld(world(a)), _hashWorld(world(b)));
    }
  });

  it("does not reuse the hash of something that could still change", () => {
    const inner = { hp: 1 };
    const state = Object.freeze({ inner });
    const before = _hashWorld(world(state));
    inner.hp = 2;
    assert.notEqual(_hashWorld(world(state)), before);
  });

  it("keeps the hash of a fixed world, in every host", () => {
    // Computed by a Python transcription of the hash. Recordings contain these, so a change needs a
    // new version of the format.
    const fixed = world({ hp: 10, x: -0.1, name: "Zoë", tiles: [0, 1, null, true], at: { x: 1e300 } }, 42);
    assert.equal(_hashWorld(fixed), "114f73c2f31c7a");
  });
});

describe("sin and cos", () => {
  it("are right to about the last digit", () => {
    // Computed with 300 bits by mpmath, then rounded.
    const table = [
      [0, 0, 1],
      [0.5, 0.479425538604203, 0.8775825618903728],
      [1, 0.8414709848078965, 0.5403023058681398],
      [-2.5, -0.5984721441039565, -0.8011436155469337],
      [Math.PI / 2, 1, 6.123233995736766e-17],
      [Math.PI, 1.2246467991473532e-16, -1],
      [Math.PI * 2, -2.4492935982947064e-16, 1],
      [100, -0.5063656411097588, 0.8623188722876839],
      [-12345.678, 0.7040813137533816, 0.7101193587160628],
      [1e6, -0.34999350217129294, 0.9367521275331447],
    ];
    for (const [x, sine, cosine] of table) {
      for (const [name, actual, expected] of [["sin", sin(x), sine], ["cos", cos(x), cosine]] as const) {
        assert.ok(Math.abs(actual - expected) <= 2 ** -51 * Math.abs(expected), `${name}(${x}) is ${actual}, not ${expected}`);
      }
    }
  });
});

describe("rules cannot reach outside the world", () => {
  const using = (run: () => unknown) => defineGame({
    id: "outside", revision: 1, setup: () => ({ x: 0 }), actions: {},
    systems: [{ id: "peek", run: (s) => { run(); return s; } }],
  });
  const message = (run: () => unknown) => {
    const game = using(run);
    return failure(() => step(game, createWorld(game, { seed: 1 }), []));
  };

  it("native physics is refused, with what to do instead", () => {
    const calls: [string, () => unknown][] = [
      ["createBody", () => createBody({ type: "dynamic", shape: { type: "circle", radius: 1 }, x: 0, y: 0 })],
      ["stepPhysics", () => stepPhysics(1 / 60)],
      ["getBodyState", () => getBodyState(0)],
      ["raycast", () => raycast(0, 0, 1, 0)],
    ];
    for (const [name, call] of calls) {
      assert.match(message(call), new RegExp(
        `^System "peek" failed: ${name}\\(\\) cannot be used in a rule\\. Native physics keeps its bodies outside the world, ` +
        "so saves and recordings miss them\\. Keep positions in the state and use aabbOverlap"));
      // Outside the rules the host answers again, also after a step that threw.
      if (host.physics) {
        createPhysicsWorld();
        call();
        destroyPhysicsWorld();
      } else assert.match(failure(call), /^There is no physics in Node/);
    }
  });

  it("so are the clock, input, camera, window size and GPU resources", () => {
    const calls: [string, () => unknown][] = [
      ["getDeltaTime", getDeltaTime],
      ["isKeyDown", () => isKeyDown("a")],
      ["getCamera", getCamera],
      ["getViewportSize", getViewportSize],
      ["isTextureLoaded", () => isTextureLoaded("hero.png")],
    ];
    for (const [name, call] of calls) {
      assert.match(message(call), new RegExp(`${name}\\(\\) cannot be used in a rule\\. Its answer depends on the machine.*` +
        "pass the value in, as an action or a start option"));
      call();
    }
  });

  it("setup and available are rules too", () => {
    const sized = defineGame({ id: "sized", revision: 1, setup: () => getViewportSize(), actions: {} });
    assert.match(failure(() => createWorld(sized, { seed: 1 })), /getViewportSize\(\) cannot be used in a rule/);
    const eager = defineGame({
      id: "eager", revision: 1, setup: () => ({}),
      actions: { go: { description: "Go", available: () => isKeyDown("a") || "Hold A", run: (s) => s } },
    });
    assert.match(failure(() => step(eager, createWorld(eager, { seed: 1 }), [{ type: "go" }])), /isKeyDown\(\) cannot be used/);
    getViewportSize();
  });
});
