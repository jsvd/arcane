import { describe, it, assert } from "../../runtime/testing/harness.ts";
import { parseManifest } from "../../runtime/sim/index.ts";
import { describeEncounter } from "./encounter-manifest.ts";
import checkedCopy from "./encounter.manifest.json" with { type: "json" };

const json = JSON.stringify(checkedCopy);
const manifest = parseManifest(json);
const pathOf = (path: string) => manifest.paths.find((entry) => entry.path === path)!;
const by = (entries: readonly { by: string }[]) => entries.map((entry) => entry.by);
const placeIn = (path: string, reader: string) => pathOf(path).readers.find((entry) => entry.by === reader)!.at;

describe("Encounter manifest", () => {
  it("is current, with the same text in Node and embedded V8", () => {
    assert.ok(JSON.stringify(describeEncounter()) === json,
      "encounter.manifest.json is out of date. Run node scripts/update-manifest.mjs and review the diff");
  });

  it("links the skeleton's health to the attack, the screen, the sword and the test", () => {
    const hp = pathOf("state.game.entities[*].hp");
    // The combat action, seen on the route that fights.
    assert.deepEqual(hp.writers, [{ by: "action:move", basis: "observed", runs: ["damage"] }]);
    // The screen. It is seen, because the manifest calls the function that makes the text.
    const screen = hp.readers.find((reader) => reader.by === "view:status")!;
    assert.deepEqual([screen.basis, screen.runs], ["observed", ["damage", "escape"]]);
    // The equipment modifier: the attack reads the weapon in `attackOf`, and drawing the sword changes it.
    const weapon = pathOf("state.equipment");
    assert.ok(by(weapon.readers).includes("action:move"));
    assert.deepEqual(by(weapon.writers), ["action:equip"]);
    assert.match(placeIn("state.equipment", "action:move")!, /^demos\/roguelike\/encounter\.ts:\d+$/);
    // The test that plays the run in which the health changed.
    assert.deepEqual(manifest.runs.filter(({ id }) => hp.writers[0].runs.includes(id)).map(({ test }) => test), ["demos/roguelike/encounter.test.ts"]);
  });

  it("links the hero's health to the enemies and the screen", () => {
    const hp = pathOf("state.game.player.hp");
    assert.deepEqual(by(hp.writers), ["system:enemies"]);
    assert.ok(by(hp.readers).includes("view:status"));
  });

  it("does not claim more than the runs showed", () => {
    // The hero can die, but not on these routes.
    assert.deepEqual(by(pathOf("state.game.phase").writers), ["action:move"]);
    const unknown = Object.fromEntries(manifest.unknown.map(({ about, reason }) => [about, reason]));
    assert.match(unknown["game:roguelike-encounter"], /only seen in the listed runs/);
    // Only modules ask for these
    assert.match(unknown["event:hurt"], /No rule was found to emit it/);
    assert.equal(pathOf("state.game.player.pos.x").readers.find((reader) => reader.by === "view:map")!.basis, "declared");
  });

  it("is made without a renderer, a window or a frame", () => {
    const { process } = globalThis as { process?: any };
    // Embedded V8 cannot list its modules. `arcane test` has no renderer to load anyway.
    if (!process?.getBuiltinModule) return;
    const script = `
      import { registerHooks } from "node:module";
      const urls = [];
      registerHooks({ resolve(name, context, next) { const found = next(name, context); urls.push(found.url); return found; } });
      const { describeEncounter } = await import(process.argv[1]);
      describeEncounter();
      console.log(JSON.stringify({ urls, frame: typeof globalThis.__frameCallback }));`;
    const { spawnSync } = process.getBuiltinModule("node:child_process");
    const file = (import.meta as unknown as { url: string }).url.replace(".test.ts", ".ts");
    const { stdout, stderr } = spawnSync(process.execPath, ["--input-type=module", "-e", script, file], { encoding: "utf8" });
    assert.ok(stdout, stderr);
    const { urls, frame } = JSON.parse(stdout) as { urls: string[]; frame: string };
    assert.equal(frame, "undefined");
    const modules = new Set(urls.map((url) => /\/runtime\/(\w+)\//.exec(url)?.[1]).filter(Boolean));
    assert.deepEqual([...modules].sort(), ["sim", "state"]);
  });
});
