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
import revision4 from "./history/revision-4.json" with { type: "json" };
import { routes } from "./routes.ts";
import type { Action } from "./routes.ts";
import { openSaves } from "./saves.ts";

type Kept = Readonly<{
  revision: number; saveVersion: number;
  routes: Readonly<Record<string, Readonly<{ recording: string; trace: readonly string[] }>>>;
  saves: readonly Readonly<{ route: string; turns: number; text: string }>[];
}>;

const walk = (surface: string, ...tiles: [gx: number, gy: number][]): Action[] => tiles.map(([gx, gy]) => ({ type: "walk", surface, gx, gy }));
const attack: Action = { type: "attack", target: "guard" };
const swat: Action = { type: "attack", target: "bat" };
const head = walk("upper", [4, 0]);
const home: Action[] = [...walk("ground", [3, 3], [3, 4], [2, 4]), { type: "leave" }];
/** Over the key at (4, 1) and through the hole at (3, 3), before the bat is there. */
const past = [...walk("upper", [4, 1], [3, 1], [3, 2]), ...home];
/** The same with the bat killed at (4, 2), and through the hole at (4, 3). */
const through: Action[] = [...walk("upper", [4, 1]), { type: "wait" }, swat, ...walk("upper", [4, 2]), ...walk("ground", [4, 3], [4, 4], [3, 4], [2, 4]), { type: "leave" }];
/** The guard has not seen anyone on the old stairs yet, so the hero meets it one tile further on. */
const lateGuard = [...walk("stairs.3", [3, 0]), ...head, ...walk("upper", [4, 1]), attack, attack, attack, ...walk("upper", [3, 1], [3, 2]), ...home];
/** From the new stairs and with the bat, the way to the dazed guard is one turn too long. So it has to be fought. */
const tooLate = [
  ...head, ...walk("upper", [4, 1]), swat, ...walk("upper", [4, 2]), ...walk("ground", [4, 3], [3, 3], [3, 2]), attack, attack, attack, ...walk("ground", [3, 1], [3, 2]), ...home,
];

/** Revision 3: the stairs are gone from the east wall, so everyone who took them stands before air. */
const NO_STAIRS = (turn: number, worn: string) => `${turn}  hero stairs.1(4,3) 6 ${worn}  guard upper(0,1) 6  key guard  playing -> refused walk: "stairs.1" does not carry the whole tile (4, 3)`;

/** For each old save: the line right after loading, a way to win from there, and the line at the end. Without it, the old game goes on as it did. */
type SavesNow = Readonly<Record<string, readonly [loaded: string, then: readonly Action[], end: string]>>;
/** The saves of revisions 1 and 2 differ only in what the hero wears. */
const OLD_BUILDING: SavesNow = {
  "fight 6": [
    "6  hero stairs.2(2,0) 6 sword  guard upper(0,1) 6  key guard  playing  bat upper(4,4)", lateGuard,
    "18  hero ground(2,4) 1 sword  guard upper(3,1) 0  key hero  escaped  bat upper(4,4)"],
  "fight 11": [
    "11  hero stairs.3(3,0) 2 sword  guard upper(3,1) 2  key guard  playing  bat upper(4,4)", [...head, attack, ...past],
    "20  hero ground(2,4) 1 sword  guard upper(4,1) 0  key hero  escaped  bat upper(4,4)"],
  "trick 10": [
    "10  hero stairs.3(3,0) 6 sword  guard ground(3,1) 6 dazed 7  key guard  playing  bat upper(4,4)", tooLate,
    "26  hero ground(2,4) 2 sword  guard ground(3,1) 0  key hero  escaped  bat dead"],
};
/** Revision 4: the bat has come to the dead guard and stands before the way out. */
const BAT_IN_THE_WAY = (turn: number, hero: string) =>
  `${turn}  hero upper(4,1) ${hero}  guard upper(4,1) 0  key hero  playing -> refused walk: "bat" is in the way`;

