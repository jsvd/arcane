import { describe, it, assert } from "./harness.ts";
import { checked, createWorld, defineGame, step } from "../sim/index.ts";
import { createFailure, decodeFailure, encodeFailure, replayFailure, updateFailure } from "./failure.ts";
import type { Failure } from "./failure.ts";
import { checkReachableStates } from "./explore.ts";
import { checkExample, checkRandomPlay } from "./random-play.ts";
import type { VerificationReport } from "./report.ts";

type Tank = { water: number; open: boolean };
type Rules = {
  revision?: number;
  limit?: number;
  invariant?: number;
  start?: number;
  pour?: (tank: Tank) => Tank;
  code?: boolean;
  when?: (tank: Tank) => boolean;
  without?: "open";
};

/** The tank holds 2. Pouring goes past that, which is the defect. `limit` is where a fix stops it. */
function tank({ revision = 1, limit = 9, invariant = 1, start = 0, pour, code = true, when, without }: Rules = {}) {
  const fill = pour ?? ((s: Tank): Tank => ({ ...s, water: Math.min(limit, s.water + 1) }));
  const actions = {
    pour: { description: "Pour one unit", run: fill },
    open: { description: "Open the lid", run: (s: Tank): Tank => ({ ...s, open: true }) },
  };
  if (without) delete (actions as Partial<typeof actions>)[without];
  return defineGame({
    id: "tank",
    revision,
    turnBased: true,
    setup: (): Tank => ({ water: start, open: false }),
    actions,
    invariants: [{
      id: "fits",
      revision: invariant,
      description: "The water fits",
      ...(when ? { when } : {}),
      state({ water, open }) {
        const reason = `${water} units${open ? " with the lid open" : ""}`;
        return water <= 2 || (code ? { code: open ? "spills" : "bulges", reason } : reason);
      },
    }],
  });
}

const POUR = { type: "pour" } as const;
const OPEN = { type: "open" } as const;
const source = { module: "demos/tank.ts", export: "tank", note: "Pouring goes past the top" };
const fits = (report: VerificationReport) => report.results.find(({ property }) => property.id === "fits")!;
const exampleOf = (game: ReturnType<typeof tank>, actions: (typeof POUR | typeof OPEN)[]) =>
  fits(checkExample(game, { seed: 1 }, actions.map((action) => [action])));

/** Three pours with the lid opened twice. Either opening can be left out, but not both. */
const saved = (): Failure => createFailure(tank(), exampleOf(tank(), [OPEN, POUR, OPEN, POUR, POUR]), source);
/** The saved failure as the object in its file, to damage it. */
const file = (): any => JSON.parse(encodeFailure(saved()));
const read = (value: unknown) => decodeFailure(JSON.stringify(value));
const stepsOf = ({ steps }: Failure["original"]) => steps.map((actions) => (actions as { type: string }[])[0].type);

