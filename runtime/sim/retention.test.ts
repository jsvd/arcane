import { describe, it, assert } from "../testing/harness.ts";
import { registerAgent } from "../agent/protocol.ts";
import { createTASSession } from "../testing/tas.ts";
import { createRecorder, decodeRecording, defineGame, describeGame, encodeRecording, replay, step } from "./index.ts";
import type { Recorder, RecorderOptions, Recording, StepResult } from "./index.ts";

/** Tick t adds t, so after n ticks the total is n(n+1)/2, and every action tells which tick it is from. */
const sums = defineGame({
  id: "sums",
  revision: 1,
  setup: () => ({ total: 0, luck: 0 }),
  actions: { add: { description: "Add a number", args: { n: "int" }, run: (s, { n }) => ({ ...s, total: s.total + n }) } },
  systems: [{ id: "luck", run: (s, { rng }) => ({ ...s, luck: rng.int(1, 100) }) }],
});
type Sums = typeof sums;
const total = (ticks: number) => ticks * (ticks + 1) / 2;
const start = { seed: 3 };

function play(recorder: Recorder<Sums>, to: number, look?: () => void): void {
  while (recorder.world.tick < to) {
    recorder.record(step(sums, recorder.world, [{ type: "add", n: recorder.world.tick + 1 }]));
    look?.();
  }
}
function recorded(ticks: number, options?: RecorderOptions): Recorder<Sums> {
  const recorder = createRecorder(sums, start, options);
  play(recorder, ticks);
  return recorder;
}
/** The ticks a recording holds, read from its actions. */
const held = ({ ticks }: Recording<Sums>) => ticks.map(([{ n }]) => n);
const range = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i);

describe("a bounded recorder", () => {
  it("holds the last ticks in order, says which are missing, and still replays", () => {
    const recorder = recorded(1_000, { keep: 100 });
    const recording = decodeRecording<Sums>(encodeRecording(recorder.recording()));
    const { first } = recorder;
    assert.ok(first <= 900 && first >= 880, `first is ${first}`);
    assert.deepEqual(held(recording), range(first + 1, 1_000));
    assert.deepEqual(recording.missing, { from: 1, to: first });
    assert.equal("world" in recording.start && recording.start.world.state.total, total(first));
    const { world, checked, divergence } = replay(sums, recording);
    assert.equal(divergence, null);
    assert.equal(checked, 1_000 - first + 1);
    assert.deepEqual(world, recorder.world);
    assert.throws(() => replay(sums, recording, { to: first - 1 }),
      new RegExp(`Cannot stop at tick ${first - 1}. This recording covers ticks ${first} to 1000. Ticks 1 to ${first} were dropped`));
  });

  it("never holds fewer ticks than asked for, and never many more", () => {
    for (const [keep, checkpointEvery, most] of [[1, , 2], [7, , 8], [50, , 55], [50, 1, 55], [50, 4, 55], [20, 30, 50]] as const) {
      const recorder = createRecorder(sums, start, { keep, checkpointEvery });
      play(recorder, 400, () => {
        const { tick } = recorder.world;
        const count = tick - recorder.first;
        assert.ok(count >= Math.min(tick, keep) && count <= most, `keep ${keep}: ${count} at tick ${tick}`);
      });
      const recording = recorder.recording();
      assert.deepEqual(held(recording), range(recorder.first + 1, 400));
      assert.equal(replay(sums, recording).divergence, null);
      assert.deepEqual(recording.checkpoints?.map(({ tick }) => tick),
        checkpointEvery && range(recorder.first, 400).filter((tick) => tick % checkpointEvery === 0));
    }
  });

  it("drops nothing from a recording that is short enough", () => {
    const recorder = recorded(100, { keep: 100 });
    assert.equal(recorder.first, 0);
    assert.equal(recorder.recording().missing, undefined);
    assert.deepEqual(recorder.recording().start, start);
  });

  it("is the default, at 36,000 ticks, and only \"all\" keeps a longer run whole", () => {
    const recorder = recorded(40_000, { hashes: false });
    assert.equal(recorder.first, 3_600);
    assert.deepEqual(recorder.recording().missing, { from: 1, to: 3_600 });
    const all = recorded(40_000, { hashes: false, keep: "all" });
    assert.equal(all.first, 0);
    assert.equal(all.recording().missing, undefined);
    assert.equal(all.recording().ticks.length, 40_000);
    assert.deepEqual(all.world, recorder.world);
  });

  it("refuses a bound that is not a number of ticks", () => {
    for (const keep of [0, -1, 1.5, NaN, Infinity]) {
      assert.throws(() => createRecorder(sums, start, { keep }), /keep must be "all" or a whole number of ticks from 1/);
    }
  });

  it("counts missing ticks from where it started", () => {
    const loaded = createRecorder(sums, { world: recorded(500).world }, { keep: 10 });
    play(loaded, 510);
    assert.deepEqual([loaded.first, loaded.recording().missing], [500, undefined]);
    play(loaded, 600);
    assert.deepEqual(loaded.recording().missing, { from: 501, to: loaded.first });
  });

  it("starts from this world when it is cleared, and says so", () => {
    for (const keep of ["all", 100] as const) {
      const recorder = recorded(50, { keep });
      recorder.clear();
      assert.deepEqual([recorder.first, recorder.recording().ticks.length], [50, 0]);
      assert.deepEqual(recorder.recording().missing, { from: 1, to: 50 });
      play(recorder, 60);
      assert.deepEqual(held(recorder.recording()), range(51, 60));
      assert.equal(replay(sums, recorder.recording()).world.state.total, total(60));
    }
    const fresh = recorded(0);
    fresh.clear();
    assert.equal(fresh.recording().missing, undefined);
  });
});

