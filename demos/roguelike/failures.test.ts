// Every saved failure in failures/ is played again. Add a new file to FILES: embedded V8 cannot list a folder.
import { describe, it, assert } from "../../runtime/testing/harness.ts";
import { decodeFailure, replayFailure } from "../../runtime/testing/failure.ts";
import encounterHp from "./failures/encounter-skeleton-hp.json" with { type: "json" };
import heroHp from "./failures/generated-hero-hp.json" with { type: "json" };
import sharedSpawn from "./failures/generated-shared-spawn.json" with { type: "json" };

const FILES = {
  "encounter-skeleton-hp.json": encounterHp,
  "generated-hero-hp.json": heroHp,
  "generated-shared-spawn.json": sharedSpawn,
};

describe("Saved failures", () => {
  for (const [file, saved] of Object.entries(FILES)) {
    const failure = decodeFailure(JSON.stringify(saved));
    it(`${file} expects "${failure.expect}"`, async () => {
      const game = (await import(`../../${failure.game.module}`))[failure.game.export];
      replayFailure(game, failure);
    });
  }

  // The issue's trace, as written. The file must hold this run and not one that drifted.
  it("keeps the trace of issue #22 for dungeon seed 1", () => {
    const { start, original } = decodeFailure(JSON.stringify(heroHp));
    assert.deepEqual(start, { seed: 1, options: { dungeon: 1 } });
    assert.deepEqual(
      original.steps.map((actions) => (actions as { direction: string }[]).map(({ direction }) => direction).join()),
      ["down", "down", "down", "down", "right", "down", "down", "down", "wait", "down", "wait", "wait"],
    );
    assert.equal(original.reason, "Hero has -1 HP");
  });

  // Embedded V8 has no file system, so only Node can compare the folder with the list.
  if (!("__reportTest" in globalThis)) {
    it("lists every file in failures/", async () => {
      const node: string = "node:fs";
      const { readdirSync } = await import(node);
      // Tests run from the repository root.
      assert.deepEqual(readdirSync("demos/roguelike/failures").sort(), Object.keys(FILES).sort());
    });
  }
});