describe("a saved failure", () => {
  it("keeps the run as found and the shortened one, and plays both again from text", () => {
    const failure = decodeFailure(encodeFailure(saved()));
    assert.deepEqual(stepsOf(failure.original), ["open", "pour", "open", "pour", "pour"]);
    assert.deepEqual(stepsOf(failure.shortened), ["pour", "open", "pour", "pour"]);
    assert.deepEqual(failure.invariant, { id: "fits", revision: 1, code: "spills" });
    assert.deepEqual(failure.start, { seed: 1 });
    assert.equal(failure.expect, "fails");
    assert.equal(replayFailure(tank(), failure),
      'Reproduced: "fits" breaks after 4 steps (5 before shortening): 3 units with the lid open');
  });

  it("keeps the code while it is shortened", () => {
    // Without the lid, three pours also break the invariant, in another way.
    const { counterexample } = exampleOf(tank(), [OPEN, POUR, POUR, POUR]);
    assert.equal(counterexample!.recording.ticks.length + 1, 4);
    assert.equal(counterexample!.code, "spills");
    assert.equal(counterexample!.reason, "3 units with the lid open");
  });

  it("can come from random play", () => {
    const result = fits(checkRandomPlay(tank(), { seed: 3 }));
    const failure = createFailure(tank(), result, source);
    assert.equal(failure.shortened.reason, result.reason);
    assert.match(replayFailure(tank(), failure), /^Reproduced/);
  });

  it("is turned into a regression test on purpose after a fix", () => {
    const failure = saved();
    const fixed = tank({ revision: 2, limit: 2 });
    assert.throws(() => replayFailure(fixed, failure),
      /Changed content: the file was saved at revision 1 of "tank".*the game is at revision 2/);

    const regression = updateFailure(fixed, failure, "passes");
    assert.equal(regression.expect, "passes");
    assert.equal(regression.game.revision, 2);
    assert.equal(replayFailure(fixed, regression), 'Stays fixed: "fits" holds along both traces');
    assert.throws(() => replayFailure(tank({ revision: 2 }), regression),
      /Regression: "fits" breaks again after step 5 of the original trace: 3 units/);
    assert.throws(() => updateFailure(tank({ revision: 2 }), failure, "passes"), /Regression/);
  });

  it("says that a known defect no longer happens", () => {
    assert.throws(() => replayFailure(tank({ limit: 2 }), saved()),
      /Mismatch in the original trace: "fits" no longer breaks\. Also, the world after step 5.*expect "passes"/);
  });

  it("does not take another reason or another error for the saved one", () => {
    const value = file();
    value.invariant.code = "bulges";
    assert.throws(() => replayFailure(tank(), read(value)),
      /breaks for another reason: code "spills" \(3 units with the lid open\), not code "bulges"/);

    const leaks = tank({ pour: (s) => { if (s.water === 1) throw new Error("the pipe burst"); return { ...s, water: s.water + 1 }; } });
    assert.throws(() => replayFailure(leaks, saved()),
      /Another failure: step 4 of the original trace threw instead of breaking "fits": .*the pipe burst/);

    const early = tank({ pour: (s) => ({ ...s, water: s.water + 3 }) });
    assert.throws(() => replayFailure(early, saved()), /another reason|breaks after step 2, not after step 5/);
  });

  it("gives a different error for changed content, a stale world, a missing action and a refused one", () => {
    const failure = saved();
    assert.throws(() => replayFailure(tank({ start: -1 }), failure), /the first world of the original trace is not/);
    const value = file();
    value.original.hashes[2] = "00000000000000";
    assert.throws(() => replayFailure(tank(), read(value)),
      /Stale checkpoint: the world after step 2 of the original trace is not the one that was saved/);
    assert.throws(() => replayFailure(tank({ without: "open" }), failure),
      /Missing action: step 1 of the original trace uses "open", which "tank" does not have/);
    const refusing = tank();
    const lid = { ...refusing.actions.open, available: () => "The lid is stuck" };
    assert.throws(() => replayFailure({ ...refusing, actions: { ...refusing.actions, open: lid } }, failure),
      /Refused action: step 1 of the original trace, \{"type":"open"\}, was refused: The lid is stuck/);
    assert.throws(() => replayFailure(tank({ invariant: 2 }), failure), /Changed invariant.*revision 1 of "fits".*revision 2/);
    assert.throws(() => replayFailure({ ...tank(), invariants: [] }, failure), /Missing invariant: "tank" has no "fits"/);
    assert.throws(() => replayFailure({ ...tank(), id: "bath" }, failure), /Changed content: the file is from "tank"/);
    assert.throws(() => updateFailure({ ...tank(), id: "bath" }, failure, "fails"), /from "tank", not from "bath"/);
  });

  it("refuses a damaged file and says what is wrong", () => {
    const damage = (change: (value: any) => void, message: RegExp) => {
      const value = file();
      change(value);
      assert.throws(() => read(value), message);
    };
    assert.throws(() => decodeFailure(encodeFailure(saved()).slice(0, 100)), /Damaged failure file: it is not JSON/);
    damage((v) => (v.format = "arcane.recording"), /Damaged failure file: "format"/);
    damage((v) => (v.version = 2), /"version" is 2/);
    damage((v) => (v.expect = "maybe"), /"expect"/);
    damage((v) => delete v.shortened, /"shortened" needs a reason/);
    damage((v) => v.original.steps.splice(1, 1), /"original.hashes" must have 5 entries for 4 steps/);
    damage((v) => (v.original.steps[0] = [{}]), /"original.steps"/);
    for (const module of ["/etc/game.ts", "../game.ts", "src/../../game.ts", "./game.ts", "file:game.ts", "game.js"]) {
      damage((v) => (v.game.module = module), /"game.module" must be a \.ts path inside the project/);
    }
  });

  it("needs a code when the reason changes while shortening", () => {
    const plain = tank({ code: false });
    const found = () => createFailure(plain, exampleOf(plain, [POUR, POUR, POUR]), source);
    // The same wording needs no code, and must then stay exactly that.
    assert.equal(found().invariant.code, undefined);
    assert.throws(() => replayFailure(tank({ code: false, pour: (s) => ({ ...s, water: s.water === 2 ? 4 : s.water + 1 }) }), found()),
      /another reason: "4 units", not "3 units"/);
    const jumps = tank({ code: false, pour: (s) => ({ ...s, water: s.water + (s.open ? 2 : 3) }) });
    assert.throws(() => createFailure(jumps, exampleOf(jumps, [OPEN, POUR, POUR]), source),
      /Shortening changed the reason of "fits" from "4 units with the lid open" to "3 units".*\{ code, reason \}/);
  });

  it("saves a rule that throws, and tells its errors apart", () => {
    const pour = (message: string) => (s: Tank): Tank => {
      if (s.water === 1) throw new Error(message);
      return { ...s, water: s.water + 1 };
    };
    const game = tank({ pour: pour("the pipe burst") });
    const result = checkExample(game, { seed: 1 }, [[POUR], [POUR]]).results
      .find(({ property }) => property.id === "engine.steps-complete")!;
    const failure = createFailure(game, result, source);
    assert.match(replayFailure(game, failure), /^Reproduced.*the pipe burst/);
    assert.throws(() => replayFailure(tank({ pour: pour("out of water") }), failure), /another reason.*out of water/);
    const fixed = tank({ revision: 2 });
    assert.match(replayFailure(fixed, updateFailure(fixed, failure, "passes")), /^Stays fixed/);
  });

  it("does not call a promise that never applied fixed", () => {
    const never = tank({ revision: 2, when: () => false });
    assert.throws(() => updateFailure(never, saved(), "passes"), /Not tested: "fits" never applied/);
  });

  it("has nothing to save without a counterexample", () => {
    assert.throws(() => createFailure(tank(), exampleOf(tank(), [POUR]), source), /no counterexample/);
  });
});

