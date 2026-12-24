import { describe, it, assert } from "../testing/harness.ts";
import { createMemoryStorage, createFileStorage } from "./storage.ts";

describe("createMemoryStorage", () => {
  it("write then read returns same value", () => {
    const s = createMemoryStorage();
    s.write("key1", "value1");
    assert.equal(s.read("key1"), "value1");
  });

  it("read missing key returns null", () => {
    const s = createMemoryStorage();
    assert.equal(s.read("nonexistent"), null);
  });

  it("overwrite updates value", () => {
    const s = createMemoryStorage();
    s.write("k", "v1");
    s.write("k", "v2");
    assert.equal(s.read("k"), "v2");
  });

  it("remove makes read return null", () => {
    const s = createMemoryStorage();
    s.write("k", "v");
    s.remove("k");
    assert.equal(s.read("k"), null);
  });

  it("list returns all keys", () => {
    const s = createMemoryStorage();
    s.write("a", "1");
    s.write("b", "2");
    s.write("c", "3");
    const keys = s.list();
    assert.equal(keys.length, 3);
    assert.ok(keys.includes("a"));
    assert.ok(keys.includes("b"));
    assert.ok(keys.includes("c"));
  });

  it("list is empty initially", () => {
    const s = createMemoryStorage();
    assert.deepEqual(s.list(), []);
  });

  it("remove non-existent key does not throw", () => {
    const s = createMemoryStorage();
    s.remove("nope");
  });

  it("independent instances do not share state", () => {
    const s1 = createMemoryStorage();
    const s2 = createMemoryStorage();
    s1.write("key", "from-s1");
    assert.equal(s2.read("key"), null);
  });
});

describe("createFileStorage", () => {
  it("falls back to memory in headless", () => {
    const s = createFileStorage();
    s.write("test", "hello");
    assert.equal(s.read("test"), "hello");
  });

  it("all operations work in headless fallback", () => {
    const s = createFileStorage();
    s.write("a", "1");
    s.write("b", "2");
    assert.equal(s.read("a"), "1");
    s.remove("a");
    assert.equal(s.read("a"), null);
    const keys = s.list();
    assert.equal(keys.length, 1);
    assert.ok(keys.includes("b"));
  });
});

describe("createFileStorage with host ops", () => {
  /** Run with host ops backed by a map, returning what the Rust ops return. */
  function withOps(files: Map<string, string>, run: (storage: ReturnType<typeof createFileStorage>) => void): void {
    const g = globalThis as { Deno?: unknown };
    const original = g.Deno;
    g.Deno = { core: { ops: {
      op_save_file: (key: string, value: string) => /^[\w-]+$/.test(key) && !!files.set(key, value),
      op_load_file: (key: string) => files.get(key) ?? "",
      op_delete_file: (key: string) => key !== "locked" && files.delete(key),
      op_list_save_files: () => [...files.keys()],
    } } };
    try {
      run(createFileStorage());
    } finally {
      g.Deno = original;
    }
  }

  it("tells a missing file from an empty one", () => {
    withOps(new Map([["empty", ""], ["full", "x"]]), (storage) => {
      assert.equal(storage.read("missing"), null);
      assert.equal(storage.read("empty"), "");
      assert.equal(storage.read("full"), "x");
    });
  });

  it("throws when the host refuses to write or delete", () => {
    withOps(new Map([["locked", "x"]]), (storage) => {
      assert.throws(() => storage.write("my slot", "x"), /cannot write "my slot"/);
      assert.throws(() => storage.remove("locked"), /cannot delete "locked"/);
      storage.remove("missing");
      storage.write("slot", "y");
      assert.equal(storage.read("slot"), "y");
    });
  });
});
