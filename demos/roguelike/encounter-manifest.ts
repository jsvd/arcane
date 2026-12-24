import { createRecorder, describeGame, step } from "../../runtime/sim/index.ts";
import type { GameManifest, ManifestOptions, Recording } from "../../runtime/sim/index.ts";
import { encounter, routes, statusText } from "./encounter.ts";
import type { Action } from "./encounter.ts";

function record(actions: readonly Action[]): Recording<typeof encounter> {
  const recorder = createRecorder(encounter, { seed: 1 });
  for (const action of actions) recorder.record(step(encounter, recorder.world, [action]));
  return recorder.recording();
}

/** The two routes and what the screen reads, for the manifest and for agents that ask about the rules. */
export function encounterEvidence(): ManifestOptions<typeof encounter> {
  return {
    runs: {
      damage: { recording: record(routes.damage), test: "demos/roguelike/encounter.test.ts" },
      escape: { recording: record(routes.escape), test: "demos/roguelike/encounter.test.ts" },
    },
    views: {
      status: statusText,
      // Drawn directly by encounter-visual.ts, which only runs in a window. So this list is written by hand.
      map: [
        "state.game.dungeon.height", "state.game.dungeon.tiles[*][*]", "state.game.dungeon.width",
        "state.game.entities[*].pos.x", "state.game.entities[*].pos.y",
        "state.game.player.pos.x", "state.game.player.pos.y",
      ],
    },
  };
}

/**
 * What the encounter consists of, and who reads and writes each field on its two routes.
 * encounter.manifest.json is a checked copy. After a change run `node scripts/update-manifest.mjs`.
 */
export function describeEncounter(): GameManifest {
  return describeGame(encounter, encounterEvidence());
}
