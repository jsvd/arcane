/** Makes the running action from a rule, and checks the promises on steps that were played. */

import type { ActionRule, Broken, Transition } from "../../runtime/sim/index.ts";
import type { Num, Property, Request, Rule, Test } from "./rule.ts";

/** Balances by account ID. */
export type Bank = Readonly<{ accounts: Readonly<Record<string, number>> }>;
type Args = { readonly from: "string"; readonly to: "string"; readonly amount: "int" };
type Action = ActionRule<Bank, Args, {}>;

/** How to calculate. The game uses doubles and the checks use whole numbers without a limit. */
type Arithmetic<N> = Readonly<{ of(value: number): N; add(a: N, b: N): N; sub(a: N, b: N): N }>;

function exact(value: number): number {
  if (!Number.isSafeInteger(value)) throw new Error(`${value} is too large to be exact`);
  return value;
}
const doubles: Arithmetic<number> = { of: (value) => value, add: (a, b) => exact(a + b), sub: (a, b) => exact(a - b) };
const integers: Arithmetic<bigint> = { of: BigInt, add: (a, b) => a + b, sub: (a, b) => a - b };

function read({ accounts }: Bank, id: string): number {
  if (!Object.hasOwn(accounts, id)) throw new Error(`there is no account ${JSON.stringify(id)}`);
  return accounts[id];
}

function calculate<N>(num: Num, bank: Bank, args: Request, by: Arithmetic<N>): N {
  if (typeof num === "number") return by.of(num);
  if (num === "amount") return by.of(args.amount);
  if ("balance" in num) return by.of(read(bank, args[num.balance]));
  const [a, b] = "add" in num ? num.add : num.sub;
  const [left, right] = [calculate(a, bank, args, by), calculate(b, bank, args, by)];
  return "add" in num ? by.add(left, right) : by.sub(left, right);
}

function holds<N>(test: Test, bank: Bank, args: Request, by: Arithmetic<N>): boolean {
  if ("exists" in test) return Object.hasOwn(bank.accounts, args[test.exists]);
  if ("same" in test) return args[test.same[0]] === args[test.same[1]];
  if ("not" in test) return !holds(test.not, bank, args, by);
  const [a, b] = test.atMost;
  return calculate(a, bank, args, by) <= calculate(b, bank, args, by);
}

const rules = new WeakMap<object, Rule>();

/** The rule that an action was made from, or null if any part of it was replaced or left out. */
export function ruleOf({ args, available, run }: Action): Rule | null {
  const rule = rules.get(run);
  return rule && args && available && rules.get(args) === rule && rules.get(available) === rule ? rule : null;
}

/** The action that carries out a rule. */
export function actionOf(rule: Rule): Action {
  function available(bank: Bank, args: Request): true | string {
    return rule.guards.find(({ test }) => !holds(test, bank, args, doubles))?.reason ?? true;
  }
  function run(bank: Bank, args: Request): Bank {
    const changed = rule.effects.map(({ account, becomes }) => {
      read(bank, args[account]);
      return [args[account], calculate(becomes, bank, args, doubles)] as const;
    });
    return { ...bank, accounts: { ...bank.accounts, ...Object.fromEntries(changed) } };
  }
  const args: Args = { from: "string", to: "string", amount: "int" };
  for (const part of [args, available, run]) rules.set(part, rule);
  return { description: rule.description, args, available, run };
}

type Actions = { readonly transfer: Args };
/** A step that was played. */
type Played = Transition<Bank, Actions, {}>;

function check({ promise }: Property, maxBalance: number, { before, actions: [args], after, rejected }: Played): true | string {
  const ids = [...new Set([...Object.keys(before.accounts), ...Object.keys(after.accounts)])];
  const change = (id: string) => BigInt(after.accounts[id] ?? 0) - BigInt(before.accounts[id] ?? 0);
  const show = (id: string) => `${id} went from ${before.accounts[id]} to ${after.accounts[id]}`;
  const [refusal] = rejected;
  switch (promise) {
    case "refused": {
      if (!refusal) return "it was accepted";
      const changed = ids.find((id) => before.accounts[id] !== after.accounts[id]);
      return changed === undefined || `it was refused, but ${show(changed)}`;
    }
    case "moves-amount": {
      if (refusal) return `it was refused: ${refusal.reason}`;
      const moved = change(args.from) === -BigInt(args.amount) && change(args.to) === BigInt(args.amount);
      return moved || `for an amount of ${args.amount}, ${show(args.from)} and ${show(args.to)}`;
    }
    case "same-total": {
      const difference = ids.reduce((sum, id) => sum + change(id), 0n);
      return difference === 0n || `the total changed by ${difference}`;
    }
    case "others-unchanged": {
      const changed = ids.find((id) => id !== args.from && id !== args.to && before.accounts[id] !== after.accounts[id]);
      return changed === undefined || show(changed);
    }
    case "balances-in-range": {
      const bad = ids.find((id) => !(Number.isInteger(after.accounts[id]) && after.accounts[id] >= 0 && after.accounts[id] <= maxBalance));
      return bad === undefined || show(bad);
    }
    case "exact": throw new Error("the action checks this itself and throws");
  }
}

/** The promises as invariants of a game. They look at steps with one transfer, whatever code runs it. */
export function invariantsOf(properties: readonly Property[], maxBalance: number) {
  return properties.map((property) => ({
    id: property.id, revision: property.revision, description: property.description,
    when: ({ before, actions }: Played) => actions.length === 1 && (property.when ?? []).every((test) => holds(test, before, actions[0], integers)),
    step(played: Played): true | Broken {
      const outcome = check(property, maxBalance, played);
      return outcome === true || { code: property.id, reason: outcome };
    },
  }));
}
