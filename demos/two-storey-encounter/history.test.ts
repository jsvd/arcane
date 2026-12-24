/**
 * What old versions of the encounter left behind, played by the rules of now. The files are never written again.
 * `now` is written by hand: "same", or the first turn that differs. Change it only with a line in README.md that says why.
 */
import { describe, it, assert } from "../../runtime/testing/harness.ts";
import { createMemoryStorage } from "../../runtime/persistence/index.ts";
import { decodeRecording, replay } from "../../runtime/sim/index.ts";
import type { Recording, World } from "../../runtime/sim/index.ts";
import { encounter } from "./encounter.ts";
import type { Encounter } from "./encounter.ts";
import { traceOf } from "./evidence.ts";
import revision1 from "./history/revision-1.json" with { type: "json" };
import revision2 from "./history/revision-2.json" with { type: "json" };
import type { Action } from "./routes.ts";
import { openSaves } from "./saves.ts";

type Kept = Readonly<{
  revision: number; saveVersion: number;
  routes: Readonly<Record<string, Readonly<{ recording: string; trace: readonly string[] }>>>;
  saves: readonly Readonly<{ route: string; turns: number; text: string }>[];
}>;

const HISTORY: readonly Readonly<{ kept: Kept; now: Readonly<Record<string, string>> }>[] = [
  {
    kept: revision1,
    now: {
      fight: "same", trick: "same", defeat: "same",
      // Revision 2: the shield goes on the arm, and the sword stays in the hand
      shield: "1  hero ground(0,4) 6 shield  guard upper(0,1) 6  key guard  playing -> 1  hero ground(0,4) 6 sword+shield  guard upper(0,1) 6  key guard  playing",
    },
  },
  { kept: revision2, now: { fight: "same", shield: "same", trick: "same", defeat: "same" } },
];

const actionsOf = (recording: string) => (decodeRecording(recording).ticks as readonly (readonly Action[])[]).map(([action]) => action);
/** "same", or the first line that differs, with the old and the new one. */
function compare(before: readonly string[], after: readonly string[]): string {
  const at = before.findIndex((line, i) => line !== after[i]);
  return at < 0 ? "same" : `${before[at]} -> ${after[at]}`;
}
function load(text: string): World<Encounter> {
  const storage = createMemoryStorage();
  storage.write("gatehouse_default", text);
  const loaded = openSaves(storage).load();
  if (!loaded.ok) throw new Error(loaded.message);
  return loaded.state;
}

describe("the history of the gatehouse", () => {
  for (const { kept, now } of HISTORY) {
    for (const [name, { recording, trace }] of Object.entries(kept.routes)) {
      it(`plays "${name}" of revision ${kept.revision} as README.md says`, () => {
        assert.equal(compare(trace, traceOf(actionsOf(recording))), now[name]);
        const old = decodeRecording(recording) as Recording<typeof encounter>;
        if (kept.revision === encounter.revision) assert.equal(replay(encounter, old).divergence, null);
        else assert.throws(() => replay(encounter, old), new RegExp(`revision ${kept.revision}`));
      });
    }

    it(`goes on from the saves of revision ${kept.revision}`, () => {
      for (const { route, turns, text } of kept.saves) {
        // The rest of the old game from there, with every invariant checked. An old hero wears what it wore
        const { recording, trace } = kept.routes[route];
        assert.equal(compare(trace.slice(turns), traceOf(actionsOf(recording).slice(turns), load(text))), "same", `${route} from turn ${turns}`);
      }
    });
  }
});
