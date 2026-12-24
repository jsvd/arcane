/** Asks a solver about a rule and turns the answers into a verification report. */

import { checkExample } from "../../runtime/testing/random-play.ts";
import { createReport } from "../../runtime/testing/report.ts";
import type { Counterexample, Finding, Stopped, VerificationReport } from "../../runtime/testing/report.ts";
import type { bank } from "./bank.ts";
import { assumptionsText, propertyQueries, queryText, ruleText, totalQueries } from "./encode.ts";
import type { Query } from "./encode.ts";
import { ruleOf } from "./interpret.ts";
import type { Bank } from "./interpret.ts";
import { transferProperties } from "./rule.ts";
import type { Property, Request, Rule } from "./rule.ts";

/** A program that reads SMT-LIB 2 and prints its answers. */
export type Solver = Readonly<{
  name: string;
  version: string;
  timeoutMs: number;
  run(script: string): Readonly<{ output: string; timedOut: boolean }>;
}>;

type BankGame = typeof bank;
type Answer = "sat" | "unsat" | Stopped;

// The interpreter throws instead of rounding or reading a missing account, and the engine reports that.
const EXACT: Property = {
  id: "engine.steps-complete", revision: 1, promise: "exact",
  description: "The action never throws, because it reads and writes only accounts that exist and never rounds",
};

export const ASSUMPTIONS = [
  "Before the transfer, every balance is a whole number from 0 to the maximum. `setup` checks this and `balances-in-range` keeps it",
  "The bank has any finite number of accounts, and each has one ID. The proof uses their positions in a list, in any order",
  "The total over n accounts follows by induction from the two premises that the solver checked. The induction itself was not checked by a tool",
  "interpret.ts does what encode.ts says. This is tested on boundary values and on every case of a small bank, and not proved",
  "One transfer runs alone in a step. The game has no systems and no reactions, which is checked. Several transfers follow one by one",
  "`step` keeps the state when an action is refused. The engine tests this and nothing here proves it",
  "The solver, Node and the JavaScript engine are correct. The solver's proofs were not checked by another tool",
];

const headText = (rule: Rule): string => `(set-logic ALL)\n${ruleText(rule)}\n${assumptionsText(rule)}`;

/** All that is asked about a rule, as one file. `unsat` means that there is no such case. */
export function theoremText(rule: Rule): string {
  const queries = [...totalQueries, ...propertiesOf(rule).flatMap((property) => {
    const { applies, breaks } = propertyQueries(property, rule);
    return [applies, breaks];
  })];
  return `${headText(rule)}\n${queries.map(queryText).join("\n")}\n`;
}

const propertiesOf = (rule: Rule): readonly Property[] => [...transferProperties(rule.maxBalance), EXACT];

/** Read the answers. Whatever is not exactly one clean answer per question counts as no answer. */
function answersOf({ output, timedOut }: ReturnType<Solver["run"]>, { timeoutMs }: Solver): (name: string) => Answer {
  const lines = output.split("\n").map((line) => line.trim()).filter((line) => line !== "");
  const complaint = lines.find((line) => line.startsWith("(error"));
  return function answer(name) {
    if (complaint) return { cause: "error", detail: `the solver said ${complaint}` };
    const at = lines.flatMap((line, i) => (line === name || line === `"${name}"` ? [i] : []));
    const said = at.length === 1 ? lines[at[0] + 1] : undefined;
    if (said === "sat" || said === "unsat") return said;
    if (said === "unknown") return { cause: "inconclusive", detail: `the solver answered "unknown" to "${name}"` };
    if (timedOut) return { cause: "timeout", detail: `the solver was stopped after ${timeoutMs} ms, before it answered "${name}"` };
    return { cause: "error", detail: `the solver did not answer "${name}"` };
  };
}

type Term = string | readonly Term[];

function parseTerms(text: string): Term[] {
  const stack: Term[][] = [[]];
  for (const [token] of text.matchAll(/[()]|[^\s()]+/g)) {
    if (token === "(") stack.push([]);
    else if (token !== ")") stack.at(-1)!.push(token);
    else {
      const done = stack.pop()!;
      if (stack.length === 0) throw new Error("the solver printed a bracket too many");
      stack.at(-1)!.push(done);
    }
  }
  return stack[0];
}

function readValue(term: Term): number | boolean {
  if (term === "true" || term === "false") return term === "true";
  const [text, sign] = Array.isArray(term) ? [term[1], term[0] === "-" ? -1 : NaN] : [term, 1];
  return typeof text === "string" && /^\d+$/.test(text) ? sign * Number(text) : NaN;
}

