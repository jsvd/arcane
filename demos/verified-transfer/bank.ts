/**
 * Accounts and one action, a transfer. Its rule is data, so its promises can be proved for any
 * balances and any number of accounts: node scripts/prove-transfer.mjs. The page
 * docs/audits/verified-transfer.md says what that covers and what it does not.
 */

import { defineGame } from "../../runtime/sim/index.ts";
import { actionOf, invariantsOf } from "./interpret.ts";
import type { Bank } from "./interpret.ts";
import { transferProperties, transferRule } from "./rule.ts";
import type { Rule } from "./rule.ts";

/** A bank that runs a rule and promises what a transfer must do. */
export const bankWith = (rule: Rule) => defineGame({
  id: "bank",
  revision: 1,
  turnBased: true,
  setup(_rng, { accounts }: Bank): Bank {
    const bad = Object.keys(accounts).find((id) => !(Number.isInteger(accounts[id]) && accounts[id] >= 0 && accounts[id] <= rule.maxBalance));
    if (bad !== undefined) throw new Error(`The balance of ${bad} must be a whole number from 0 to ${rule.maxBalance}, not ${accounts[bad]}`);
    return { accounts };
  },
  actions: { transfer: actionOf(rule) },
  invariants: invariantsOf(transferProperties(rule.maxBalance), rule.maxBalance),
});

export const bank = bankWith(transferRule());
