/**
 * {{PROJECT_NAME}} - Saves
 *
 * The one place that says how the game is saved. The save of a player, `arcane dev` after an edit and
 * the tests all use it. When `State` in rules.ts changes: raise `version`, add a migration that turns
 * the state of before into the new one, and keep the old ones. See docs/saves.md.
 */

import { createWorldSaves } from "@arcane/runtime/persistence";
import { game } from "./game.ts";

export const saves = createWorldSaves(game, {
  version: 1,
  migrations: [],
});
