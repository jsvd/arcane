/** Banks that are wrong on purpose, to see which check notices. */

import { defineGame } from "../../runtime/sim/index.ts";
import { bank, bankWith } from "./bank.ts";
import type { Bank } from "./interpret.ts";
import { transferRule } from "./rule.ts";
import type { Account, Num, Rule } from "./rule.ts";

/** The rule with one guard left out. */
function withoutGuard(id: string, rule: Rule = transferRule()): Rule {
  const guards = rule.guards.filter((guard) => guard.id !== id);
  if (guards.length !== rule.guards.length - 1) throw new Error(`There is no guard "${id}"`);
  return { ...rule, guards };
}

/** The rule with another new balance for one account. */
const withEffect = (account: Account, becomes: Num, rule: Rule = transferRule()): Rule =>
  ({ ...rule, effects: rule.effects.map((effect) => (effect.account === account ? { account, becomes } : effect)) });

/** One coin too many arrives. */
const generousCredit: Num = { add: [{ add: [{ balance: "to" }, "amount"] }, 1] };

const refuseAll = (rule: Rule): Rule => ({ ...rule, guards: [...rule.guards, { id: "never", test: { atMost: [1, 0] }, reason: "Closed" }] });
/** The check for room now runs before the one for funds, so it adds amounts of any size. */
const roomFirst = (rule: Rule): Rule => ({ ...rule, guards: [...rule.guards.slice(0, 4), rule.guards[5], rule.guards[4]] });

const throws = "engine.steps-complete";

/** Mistakes in the rule, and the promises that each one breaks, worked out by hand. */
export const mistakes: Readonly<Record<string, Readonly<{ rule(rule: Rule): Rule; breaks: readonly string[] }>>> = {
  "no check that the payer exists": { rule: (r) => withoutGuard("from-exists", r), breaks: [throws] },
  "no check that the receiver exists": { rule: (r) => withoutGuard("to-exists", r), breaks: [throws] },
  "no check for two accounts": { rule: (r) => withoutGuard("two-accounts", r), breaks: ["conserves-total", "refuses-same-account"] },
  "no check of the amount": { rule: (r) => withoutGuard("positive-amount", r), breaks: ["balances-in-range", throws, "refuses-invalid-amount"] },
  "no check for funds": { rule: (r) => withoutGuard("enough-funds", r), breaks: ["balances-in-range", throws, "refuses-insufficient-funds"] },
  "no check for room": { rule: (r) => withoutGuard("no-overflow", r), breaks: ["balances-in-range", "refuses-overflow"] },
  "checks for room before funds": { rule: roomFirst, breaks: [throws] },
  "one coin too many": { rule: (r) => withEffect("to", generousCredit, r), breaks: ["balances-in-range", "conserves-total", "moves-the-amount"] },
  "nobody pays": { rule: (r) => withEffect("from", { balance: "from" }, r), breaks: ["conserves-total", "moves-the-amount"] },
  "nobody gains": { rule: (r) => withEffect("to", { balance: "to" }, r), breaks: ["conserves-total", "moves-the-amount"] },
  "refuses every transfer": { rule: refuseAll, breaks: ["moves-the-amount"] },
};

export const selfTransferBank = bankWith(withoutGuard("two-accounts"));
export const generousBank = bankWith(withEffect("to", generousCredit));

/**
 * The guards still come from the rule, but someone replaced `run` with quicker code. `| 0` wraps at
 * 2^31, so large balances turn negative. Nothing that is proved about the rule says so.
 */
export const handWrittenBank = defineGame({
  ...bank,
  actions: {
    transfer: {
      ...bank.actions.transfer,
      run({ accounts }: Bank, { from, to, amount }): Bank {
        return { accounts: { ...accounts, [from]: accounts[from] - amount, [to]: (accounts[to] + amount) | 0 } };
      },
    },
  },
});
