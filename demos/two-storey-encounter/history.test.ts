/**
 * What old versions of the encounter left behind, played by the rules of now. The files are never written again.
 * `now` is written by hand: "same", or the first turn that differs. Change it only with a line in README.md that says why.
 * When a building or a rule changes, an old save may need another way to win, but there has to be one.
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
import revision3 from "./history/revision-3.json" with { type: "json" };
import type { Action } from "./routes.ts";
import { openSaves } from "./saves.ts";

type Kept = Readonly<{
  revision: number; saveVersion: number;
  routes: Readonly<Record<string, Readonly<{ recording: string; trace: readonly string[] }>>>;
  saves: readonly Readonly<{ route: string; turns: number; text: string }>[];
}>;

const walk = (surface: string, ...tiles: [gx: number, gy: number][]): Action[] => tiles.map(([gx, gy]) => ({ type: "walk", surface, gx, gy }));
const attack: Action = { type: "attack", target: "guard" };
const toGate: Action[] = [...walk("upper", [4, 1], [4, 2]), ...walk("ground", [4, 3], [4, 4], [3, 4], [2, 4]), { type: "leave" }];
const byTrick: Action[] = [
  ...walk("upper", [4, 0], [4, 1], [4, 2]), ...walk("ground", [4, 3], [3, 3], [3, 2]), { type: "steal" }, ...walk("ground", [3, 3], [3, 4], [2, 4]), { type: "leave" },
];
const head = walk("upper", [4, 0]);
/** The guard has not seen anyone on the old stairs yet, so the hero meets it one tile further on. */
const lateGuard: Action[] = [
  ...walk("stairs.3", [3, 0]), ...head, ...walk("upper", [4, 1]), attack, attack, attack,
  ...walk("upper", [3, 1], [3, 2]), ...walk("ground", [3, 3], [3, 4], [2, 4]), { type: "leave" },
];

/** Revision 3: the stairs are gone from the east wall, so everyone who took them stands before air. */
const NO_STAIRS = (turn: number, worn: string) => `${turn}  hero stairs.1(4,3) 6 ${worn}  guard upper(0,1) 6  key guard  playing -> refused walk: "stairs.1" does not carry the whole tile (4, 3)`;

/** For each old save: the line right after loading, a way to win from there, and the line at the end. Without it, the old game goes on as it did. */
type SavesNow = Readonly<Record<string, readonly [loaded: string, then: readonly Action[], end: string]>>;
const HISTORY: readonly Readonly<{ kept: Kept; now: Readonly<Record<string, string>>; saves?: SavesNow }>[] = [
  {
    kept: revision1,
    now: {
      fight: NO_STAIRS(5, "sword"), trick: NO_STAIRS(5, "sword"), defeat: NO_STAIRS(5, "sword"),
      // Revision 2: the shield goes on the arm, and the sword stays in the hand
      shield: "1  hero ground(0,4) 6 shield  guard upper(0,1) 6  key guard  playing -> 1  hero ground(0,4) 6 sword+shield  guard upper(0,1) 6  key guard  playing",
    },
    saves: {
      "fight 6": [
        "6  hero stairs.2(2,0) 6 sword  guard upper(0,1) 6  key guard  playing", lateGuard,
        "18  hero ground(2,4) 2 sword  guard upper(3,1) 0  key hero  escaped"],
      "fight 11": [
        "11  hero stairs.3(3,0) 2 sword  guard upper(3,1) 2  key guard  playing", [...head, attack, ...toGate],
        "20  hero ground(2,4) 2 sword  guard upper(4,1) 0  key hero  escaped"],
      "shield 12": [
        "12  hero stairs.3(3,0) 4 shield  guard upper(3,1) 4  key guard  playing", [...head, { type: "equip", item: "sword" }, attack, attack, ...toGate],
        "23  hero ground(2,4) 2 sword+shield  guard upper(4,1) 0  key hero  escaped"],
      "trick 10": [
        "10  hero stairs.3(3,0) 6 sword  guard ground(3,1) 6 dazed 7  key guard  playing", byTrick,
        "21  hero ground(2,4) 6 sword  guard ground(3,4) 6  key hero  escaped"],
    },
  },
  {
    kept: revision2,
    now: { fight: NO_STAIRS(5, "sword"), shield: NO_STAIRS(6, "sword+shield"), trick: NO_STAIRS(5, "sword"), defeat: NO_STAIRS(5, "sword") },
    saves: {
      "fight 6": [
        "6  hero stairs.2(2,0) 6 sword  guard upper(0,1) 6  key guard  playing", lateGuard,
        "18  hero ground(2,4) 2 sword  guard upper(3,1) 0  key hero  escaped"],
      "fight 11": [
        "11  hero stairs.3(3,0) 2 sword  guard upper(3,1) 2  key guard  playing", [...head, attack, ...toGate],
        "20  hero ground(2,4) 2 sword  guard upper(4,1) 0  key hero  escaped"],
      "shield 12": [
        "12  hero stairs.3(3,0) 4 sword+shield  guard upper(3,1) 2  key guard  playing", [...head, attack, ...toGate],
        "21  hero ground(2,4) 4 sword+shield  guard upper(4,1) 0  key hero  escaped"],
      "trick 10": [
        "10  hero stairs.3(3,0) 6 sword  guard ground(3,1) 6 dazed 7  key guard  playing", byTrick,
        "21  hero ground(2,4) 6 sword  guard ground(3,4) 6  key hero  escaped"],
    },
  },
  {
    kept: revision3,
    now: { fight: "same", shield: "same", trick: "same", defeat: "same" },
  },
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
  for (const { kept, now, saves } of HISTORY) {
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
        const { recording, trace } = kept.routes[route];
        const [loaded, then, end] = saves?.[`${route} ${turns}`] ?? [trace[turns], actionsOf(recording).slice(turns), trace.at(-1)!];
        // Every invariant is checked in each turn
        const lines = traceOf(then, load(text));
        assert.deepEqual([lines[0], lines.at(-1)], [loaded, end], `${route} from turn ${turns}`);
      }
    });
  }
});
