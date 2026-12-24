import { describe, it, assert } from "../testing/harness.ts";
import { createTicker, createWorld, defineGame, step } from "./index.ts";
import type { ActionOf, World } from "./index.ts";

type State = { x: number; speed: number; jumps: number[]; dust: number };

/** A runner whose result depends on when each action lands, and on random draws. */
const runner = defineGame({
  id: "runner",
  revision: 1,
  tickRate: 60,
  setup: (): State => ({ x: 0, speed: 0, jumps: [], dust: 0 }),
  actions: {
    push: {
      description: "Speed up",
      args: { by: "number" },
      run: (s, { by }) => ({ ...s, speed: s.speed + by }),
    },
    jump: { description: "Jump here", run: (s) => ({ ...s, jumps: [...s.jumps, s.x] }) },
  },
  systems: [{ id: "run", run: (s, ctx) => ({ ...s, x: s.x + s.speed / 60, speed: s.speed * 0.98, dust: ctx.rng.float() }) }],
});
type Action = ActionOf<typeof runner>;

const count = (ticker: ReturnType<typeof createTicker<typeof runner>>, frames: number[]) =>
  frames.map((dt) => ticker.advance(dt, () => {}));
const near = (actual: number, expected: number) =>
  assert.ok(Math.abs(actual - expected) < 1e-9, `${actual} is not ${expected}`);

describe("createTicker", () => {
  it("runs one tick per due 1/60 s and keeps the rest", () => {
    const ticker = createTicker(runner);
    assert.deepEqual(count(ticker, [1 / 60, 1 / 60, 1 / 30]), [1, 1, 2]);
    assert.equal(ticker.fraction, 0);
    // At 240 Hz a tick is due every fourth frame.
    assert.deepEqual(count(ticker, [1 / 240, 1 / 240, 1 / 240]), [0, 0, 0]);
    near(ticker.fraction, 0.75);
    assert.deepEqual(count(ticker, [1 / 240, 1 / 240]), [1, 0]);
    near(ticker.fraction, 0.25);
    assert.deepEqual(count(ticker, [0]), [0]);
  });

  it("limits the ticks of one frame and drops the time it did not run", () => {
    const ticker = createTicker(runner, { maxCatchUp: 3 });
    // 10.5 ticks are due. Three run, seven are dropped and half a tick stays.
    assert.deepEqual(count(ticker, [10.5 / 60, 0, 0.25 / 60]), [3, 0, 0]);
    near(ticker.fraction, 0.75);
    assert.equal(createTicker(runner).advance(100, () => {}), 5);
  });

  it("stops while paused and does not make up the time", () => {
    const ticker = createTicker(runner);
    count(ticker, [0.5 / 60]);
    ticker.pause();
    assert.equal(ticker.paused, true);
    assert.deepEqual(count(ticker, [1, 1, 1]), [0, 0, 0]);
    near(ticker.fraction, 0.5);
    ticker.resume();
    assert.equal(ticker.paused, false);
    assert.deepEqual(count(ticker, [0.5 / 60, 1 / 60]), [1, 1]);
  });

  it("pauses in the middle of a frame that has more ticks to run", () => {
    const ticker = createTicker(runner);
    let ran = 0;
    assert.equal(ticker.advance(4 / 60, () => { if (++ran === 2) ticker.pause(); }), 2);
    ticker.resume();
    assert.deepEqual(count(ticker, [0, 1 / 60]), [0, 1]);
  });

  it("gives a queued action to exactly one tick", () => {
    const ticker = createTicker(runner);
    const seen: Action[][] = [];
    const frame = (ticks: number) => ticker.advance(ticks / 60, (once) => seen.push(once));
    ticker.queue({ type: "jump" });
    frame(0.25); // No tick is due, so the press waits.
    ticker.queue({ type: "push", by: 1 });
    assert.deepEqual(seen, []);
    frame(2.75);
    assert.deepEqual(seen, [[{ type: "jump" }, { type: "push", by: 1 }], [], []]);
    ticker.pause();
    ticker.queue({ type: "jump" });
    ticker.resume();
    frame(1);
    assert.deepEqual(seen[3], []);
  });

  it("explains a missing rate and bad numbers", () => {
    const chess = defineGame({ id: "chess", revision: 1, turnBased: true, setup: () => ({}), actions: {} });
    assert.throws(() => createTicker(chess), /Game "chess" has no tickRate/);
    assert.throws(() => createTicker(runner, { maxCatchUp: 0 }), /maxCatchUp must be a whole number from 1, not 0/);
    for (const dt of [NaN, -1, Infinity]) assert.throws(() => createTicker(runner).advance(dt, () => {}), /dt must be/);
  });
});

describe("the same actions in the same ticks", () => {
  /** A script by tick. Tick 40 has two actions at once, and tick 41 has them the other way round. */
  const script = new Map<number, Action[]>([
    [3, [{ type: "push", by: 120 }]],
    [40, [{ type: "push", by: 30 }, { type: "jump" }]],
    [41, [{ type: "jump" }, { type: "push", by: 7.5 }]],
    [150, [{ type: "push", by: -20 }]],
  ]);
  const TICKS = 200;

  function direct(): World<State> {
    let world = createWorld(runner, { seed: 9 });
    while (world.tick < TICKS) world = step(runner, world, script.get(world.tick) ?? []).world;
    return world;
  }

  /** Play with frames of the given lengths. Counts the ticks in each frame. */
  function framed(dts: readonly number[], pauses: readonly number[] = []) {
    const ticker = createTicker(runner);
    const perFrame = new Set<number>();
    let world = createWorld(runner, { seed: 9 });
    for (let frame = 0; world.tick < TICKS; frame++) {
      if (pauses.includes(frame)) {
        ticker.pause();
        for (let i = 0; i < 50; i++) ticker.advance(0.1, () => { throw new Error("ran while paused"); });
        ticker.resume();
      }
      perFrame.add(ticker.advance(dts[frame % dts.length], () => {
        if (world.tick < TICKS) world = step(runner, world, script.get(world.tick) ?? []).world;
      }));
    }
    return { world, perFrame: [...perFrame].sort() };
  }

  it("give the same world at any frame rate, with stalls and with pauses", () => {
    const expected = direct();
    assert.equal(expected.state.jumps.length, 2);
    assert.ok(expected.state.jumps[1] > expected.state.jumps[0]);
    // The second list says which batches the frames must have produced, so a cadence cannot be vacuous.
    const cadences: [string, number[], number[]][] = [
      ["60 Hz", [1 / 60], [1]],
      ["30 Hz", [1 / 30], [2]],
      ["240 Hz", [1 / 240], [0, 1]],
      ["uneven", [0.004, 0.021, 0.0333, 0.0101], [0, 1, 2]],
      ["stalls", [1 / 60, 3, 1 / 60], [1, 5]],
    ];
    for (const [name, dts, batches] of cadences) {
      const { world, perFrame } = framed(dts);
      assert.deepEqual(world, expected, name);
      assert.deepEqual(perFrame, batches, name);
      assert.deepEqual(framed(dts, [2, 3, 20]).world, expected, `${name}, paused`);
    }
  });
});
