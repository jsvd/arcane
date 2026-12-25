/**
 * The whole night in the window, with real keys and every frame drawn: all rooms, one after the other, and the last page.
 * Half a minute, and no part of the tests of the repository, which play three of the rooms like this and all on the rules:
 *
 *   node --test demos/museum-cat/src/night.long.ts
 */
import { assert, describe, it } from "../../../runtime/testing/index.ts";
import { createKeys } from "./keys.ts";
import { LEVEL_IDS } from "./level.ts";
import { WAYS } from "./pilot.ts";
import { currentProgress, currentShell, startLevel } from "./visual.ts";

const { state, pilot, texts, tap, waitFor } = createKeys();

describe("every level, played with real keys", () => {
  for (const id of LEVEL_IDS) {
    it(`${id} can be won`, () => {
      startLevel(id);
      WAYS[id][0](pilot);
      assert.equal(state().phase, "won");
      assert.equal(state().tries, 0);
      assert.ok(state().vases.every(({ phase }) => phase === "broken"));
      waitFor("won");
      assert.ok(currentProgress().unseen.includes(id));
      tap("Space");
      const next = LEVEL_IDS[LEVEL_IDS.indexOf(id) + 1];
      if (next) assert.equal(state().level, next);
      else assert.equal(currentShell().page, "end", "all rooms are won, and the last one leads to the end");
    });
  }

  it("ends with everybody together, and a night that can begin again", () => {
    assert.ok(texts().includes("Good morning"));
    tap("ArrowDown"); tap("Enter");
    assert.equal(currentShell().page, "title");
  });
});
