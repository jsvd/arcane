import { describe, it, assert } from "../testing/harness.ts";
import { createAutoSave } from "./autosave.ts";
import { createSaveStore } from "./save.ts";

describe("createAutoSave", () => {
  const setup = (interval?: number) => {
    const store = createSaveStore<{ score: number }>({ version: 1 });
    const live = { score: 1 };
    return { store, live, auto: createAutoSave({ store, getState: () => live, interval }) };
  };

  it("saves when the interval has passed, not before, and starts over", () => {
    const { store, auto } = setup(10);
    assert.equal(auto.update(0), undefined);
    assert.equal(auto.update(9), undefined);
    assert.equal(store.has(), false);
    assert.deepEqual(auto.update(1), { ok: true });
    assert.equal(store.has(), true);
    assert.equal(auto.update(9), undefined);
    assert.deepEqual(auto.update(1), { ok: true });
  });

  it("waits 60 seconds by default", () => {
    const { auto } = setup();
    assert.equal(auto.update(59), undefined);
    assert.deepEqual(auto.update(1), { ok: true });
  });

  it("saves the state of that moment with the given options", () => {
    const store = createSaveStore<{ score: number }>({ version: 1 });
    let live = { score: 1 };
    const auto = createAutoSave({ store, getState: () => live, interval: 1, options: { slot: "auto", label: "Autosave" } });
    live = { score: 42 };
    auto.update(1);
    const result = store.load("auto");
    assert.ok(result.ok && result.state.score === 42 && result.metadata.label === "Autosave");
  });

  it("returns a failed save, keeps the last good one and tries again after an interval", () => {
    const { store, live, auto } = setup(10);
    auto.update(10);
    const good = store.readRaw();
    live.score = NaN;
    const failed = auto.update(10);
    assert.equal(failed?.ok === false && failed.reason, "unsupported-state");
    assert.equal(store.readRaw(), good);
    live.score = 3;
    assert.equal(auto.update(9), undefined);
    assert.deepEqual(auto.update(1), { ok: true });
  });

  it("keeps timers independent", () => {
    const a = setup(10), b = setup(10);
    a.auto.update(9);
    assert.equal(b.auto.update(1), undefined);
    assert.deepEqual(a.auto.update(1), { ok: true });
  });
});
