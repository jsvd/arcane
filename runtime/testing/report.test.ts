import { describe, it, assert } from "./harness.ts";
import { assertPassed, createReport, reportText } from "./report.ts";
import type { BrokenRun, Counterexample, Finding, Stopped, VerificationMethod } from "./report.ts";

const methods: VerificationMethod[] = ["example", "random-testing", "exhaustive", "proof"];
const causes: Stopped["cause"][] = ["timeout", "limit", "unsupported", "error", "inconclusive"];
const property = { id: "sum", revision: 2, description: "Coins are conserved" };
const run: BrokenRun = {
  recording: { format: "arcane.recording", version: 1, game: "bank", revision: 3, start: { seed: 1 }, ticks: [] },
  actions: null, reason: "a coin is gone",
};
const counterexample: Counterexample = { ...run, minimal: true, repeats: true, original: run };

/** The report of a backend that says it is a proof or a test, whatever it found. */
function report(method: VerificationMethod, finding: Partial<Finding> = {}) {
  return createReport({
    game: { id: "bank", revision: 3 },
    method,
    backend: { name: "a solver", version: "1.2" },
    assumptions: ["Balances are whole numbers"],
    limits: { accounts: 3 },
    explored: { queries: 1 },
    findings: [{ property, cases: 8, applicable: 8, ...finding }],
  });
}
const verdict = (...args: Parameters<typeof report>) => report(...args).results[0].verdict;

describe("verdicts", () => {
  it("say proved only for a finished proof", () => {
    assert.deepEqual(methods.map((method) => verdict(method)),
      ["passed-within-bounds", "passed-within-bounds", "passed-within-bounds", "proved"]);
    for (const method of methods) assertPassed(report(method));
    assert.match(reportText(report("proof")), /PROVED under the assumptions: sum \(revision 2[\s\S]*Balances are whole numbers/);
    assert.ok(!/proved/i.test(reportText(report("exhaustive"))), "an exhaustive search must not say proved");
  });

  it("never treat a timeout, an unsupported construct, an error or a solver's unknown as good news", () => {
    for (const method of methods) {
      for (const cause of causes) {
        const stopped = report(method, { stopped: { cause, detail: "see the log" } });
        assert.equal(stopped.results[0].verdict, "unknown", `${method}, ${cause}`);
        assert.equal(stopped.results[0].reason, `${cause}: see the log`);
        assert.throws(() => assertPassed(stopped), /UNKNOWN: sum/);
        assert.ok(!/PROVED|passed/.test(reportText(stopped)), `${method}, ${cause}`);
      }
    }
  });

  it("never treat zero applicable cases as good news, not even in a proof", () => {
    for (const method of methods) {
      for (const applicable of [0, NaN]) {
        const vacuous = report(method, { applicable });
        assert.equal(vacuous.results[0].verdict, "not-applicable");
        assert.throws(() => assertPassed(vacuous), /NOT TESTED: sum .*none of 8 cases applied/);
      }
    }
  });

  it("keep a counterexample that was found before the time ran out", () => {
    for (const method of methods) {
      assert.equal(verdict(method, { counterexample, stopped: { cause: "timeout", detail: "" } }), "failed");
    }
  });

  it("do not pass a report without results", () => {
    assert.throws(() => assertPassed({ ...report("proof"), results: [] }), /bank revision 3/);
  });
});