const HISTORY: readonly Readonly<{ kept: Kept; now: Readonly<Record<string, string>>; saves?: SavesNow }>[] = [
  {
    kept: revision1,
    now: {
      fight: NO_STAIRS(5, "sword"), trick: NO_STAIRS(5, "sword"), defeat: NO_STAIRS(5, "sword"),
      // Revision 2: the shield goes on the arm, and the sword stays in the hand
      shield: "1  hero ground(0,4) 6 shield  guard upper(0,1) 6  key guard  playing -> 1  hero ground(0,4) 6 sword+shield  guard upper(0,1) 6  key guard  playing  bat upper(4,4)",
    },
    saves: {
      ...OLD_BUILDING,
      "shield 12": [
        "12  hero stairs.3(3,0) 4 shield  guard upper(3,1) 4  key guard  playing  bat upper(4,4)", [...head, { type: "equip", item: "sword" }, attack, attack, ...past],
        "23  hero ground(2,4) 2 sword+shield  guard upper(4,1) 0  key hero  escaped  bat upper(4,4)"],
    },
  },
  {
    kept: revision2,
    now: { fight: NO_STAIRS(5, "sword"), shield: NO_STAIRS(6, "sword+shield"), trick: NO_STAIRS(5, "sword"), defeat: NO_STAIRS(5, "sword") },
    saves: {
      ...OLD_BUILDING,
      "shield 12": [
        "12  hero stairs.3(3,0) 4 sword+shield  guard upper(3,1) 2  key guard  playing  bat upper(4,4)", [...head, attack, ...past],
        "21  hero ground(2,4) 4 sword+shield  guard upper(4,1) 0  key hero  escaped  bat upper(4,4)"],
    },
  },
  {
    kept: revision3,
    now: {
      fight: BAT_IN_THE_WAY(12, "2 sword"), shield: BAT_IN_THE_WAY(13, "4 sword+shield"), defeat: "same",
      // The bat bites a hero without a shield who waits upstairs for the guard to fall
      trick: "27  hero upper(2,2) 6 sword  guard ground(3,1) 6 dazed 6  key guard  playing -> 27  hero upper(2,2) 5 sword  guard ground(3,1) 6 dazed 6  key guard  playing  bat upper(2,3) rests 4",
    },
    saves: {
      "fight 6": [
        "6  hero stairs.2(2,0) 6 sword  guard upper(2,1) 6  key guard  playing  bat upper(4,4)", routes.fight.slice(6),
        "19  hero ground(2,4) 2 sword  guard upper(4,1) 0  key hero  escaped  bat dead"],
      "fight 11": [
        "11  hero upper(4,0) 2 sword  guard upper(4,1) 0  key upper(4,1)  playing  bat upper(4,4)", through,
        "20  hero ground(2,4) 2 sword  guard upper(4,1) 0  key hero  escaped  bat dead"],
      "shield 12": [
        "12  hero upper(4,0) 4 sword+shield  guard upper(4,1) 0  key upper(4,1)  playing  bat upper(4,4)", through,
        "21  hero ground(2,4) 4 sword+shield  guard upper(4,1) 0  key hero  escaped  bat dead"],
      "trick 28": [
        "28  hero upper(3,2) 6 sword  guard ground(3,1) 6 dazed 5  key guard  playing  bat upper(4,4)", [...walk("ground", [3, 3], [3, 2]), { type: "steal" }, ...home],
        "35  hero ground(2,4) 6 sword  guard ground(3,2) 6  key hero  escaped  bat upper(4,4)"],
    },
  },
  { kept: revision4, now: { fight: "same", shield: "same", trick: "same", defeat: "same" } },
];

const actionsOf = (recording: string) => (decodeRecording(recording).ticks as readonly (readonly Action[])[]).map(([action]) => action);
/** "same", or the first line that differs, with the old and the new one. What later revisions added at the end of a line does not count. */
function compare(before: readonly string[], after: readonly string[]): string {
  const at = before.findIndex((line, i) => line !== after[i] && !after[i]?.startsWith(`${line}  `));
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
