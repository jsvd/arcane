// None of these tests needs a solver. scripts/prove-transfer.mjs runs the real one.
import { describe, it, assert } from "../../runtime/testing/harness.ts";
import { checked, createWorld, defineGame, replay, step } from "../../runtime/sim/index.ts";
import type { ActionOf } from "../../runtime/sim/index.ts";
import { decodeFailure, replayFailure, updateFailure } from "../../runtime/testing/failure.ts";
import { checkReachableStates } from "../../runtime/testing/explore.ts";
import { assertPassed } from "../../runtime/testing/report.ts";
import { bank, bankWith } from "./bank.ts";
import { generousBank, handWrittenBank, mistakes, selfTransferBank } from "./broken.ts";
import { boundaries, brokenPromises, expected, inGame, smallBank } from "./cases.ts";
import type { Case } from "./cases.ts";
import generous from "./failures/one-coin-too-many.json" with { type: "json" };
import toSelf from "./failures/transfer-to-self.json" with { type: "json" };
import wrapped from "./failures/wrapped-balance.json" with { type: "json" };
import { proveTransfer, theoremText } from "./prove.ts";
import type { Solver } from "./prove.ts";
import { transferRule, U32_MAX } from "./rule.ts";
import type { Rule, Test } from "./rule.ts";

/** The first case in which a bank does something else than the plain code in cases.ts. */
const firstWrong = (game: typeof bank, cases: readonly Case[], max: number): Case | undefined =>
  cases.find((one) => JSON.stringify(inGame(game, one)) !== JSON.stringify(expected(one, max)));

describe("The transfer in the game", () => {
  const transfer = (accounts: Record<string, number>, from: string, to: string, amount: number) => {
    const { world, rejected } = step(bank, createWorld(bank, { seed: 1, options: { accounts } }), [{ type: "transfer", from, to, amount }]);
    return rejected[0]?.reason ?? world.state.accounts;
  };

  it("moves money, or says why not", () => {
    const accounts = { ann: 5, bob: U32_MAX - 2, eve: 7 };
    assert.deepEqual(transfer(accounts, "ann", "bob", 2), { ann: 3, bob: U32_MAX, eve: 7 });
    assert.equal(transfer(accounts, "ann", "bob", 3), "The receiving account cannot hold that much");
    assert.equal(transfer(accounts, "ann", "eve", 6), "The paying account does not have that much");
    assert.equal(transfer(accounts, "ann", "ann", 1), "Both accounts are the same");
    assert.equal(transfer(accounts, "ann", "eve", 0), "The amount must be more than 0");
    assert.equal(transfer(accounts, "sam", "eve", 1), "The paying account does not exist");
    assert.equal(transfer(accounts, "ann", "constructor", 1), "The receiving account does not exist");
  });

  it("does the same as plain code at the edges of 32 bits", () => {
    assert.equal(firstWrong(bank, boundaries(), U32_MAX), undefined);
  });

  it("does the same as plain code for every transfer in a small bank", () => {
    const cases = smallBank(3);
    assert.equal(cases.length, 4 ** 3 * 4 * 4 * 8);
    assert.equal(firstWrong(bankWith(transferRule(3)), cases, 3), undefined);
  });

  it("refuses to open with a balance that the proof does not cover", () => {
    for (const ann of [-1, 0.5, U32_MAX + 1]) {
      assert.throws(() => createWorld(bank, { seed: 1, options: { accounts: { ann } } }), /The balance of ann must be a whole number/);
    }
  });
});

describe("The promises", () => {
  it("hold for every transfer in a small bank", () => {
    assert.deepEqual(brokenPromises(bankWith(transferRule(2)), smallBank(2)), []);
  });

  for (const [name, { rule, breaks }] of Object.entries(mistakes)) {
    it(`notice this mistake: ${name}`, () => {
      assert.deepEqual(brokenPromises(bankWith(rule(transferRule(2))), smallBank(2)), breaks);
    });
  }
});

describe("A search of every state of a small bank", () => {
  const names = ["ann", "bob", "eve", "nobody"];
  const choices = () => names.flatMap((from) => names.flatMap((to) => [-1, 0, 1, 2, 3, 4].map((amount) => ({ from, to, amount }))));
  /** The bank with a list of transfers to try. Four coins in three accounts of at most 3. */
  function explore(rule: Rule) {
    const { actions: { transfer }, ...rest } = bankWith(rule);
    const game = defineGame({ ...rest, actions: { transfer: { ...transfer, choices } } });
    return { game, report: checkReachableStates(game, { seed: 1, options: { accounts: { ann: 3, bob: 1, eve: 0 } } }) };
  }

  it("finds every promise kept", () => {
    const { report } = explore(transferRule(3));
    assertPassed(report);
    // 15 ways to spread 4 coins over 3 accounts, without the 3 in which one account has them all. 4 * 4 * 6 transfers in each
    assert.deepEqual([report.explored.states, report.explored.steps, report.explored.frontier], [12, 12 * 96, 0]);
  });

  for (const name of ["one coin too many", "no check for two accounts"]) {
    it(`finds this mistake in one step that can be played again: ${name}`, () => {
      const { rule, breaks } = mistakes[name];
      const { game, report } = explore(rule(transferRule(3)));
      const failed = report.results.filter(({ verdict }) => verdict === "failed");
      assert.deepEqual(failed.map(({ property }) => property.id).sort(), breaks);
      const { recording, actions } = failed.find(({ property }) => property.id === "conserves-total")!.counterexample!;
      assert.equal(recording.ticks.length, 0);
      const { world } = replay(game, recording);
      assert.throws(() => step(checked(game), world, actions as ActionOf<typeof game>[]), /conserves-total/);
    });
  }
});