describe("an invariant with a code", () => {
  it("is reported by a checked step with its reason", () => {
    const game = checked(tank({ start: 2 }));
    assert.throws(() => step(game, createWorld(game, { seed: 1 }), [POUR]), /"fits" \(revision 1\): 3 units/);
  });

  it("must give both a code and a reason", () => {
    const game = { ...tank(), invariants: [{ id: "fits", revision: 1, description: "", state: () => ({ code: "x" }) as any }] };
    const [, , result] = checkExample(game, { seed: 1 }, []).results;
    assert.equal(result.verdict, "unknown");
    assert.match(result.reason!, /Return true, or the reason/);
  });
});

describe("failures found by a search of every state", () => {
  it("keep their code and are saved as the shortest game", () => {
    const result = fits(checkReachableStates(tank(), { seed: 1, maxStates: 20 }));
    assert.deepEqual([result.counterexample!.code, result.counterexample!.original.code], ["bulges", "bulges"]);
    const failure = decodeFailure(encodeFailure(createFailure(tank(), result, source)));
    assert.equal(failure.invariant.code, "bulges");
    assert.deepEqual(stepsOf(failure.shortened), ["pour", "pour", "pour"]);
    assert.match(replayFailure(tank(), failure), /^Reproduced: "fits" breaks after 3 steps/);
  });

  it("cannot be saved for a goal, because no file can hold it", () => {
    const { results } = checkReachableStates(tank({ limit: 2 }), { seed: 1, goal: ({ water }) => water === 0 });
    const stuck = results.find(({ property }) => property.id === "engine.goal-stays-reachable")!;
    assert.equal(stuck.counterexample!.code, "dead-end");
    assert.throws(() => createFailure(tank({ limit: 2 }), stuck, source), /"engine.goal-stays-reachable" is not an invariant of "tank". A file cannot hold a goal/);
  });
});
