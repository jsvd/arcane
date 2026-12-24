import { assert, describe, it } from "../testing/harness.ts";
import { cloneSnapshot, createRng, decodeSnapshot, encodeSnapshot } from "./index.ts";

describe("logical snapshot codec", () => {
  it("preserves RNG state and aliases across independent restores", () => {
    const rng = createRng(42);
    for (let i = 0; i < 7; i++) rng.float();
    const state = rng.snapshot();
    assert.ok([state.s0, state.s1, state.s2, state.s3].some((word) => word < 0));
    const nested = { rng };
    const source = { rng, nested: [nested, nested], state };
    const json = encodeSnapshot(source);
    const first = decodeSnapshot<typeof source>(json);
    const second = decodeSnapshot<typeof source>(json);
    const cloned = cloneSnapshot(source);

    for (const restored of [first, second, cloned]) {
      assert.deepEqual(restored.rng.snapshot(), state);
      assert.equal(restored.rng, restored.nested[0].rng);
      assert.equal(restored.nested[0], restored.nested[1]);
      assert.equal(restored.rng.snapshot(), restored.state);
      assert.notEqual(restored.rng, rng);
    }
    const expected = Array.from({ length: 100 }, () => rng.int(1, 100000));
    for (const restored of [first, second, cloned]) {
      assert.deepEqual(Array.from({ length: 100 }, () => restored.rng.int(1, 100000)), expected);
    }
  });

  it("preserves explicit undefined, negative zero and ordinary tag-shaped data", () => {
    const source = { dt: undefined, position: [-0, undefined], tag: ["rng", ["ref", 0]] };
    const restored = decodeSnapshot<typeof source>(encodeSnapshot(source));
    assert.deepEqual(restored, source);
    assert.ok(Object.hasOwn(restored, "dt"));
    assert.ok(Object.is(restored.position[0], -0));
  });

  it("rejects unsupported values at their logical path", () => {
    for (const value of [Infinity, NaN, () => {}, new Date(), new Map()]) {
      assert.throws(() => encodeSnapshot({ actors: [value] }), /\$\.actors\[0\]/);
    }
    const cyclic: { self?: unknown } = {};
    cyclic.self = cyclic;
    assert.throws(() => encodeSnapshot({ cyclic }), /\$\.cyclic\.self.*cycle/i);
    assert.throws(() => encodeSnapshot({ items: new Array(2) }), /\$\.items\[0\].*sparse/i);
    assert.throws(() => encodeSnapshot({ get value() { throw new Error("invoked"); } }), /\$\.value.*accessor/i);
    assert.throws(() => encodeSnapshot({ [Symbol("field")]: true }), /symbol/i);
    assert.throws(() => encodeSnapshot({ fake: { snapshot() { return createRng(42).snapshot(); } } }), /\$\.fake\.snapshot/);
  });

  it("says where a function in state belongs", () => {
    assert.throws(() => encodeSnapshot({ onClick: () => {} }), /\$\.onClick.*keep functions outside game state/);
  });

  it("rejects custom fields and accessors on RNG handles", () => {
    const rng = createRng(42);
    const withCustomField = Object.assign(rng, { count: 10 });
    assert.throws(() => cloneSnapshot({ rng: withCustomField }), /\$\.rng\.count.*unsupported RNG property/i);
    const otherRng = createRng(42);
    Object.defineProperty(otherRng, "snapshot", { get() { throw new Error("invoked"); } });
    assert.throws(() => cloneSnapshot({ rng: otherRng }), /\$\.rng\.snapshot.*accessor/i);
  });

  it("preserves ordinary constructor and prototype fields and null prototypes", () => {
    const source: { constructor: number; prototype: { label: string } } = Object.assign(
      Object.create(null),
      { constructor: 5, prototype: { label: "hero" } },
    );
    const copied = cloneSnapshot(source);
    assert.equal(Object.getPrototypeOf(copied), null);
    assert.equal(copied.constructor, 5);
    assert.deepEqual(copied.prototype, { label: "hero" });
  });

  it("rejects malformed or unsupported messages", () => {
    function envelope(data: unknown, version = 1): string {
      return JSON.stringify({ format: "arcane.snapshot", version, data });
    }
    assert.throws(() => decodeSnapshot(envelope(null, 2)), /unsupported snapshot version/i);
    assert.throws(() => decodeSnapshot("{"), /invalid JSON/i);
    assert.throws(() => decodeSnapshot(envelope(["unknown"])), /tag/i);
    assert.throws(() => decodeSnapshot(envelope(["ref", 0])), /reference/i);
    assert.throws(() => decodeSnapshot(envelope(["array", [["ref", 0]]])), /\$\[0\].*reference/i);
    assert.throws(() => decodeSnapshot(envelope(["record", [["__proto__", null]]])), /unsafe/i);
    const state = { ...createRng(42).snapshot(), s1: 2147483648 };
    const data = JSON.parse(encodeSnapshot(state)).data;
    assert.throws(() => decodeSnapshot(envelope(["rng", data])), /s1.*signed 32-bit/i);
  });
});
