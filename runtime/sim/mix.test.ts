import { assert, describe, it } from "../testing/harness.ts";
import { createTicker, mixPlaces } from "./index.ts";

type Bird = { id: number; x: number; y: number; z: number; frame: number };
const bird = (id: number, x: number, y = 0, z = 0, frame = 0): Bird => ({ id, x, y, z, frame });

describe("mixPlaces", () => {
  it("draws things on the way, by their id and not by their place in the list", () => {
    const before = [bird(1, 0, 100), bird(2, 50, 50)];
    const now = [bird(2, 60, 50, 0, 3), bird(1, 8, 104, 0, 7)];
    assert.deepEqual(mixPlaces(before, now, 0.25), [bird(2, 52.5, 50, 0, 3), bird(1, 2, 101, 0, 7)]);
    assert.deepEqual(mixPlaces(before, now, 0).map(({ x }) => x), [50, 0]);
    assert.deepEqual(mixPlaces(before, now, 1), now);
  });

  it("changes neither list", () => {
    const before = Object.freeze([Object.freeze(bird(1, 0))]), now = Object.freeze([Object.freeze(bird(1, 10))]);
    assert.equal(mixPlaces(before, now, 0.5)[0].x, 5);
    assert.equal(now[0].x, 10);
  });

  it("does not slide who is new, and leaves out who is gone", () => {
    assert.deepEqual(mixPlaces([bird(1, 0), bird(2, 0)], [bird(2, 10), bird(3, 40)], 0.5), [bird(2, 5), bird(3, 40)]);
    assert.deepEqual(mixPlaces<Bird>([], [], 0.5), []);
  });

  it("does not slide who went further than a jump, also slantwise", () => {
    const now = [bird(1, 100), bird(2, 100.5), bird(3, 80, 80)];
    const before = [bird(1, 0), bird(2, 0), bird(3, 0)];
    assert.deepEqual(mixPlaces(before, now, 0.5, { jump: 100 }), [bird(1, 50), bird(2, 100.5), bird(3, 80, 80)]);
  });

  it("mixes more fields when asked, and needs only the places of before", () => {
    const now = [bird(1, 10, 0, 20)];
    assert.equal(mixPlaces([{ id: 1, x: 0, y: 0 }], now, 0.5)[0].z, 20);
    assert.equal(mixPlaces([{ id: 1, x: 0, y: 0, z: 0 }], now, 0.5, { also: ["z"] })[0].z, 10);
  });

  it("refuses two things with one id", () => {
    assert.throws(() => mixPlaces([bird(7, 0), bird(7, 5)], [bird(7, 5)], 0.5), /Two things have the id 7/);
  });
});

describe("a ticker for rules without defineGame", () => {
  it("runs at its rate and gives each press to one tick", () => {
    const ticker = createTicker({ tickRate: 50, actions: ["jump", "strike"] });
    const seen: ("jump" | "strike")[][] = [];
    const frame = (ticks: number) => ticker.advance(ticks / 50, (once) => seen.push(once));
    ticker.queue("jump");
    assert.equal(frame(0.5), 0);
    assert.equal(frame(2), 2);
    assert.deepEqual(seen, [["jump"], []]);
    assert.ok(Math.abs(ticker.fraction - 0.5) < 1e-9);
    // @ts-expect-error A name that the rules do not have
    ticker.queue("jmp");
    // @ts-expect-error Nothing can wait where no name was given
    createTicker({ tickRate: 60 }).queue("jump");
  });

  it("refuses a rate that is none", () => {
    for (const tickRate of [0, -60, NaN, Infinity, undefined as unknown as number]) {
      assert.throws(() => createTicker({ tickRate }), /tickRate must be a number of ticks per second, such as 60, not /);
    }
  });
});
