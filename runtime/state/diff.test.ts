import { describe, it, assert } from "../testing/harness.ts";
import { computeDiff } from "./diff.ts";
import { createRng } from "./rng.ts";

describe("computeDiff", () => {
  it("detects simple value changes", () => {
    const before = { x: 1, y: 2 };
    const after = { x: 1, y: 3 };
    const diff = computeDiff(before, after);
    assert.equal(diff.entries.length, 1);
    assert.equal(diff.entries[0].path, "y");
    assert.equal(diff.entries[0].from, 2);
    assert.equal(diff.entries[0].to, 3);
  });

  it("detects nested changes", () => {
    const before = { a: { b: 1 } };
    const after = { a: { b: 2 } };
    const diff = computeDiff(before, after);
    assert.equal(diff.entries.length, 1);
    assert.equal(diff.entries[0].path, "a.b");
  });

  it("detects added keys", () => {
    const before = { x: 1 } as any;
    const after = { x: 1, y: 2 };
    const diff = computeDiff(before, after);
    const yEntry = diff.entries.find((e) => e.path === "y");
    assert.notEqual(yEntry, undefined);
    assert.equal(yEntry!.from, undefined);
    assert.equal(yEntry!.to, 2);
  });

  it("detects removed keys", () => {
    const before = { x: 1, y: 2 };
    const after = { x: 1 } as any;
    const diff = computeDiff(before, after);
    const yEntry = diff.entries.find((e) => e.path === "y");
    assert.notEqual(yEntry, undefined);
    assert.equal(yEntry!.from, 2);
    assert.equal(yEntry!.to, undefined);
  });

  it("detects array changes", () => {
    const before = { items: ["a", "b"] };
    const after = { items: ["a", "c"] };
    const diff = computeDiff(before, after);
    const entry = diff.entries.find((e) => e.path === "items.1");
    assert.notEqual(entry, undefined);
    assert.equal(entry!.from, "b");
    assert.equal(entry!.to, "c");
  });

  it("returns empty diff for identical objects", () => {
    const obj = { a: 1, b: { c: 2 } };
    const diff = computeDiff(obj, obj);
    assert.equal(diff.entries.length, 0);
  });

  it("compares RNG handles by their cursor and reports them at their path", () => {
    const before = { rng: createRng(7) };
    const same = { rng: createRng(7) };
    assert.deepEqual(computeDiff(before, same).entries, []);
    same.rng.float();
    assert.deepEqual(computeDiff(before, same).entries.map((entry) => entry.path), ["rng"]);
  });
});