describe("dropping ticks", () => {
  it("does not disturb agents, held worlds, held recordings or a query that uses them", () => {
    const recorder = createRecorder(sums, start, { keep: 20 });
    let world = recorder.world;
    const commit = (result: StepResult<Sums>) => {
      world = result.world;
      recorder.record(result);
    };
    const agent = registerAgent({ game: sums, world: () => world, commit });
    const add = (to: number) => {
      while (world.tick < to) assert.ok(agent.executeAction("add", JSON.stringify({ n: world.tick + 1 })).ok);
    };
    add(15);
    const branch = world;
    const view = recorder.recording();
    const text = encodeRecording(view);
    // Every tick of the view is dropped while a manifest plays it.
    const manifest = describeGame(sums, {
      runs: { view: { recording: view } },
      views: { late: (s) => (add(world.tick + 20), s.total) },
    });
    assert.deepEqual(manifest.paths.find(({ path }) => path === "state.total")?.writers,
      [{ by: "action:add", basis: "observed", runs: ["view"] }]);
    assert.ok(recorder.first > 300);
    assert.equal(world.state.total, total(world.tick));
    assert.equal(encodeRecording(view), text);

    // Going back to a world that somebody kept still works. Most of the way to it is gone.
    recorder.rewind(branch);
    assert.equal(recorder.world, branch);
    assert.deepEqual([recorder.first, recorder.recording().missing, held(recorder.recording())], [14, { from: 1, to: 14 }, [15]]);
    play(recorder, 100);
    assert.deepEqual(held(recorder.recording()), range(recorder.first + 1, 100));
    assert.deepEqual(recorder.world, recorded(100, { keep: "all" }).world);
    agent.rewind();
    assert.deepEqual([recorder.first, recorder.recording()], [0, recorded(0).recording()]);
  });

  it("changes no result, whatever the bound", () => {
    const worlds = ([1, 10, 400, "all"] as const).map((keep) => recorded(400, { keep }).world);
    for (const world of worlds) assert.deepEqual(world, worlds[0]);
  });

  it("is told by a manifest that plays what is left", () => {
    const partial = describeGame(sums, { runs: { late: { recording: recorded(50, { keep: 10 }).recording() } } });
    assert.deepEqual(partial.unknown.filter(({ about }) => about === "run:late"),
      [{ about: "run:late", reason: "Its recording lacks ticks 1 to 40, so what the rules did there was not seen" }]);
  });
});

describe("a caller of recording()", () => {
  it("cannot change what the recorder holds", () => {
    const recorder = recorded(5);
    const text = encodeRecording(recorder.recording());
    const view = recorder.recording() as any;
    view.ticks.reverse();
    view.hashes.length = 0;
    assert.throws(() => view.ticks[0].push({ type: "add", n: 9 }), /not extensible/);
    assert.throws(() => { view.start.seed = 9; }, /read only/);
    assert.equal(encodeRecording(recorder.recording()), text);
  });

  it("cannot change it through a step result either", () => {
    const recorder = recorded(0);
    const result = step(sums, recorder.world, [{ type: "add", n: 1 }]);
    recorder.record(result);
    (result.applied as unknown[]).push({ type: "add", n: 9 });
    assert.deepEqual(recorder.recording().ticks, [[{ type: "add", n: 1 }]]);
  });
});

describe("missing ticks in a file", () => {
  const recording = recorded(50, { keep: 10 }).recording();
  const refused = (edit: object) => () => replay(sums, { ...recording, ...edit } as Recording<Sums>);

  it("must fit the start", () => {
    assert.equal(recording.missing?.to, 40);
    assert.throws(refused({ missing: { from: 1, to: 39 } }), /"missing" must end at tick 40, where the recording starts/);
    assert.throws(refused({ missing: { from: 41, to: 40 } }), /"missing" must be a range of ticks/);
    assert.throws(refused({ missing: { from: 1, to: 0 }, start }), /"missing" must be a range of ticks/);
    assert.throws(refused({ missing: 40 }), /"missing" must be a range of ticks/);
  });
});

describe("a session", () => {
  it("keeps everything unless told otherwise", () => {
    const ticks = range(1, 37_000 + 3_600).map((n) => [{ type: "add", n } as const]);
    const session = createTASSession(sums, start, { hashes: false });
    session.play(ticks);
    assert.equal(session.recording().ticks.length, ticks.length);
    const short = createTASSession(sums, start, { keep: 10 });
    short.play(ticks.slice(0, 50));
    assert.deepEqual(short.recording().missing, { from: 1, to: 40 });
  });
});