describe("Counterexamples", () => {
  const files = [[generous, generousBank], [toSelf, selfTransferBank], [wrapped, handWrittenBank]] as const;

  it("play again from their files", () => {
    for (const [saved, game] of files) {
      assert.match(replayFailure(game, decodeFailure(JSON.stringify(saved))), /^Reproduced: "conserves-total" breaks after 1 steps/);
    }
  });

  it("do not break the correct bank", () => {
    for (const [saved] of files) {
      const kept = updateFailure(bank, decodeFailure(JSON.stringify(saved)), "passes");
      assert.match(replayFailure(bank, kept), /^Stays fixed/);
    }
  });
});

describe("A proof about the rule is not one about other code", () => {
  it("lets a small bank miss a run that wraps at 2^31, and the edges find it", () => {
    assert.deepEqual(brokenPromises(handWrittenBank, smallBank(3)), []);
    assert.deepEqual(brokenPromises(handWrittenBank, boundaries()), ["balances-in-range", "conserves-total", "moves-the-amount"]);
  });
});

describe("What the solver says", () => {
  /** A solver that gives each question the same answer, or the one that `special` has for it. */
  function solverSaying(usual: string, special: Record<string, string> = {}, timedOut = false): Solver {
    return {
      name: "fake", version: "1", timeoutMs: 50,
      run(script) {
        const names = [...script.matchAll(/\(echo "(.+)"\)/g)].map(([, name]) => name);
        return { output: names.map((name) => `${name}\n${special[name] ?? usual}\n`).join(""), timedOut };
      },
    };
  }
  const applies = Object.fromEntries([...bank.invariants!.map(({ id }) => id), "engine.steps-complete"].map((id) => [`${id}: applies`, "sat"]));
  const verdictsOf = (solver: Solver, game = bank) => new Set(proveTransfer(game, solver).results.map(({ verdict, reason }) => `${verdict} ${reason?.split(":")[0]}`));

  it("proves a promise when it applies and nothing breaks it", () => {
    const report = proveTransfer(bank, solverSaying("unsat", applies));
    assertPassed(report);
    assert.deepEqual(new Set(report.results.map(({ verdict }) => verdict)), new Set(["proved"]));
    assert.equal(report.method, "proof");
  });

  it("proves nothing after a timeout, an unknown, an error or silence", () => {
    assert.deepEqual(verdictsOf(solverSaying("unknown", applies)), new Set(["unknown inconclusive"]));
    assert.deepEqual(verdictsOf(solverSaying("", applies, true)), new Set(["unknown timeout"]));
    assert.deepEqual(verdictsOf(solverSaying("", applies)), new Set(["unknown error"]));
    // Z3 goes on after an error, and what it then says is about another question.
    const complaining = solverSaying("unsat", { ...applies, "total-base": '(error "line 9: unknown constant")\nunsat' });
    assert.deepEqual(verdictsOf(complaining), new Set(["unknown error"]));
  });

  it("proves nothing if the assumptions contradict each other", () => {
    assert.deepEqual(verdictsOf(solverSaying("unsat")), new Set(["not-applicable none of 1 cases applied, so nothing was tested"]));
  });

  it("needs both premises of the induction for the total", () => {
    for (const premise of ["total-base", "total-step"]) {
      for (const said of ["sat", "unknown"]) {
        const { results } = proveTransfer(bank, solverSaying("unsat", { ...applies, [premise]: said }));
        assert.deepEqual(results.filter(({ verdict }) => verdict !== "proved").map(({ property, verdict }) => [property.id, verdict]),
          [["conserves-total", "unknown"]]);
      }
    }
  });

  it("does not believe a counterexample that the game does not confirm", () => {
    const values = "sat\n((n 2) (amount 1) (from 0) (to 1) (other 0) ((select before from) 5) ((select before to) 0) ((select before other) 5))";
    const lying: Solver = {
      ...solverSaying(""),
      run: (script) => script.includes("get-value") ? { output: values, timedOut: false } : solverSaying("unsat", { ...applies, "conserves-total: breaks": "sat" }).run(script),
    };
    const [total] = proveTransfer(bank, lying).results;
    assert.equal(total.verdict, "unknown");
    assert.match(total.reason!, /the formulas and the code differ: {"accounts":{"ann":5,"bob":0}/);
    // The same answer is right about the bank that adds a coin.
    assert.equal(proveTransfer(generousBank, lying).results[0].verdict, "failed");
  });

  it("says nothing about code that the rule does not describe", () => {
    const { transfer } = bank.actions;
    const yes = solverSaying("unsat", applies);
    const changed = [
      handWrittenBank,
      defineGame({ ...bank, actions: { transfer: { ...transfer, available: undefined } } }),
      defineGame({ ...bank, actions: { transfer: { ...transfer, args: { from: "string", to: "string", amount: "int" } } } }),
      defineGame({ ...bank, systems: [{ id: "tax", run: (state) => state }] }),
      bankWith({ ...transferRule(), guards: [{ id: "callback", test: (() => true) as unknown as Test, reason: "No" }] }),
    ];
    for (const game of changed) assert.deepEqual(verdictsOf(yes, game as typeof bank), new Set(["unknown unsupported"]));
  });
});

// Embedded V8 has no file system.
if (!("__reportTest" in globalThis)) {
  it("theorem.smt2 is what the rule says", async () => {
    const node: string = "node:fs";
    const { readFileSync } = await import(node);
    // Tests run from the repository root.
    assert.equal(readFileSync("demos/verified-transfer/theorem.smt2", "utf8"), theoremText(transferRule()),
      "Read the difference, then run node scripts/prove-transfer.mjs --write");
  });
}
