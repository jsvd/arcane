/**
 * Writes a rule and its promises as questions for a solver, in SMT-LIB 2.
 *
 * Accounts are numbered. Those that exist are 0 to n - 1, for any n, and every other number is an
 * account that does not exist. Balances are whole numbers without a limit, in an array.
 */

import type { Num, Property, Rule, Test } from "./rule.ts";

/** One question. A promise holds if nothing satisfies `asserts`. */
export type Query = Readonly<{
  name: string;
  asserts: readonly string[];
}>;

const number = (value: number): string => (value < 0 ? `(- ${-value})` : `${value}`);
const all = (terms: readonly string[]): string => terms.length === 0 ? "true" : terms.length === 1 ? terms[0] : `(and ${terms.join(" ")})`;
const isAccount = (account: string): string => `(and (<= 0 ${account}) (< ${account} n))`;

function numText(num: Num): string {
  if (typeof num === "number") return number(num);
  if (num === "amount") return num;
  if (typeof num === "object") {
    if ("balance" in num) return `(select before ${num.balance})`;
    if ("add" in num) return `(+ ${num.add.map(numText).join(" ")})`;
    if ("sub" in num) return `(- ${num.sub.map(numText).join(" ")})`;
  }
  throw new Error(`a rule cannot use ${typeof num === "function" ? "a function" : JSON.stringify(num)} as a number`);
}

function testText(test: Test): string {
  if (typeof test === "object") {
    if ("exists" in test) return isAccount(test.exists);
    if ("same" in test) return `(= ${test.same.join(" ")})`;
    if ("atMost" in test) return `(<= ${test.atMost.map(numText).join(" ")})`;
    if ("not" in test) return `(not ${testText(test.not)})`;
  }
  throw new Error(`a rule cannot use ${typeof test === "function" ? "a function" : JSON.stringify(test)} as a test`);
}

/** What must hold so that calculating a number neither reads a missing account nor rounds. */
function exactParts(num: Num): string[] {
  if (typeof num === "number" || num === "amount") return [];
  if ("balance" in num) return [isAccount(num.balance)];
  const limit = Number.MAX_SAFE_INTEGER;
  return [...("add" in num ? num.add : num.sub).flatMap(exactParts), `(<= ${number(-limit)} ${numText(num)} ${limit})`];
}

function exactTest(test: Test): string[] {
  return "not" in test ? exactTest(test.not) : "atMost" in test ? test.atMost.flatMap(exactParts) : [];
}

/** When the action does not throw. Guards run in order, so each may rely on those before it. */
function finishes({ guards, effects }: Rule): string[] {
  const checks = guards.map(({ test }, i): [string[], number] => [exactTest(test), i]);
  const written = effects.flatMap(({ account, becomes }) => [isAccount(account), ...exactParts(becomes)]);
  return [...checks, [written, guards.length] as const].filter(([needs]) => needs.length > 0)
    .map(([needs, i]) => `(=> ${all(guards.slice(0, i).map(({ test }) => testText(test)))} ${all([...new Set(needs)])})`);
}

/** The rule itself: what the action's guards and its `run` do, and when neither of them throws. */
export function ruleText(rule: Rule): string {
  const parameters = "((before (Array Int Int)) (n Int) (from Int) (to Int) (amount Int))";
  const written = rule.effects.reduce((array, { account, becomes }) => `(store ${array}\n    ${account} ${numText(becomes)})`, "before");
  return [
    `(define-fun allowed ${parameters} Bool\n  (and${rule.guards.map(({ id, test }) => `\n    ${testText(test)} ; ${id}`).join("")}\n    true))`,
    `(define-fun after ${parameters} (Array Int Int)\n  (ite (allowed before n from to amount)\n    ${written}\n    before))`,
    `(define-fun finishes ${parameters} Bool\n  (and${finishes(rule).map((term) => `\n    ${term}`).join("")}\n    true))`,
  ].join("\n");
}

/** Everything that the questions share: any bank, any request and one more account. */
export function assumptionsText(rule: Rule): string {
  return [
    "(declare-const before (Array Int Int))",
    "(declare-const n Int)",
    ...["from", "to", "amount", "other"].map((name) => `(declare-const ${name} Int)`),
    "(assert (<= 0 n))",
    // The same is true of every account. Only these are ever looked at.
    ...["from", "to", "other"].map((id) => `(assert (=> ${isAccount(id)} (<= 0 (select before ${id}) ${rule.maxBalance})))`),
    "(define-fun accepted () Bool (allowed before n from to amount))",
    "(define-fun finished () Bool (finishes before n from to amount))",
    "(define-fun result () (Array Int Int) (after before n from to amount))",
    // How much the total over accounts 0 to k - 1 changes. `total-*` below show that this is right.
    `(define-fun change ((k Int)) Int (+
  (ite (and (<= 0 from) (< from k)) (- (select result from) (select before from)) 0)
  (ite (and (<= 0 to) (< to k) (not (= to from))) (- (select result to) (select before to)) 0)))`,
  ].join("\n");
}

/**
 * The sum over n accounts, for any n, is not something a solver can write down. So `change` states the
 * difference between the two sums, and these are the two premises of an induction over n.
 */
export const totalQueries: readonly Query[] = [
  { name: "total-base", asserts: ["(not (= (change 0) 0))"] },
  {
    name: "total-step",
    asserts: ["(declare-const k Int)", "(<= 0 k)", "(not (= (change (+ k 1)) (+ (change k) (- (select result k) (select before k)))))"],
  },
];

/** What a promise says about any request to which it applies. */
function promiseText({ promise }: Property, rule: Rule): string {
  switch (promise) {
    case "refused": return "(not accepted)";
    case "moves-amount":
      return "(and accepted (= (select result from) (- (select before from) amount)) (= (select result to) (+ (select before to) amount)))";
    case "same-total": return "(= (change n) 0)";
    case "others-unchanged": return "(= (select result other) (select before other))";
    case "balances-in-range": return `(<= 0 (select result other) ${rule.maxBalance})`;
    case "exact": return "finished";
  }
}

/** The cases that a promise is about, as asserts. */
function caseText({ promise, when = [] }: Property): string[] {
  return [
    // A step that throws leaves nothing to look at. That there is none is a promise of its own.
    ...(promise === "exact" ? [] : ["finished"]),
    ...when.map(testText),
    ...(promise === "others-unchanged" ? ["(not (= other from))", "(not (= other to))"] : []),
    ...(promise === "others-unchanged" || promise === "balances-in-range" ? [isAccount("other")] : []),
  ];
}

/** Is there a case that the promise is about, and is there one that breaks it? */
export function propertyQueries(property: Property, rule: Rule): Readonly<{ applies: Query; breaks: Query }> {
  const cases = caseText(property);
  // A promise about what a transfer does says nothing if there never is one.
  const transfers = property.promise === "refused" ? [] : ["accepted"];
  return {
    applies: { name: `${property.id}: applies`, asserts: [...cases, ...transfers] },
    breaks: {
      name: `${property.id}: breaks`,
      asserts: [...cases, `(not ${promiseText(property, rule)})`],
    },
  };
}

export const queryText = ({ name, asserts }: Query): string => [
  "(push 1)",
  `(echo "${name}")`,
  ...asserts.map((term) => (term.startsWith("(declare-const") ? term : `(assert ${term})`)),
  "(check-sat)",
  "(pop 1)",
].join("\n");
