/**
 * More games of the scripted players than `levels.test.ts` has time for. A minute, and no part of the tests of the repository:
 *
 *   node --test demos/museum-cat/src/players.long.ts
 */
import { assert, describe, it } from "../../../runtime/testing/index.ts";
import { PLAYERS } from "./measure.ts";

describe("the rooms", () => {
  it("are kind to a newcomer, who sees everything half a second late", () => {
    for (const id of ["first-vase", "lights-out", "two-guards"]) {
      const games = PLAYERS.newcomer(id, [1, 2, 3]), caught = games.reduce((sum, one) => sum + one.caught, 0);
      assert.ok(games.every(({ won }) => won) && caught <= 3, `${id}: ${games.filter(({ won }) => won).length} of 3, caught ${caught} times`);
    }
  });

  it("let somebody through who has never seen them, but looks where the light falls", () => {
    for (const id of ["first-vase", "shelves"]) assert.ok(PLAYERS.watchful(id, [1])[0].won, id);
  });
});