/** Ask for a case that satisfies the script, and for the values of terms in it. Null if there is none. */
export function findValues(script: string, terms: readonly string[], solver: Solver): (number | boolean)[] | null {
  const { output } = solver.run(`(set-option :produce-models true)\n${script}\n(check-sat)\n(get-value (${terms.join("\n")}))\n`);
  const [status, answers] = parseTerms(output);
  if (status !== "sat") return null;
  const values = Array.isArray(answers) ? answers.map((pair) => readValue(pair.at(-1)!)) : [];
  if (values.some(Number.isNaN) || values.length !== terms.length) throw new Error("the solver's values cannot be read");
  return values;
}

const PLACES = ["from", "to", "other"];
const VALUES = ["n", "amount", ...PLACES, ...PLACES.map((place) => `(select before ${place})`)];

/** Ask again for a case with small numbers, and write it as a bank and a request. */
function concreteCase(rule: Rule, { asserts }: Query, solver: Solver): (Bank & { request: Request }) | null {
  for (const bound of [9, 2 * rule.maxBalance, Number.MAX_SAFE_INTEGER]) {
    const small = [...asserts, ...VALUES.map((term) => `(<= (- ${bound}) ${term} ${bound})`)];
    const found = findValues([headText(rule), ...small.map((term) => `(assert ${term})`)].join("\n"), VALUES, solver);
    if (!found) continue;
    const [n, amount, ...rest] = found.map(Number);
    const [places, balances] = [rest.slice(0, 3), rest.slice(3)];
    // Equal numbers are one account. Accounts that nothing names stay out of the bank.
    const names = places.map((place) => ["ann", "bob", "eve"][places.indexOf(place)]);
    const accounts = Object.fromEntries(names.map((name, i) => [name, balances[i]] as const)
      .filter((_, i) => places[i] >= 0 && places[i] < n));
    return { accounts, request: { from: names[0], to: names[1], amount } };
  }
  return null;
}

/** Play the case that the solver found. It only counts if the game breaks the same promise. */
function played(game: BankGame, rule: Rule, property: Property, breaks: Query, solver: Solver): { counterexample: Counterexample } | { stopped: Stopped } {
  const found = concreteCase(rule, breaks, solver);
  if (!found) return { stopped: { cause: "inconclusive", detail: "the solver says that there is a counterexample, but gave none that can be played" } };
  const { accounts, request } = found;
  const report = checkExample(game, { seed: 1, options: { accounts } }, [[{ type: "transfer", ...request }]]);
  const { counterexample } = report.results.find(({ property: { id } }) => id === property.id)!;
  return counterexample ? { counterexample } : { stopped: {
    cause: "error",
    detail: `the solver's counterexample does not break the game, so the formulas and the code differ: ${JSON.stringify(found)}`,
  } };
}

/**
 * Prove the promises about the bank's transfer, or find a request that breaks them and play it.
 * An action with any code that does not come from its rule is not looked at, so nothing is proved.
 */
export function proveTransfer(game: BankGame, solver: Solver): VerificationReport {
  const rule = ruleOf(game.actions.transfer);
  const parts = {
    game, method: "proof" as const, backend: { name: solver.name, version: solver.version },
    assumptions: ASSUMPTIONS, limits: { timeoutMs: solver.timeoutMs },
  };
  const nothing = (detail: string): VerificationReport => createReport({
    ...parts, explored: { questions: 0 },
    findings: [...game.invariants!, EXACT].map(({ id, revision, description }): Finding =>
      ({ property: { id, revision, description }, cases: 0, applicable: 0, stopped: { cause: "unsupported", detail } })),
  });
  if (!rule) return nothing("the transfer runs code that was not made from a rule");
  if (game.systems?.length || game.reactions?.length) return nothing("systems and reactions are not part of the proof");
  let theorem: string;
  try {
    theorem = theoremText(rule);
  } catch (error) {
    return nothing((error as Error).message);
  }

  const answer = answersOf(solver.run(theorem), solver);
  const findings = propertiesOf(rule).map((property): Finding => {
    const { applies, breaks } = propertyQueries(property, rule);
    const [canApply, canBreak] = [answer(applies.name), answer(breaks.name)];
    const { id, revision, description } = property;
    const finding = { property: { id, revision, description }, cases: 1, applicable: canApply === "sat" ? 1 : 0 };
    if (property.promise === "same-total") {
      for (const { name } of totalQueries) {
        const premise = answer(name);
        if (premise === "sat") return { ...finding, stopped: { cause: "inconclusive", detail: `the induction fails at "${name}"` } };
        if (premise !== "unsat") return { ...finding, stopped: premise };
      }
    }
    if (canBreak === "sat") return { ...finding, ...played(game, rule, property, breaks, solver) };
    if (canBreak !== "unsat") return { ...finding, stopped: canBreak };
    return canApply === "sat" || canApply === "unsat" ? finding : { ...finding, stopped: canApply };
  });
  return createReport({ ...parts, explored: { questions: findings.length * 2 + totalQueries.length }, findings });
}
