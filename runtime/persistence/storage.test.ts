import { describe, it, assert } from "../testing/harness.ts";
import { createMemoryStorage } from "./storage.ts";
import { createFileStorage } from "./file-storage.ts";
import { createSaveStore } from "./save.ts";
import type { StorageBackend } from "./types.ts";
import { createNativeHost } from "../host/native.ts";
import type { Physics } from "../host/physics.ts";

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
  it("keeps files in memory on the headless host, for everyone who asks", () => {
    const s = createFileStorage();
    s.write("a", "1");
    s.write("b", "2");
    assert.equal(createFileStorage().read("a"), "1");
    s.remove("a");
    assert.equal(s.read("a"), null);
    assert.deepEqual(s.list(), ["b"]);
    s.remove("b");
  });

  it("refuses the keys that a file on disk cannot have", () => {
    const s = createFileStorage();
    for (const key of ["slot.1", "../x", "my slot", ""]) {
      for (const run of [() => s.write(key, "v"), () => s.read(key), () => s.remove(key)]) {
        let name = "no error";
        try { run(); } catch (error) { name = (error as Error).name; }
        assert.equal(name, "InvalidKeyError", key);
      }
    }
    s.write("día_2-b", "ok");
    s.remove("día_2-b");
  });
});

describe("the save files of the native host", () => {
  /** Run with host ops that behave like the Rust ops in core/src/scripting/save_files.rs. */
  function withOps(files: Map<string, string>, run: (storage: StorageBackend) => void): void {
    const checked = (key: string) => {
      if (!/^[\w-]+$/.test(key)) throw new TypeError(`invalid save key "${key}"`);
      if (key === "locked") throw new Error("cannot reach the disk");
      return key;
    };
    const ops = {
      op_save_file: (key: string, value: string) => { files.set(checked(key), value); },
      op_load_file: (key: string) => files.get(checked(key)) ?? null,
      op_delete_file: (key: string) => { files.delete(checked(key)); },
      op_list_save_files: () => [...files.keys()],
    };
    run(createNativeHost(ops, {} as Physics).storage);
  }

  it("tells a missing file from an empty one", () => {
    withOps(new Map([["empty", ""], ["full", "x"]]), (storage) => {
      assert.equal(storage.read("missing"), null);
      assert.equal(storage.read("empty"), "");
      assert.equal(storage.read("full"), "x");
    });
  });

  it("names a rejected key, and passes on other host errors", () => {
    withOps(new Map(), (storage) => {
      const name = (run: () => unknown) => {
        try { run(); } catch (error) { return (error as Error).name; }
        return "no error";
      };
      for (const run of [() => storage.write("../x", "v"), () => storage.read("../x"), () => storage.remove("../x")]) {
        assert.equal(name(run), "InvalidKeyError");
      }
      assert.equal(name(() => storage.read("locked")), "Error");
      storage.remove("missing");
    });
  });

  it("reports a rejected slot as invalid-key, not as empty or unreadable", () => {
    withOps(new Map(), (storage) => {
      const saves = createSaveStore<number>({ version: 1, storage });
      const loaded = saves.load("my slot");
      assert.equal(!loaded.ok && loaded.reason, "invalid-key");
      const saved = saves.save(1, { slot: "my slot" });
      assert.equal(!saved.ok && saved.reason, "invalid-key");
      assert.throws(() => saves.has("my slot"), /invalid save key/);
    });
  });

  it("keeps an unreadable slot", () => {
    withOps(new Map([["arcane_save_locked", "x"]]), (storage) => {
      const unreadable = { ...storage, read: (): string => { throw new Error("not UTF-8"); } };
      const saves = createSaveStore<number>({ version: 1, storage: unreadable });
      assert.equal(saves.has("locked"), true);
      assert.equal(saves.has("other"), false);
      const saved = saves.save(1, { slot: "locked" });
      assert.equal(!saved.ok && saved.reason, "slot-unreadable");
    });
  });
});
