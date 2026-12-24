/**
 * A money transfer written as data. The action that the game runs (interpret.ts) and the formulas
 * that a solver checks (encode.ts) are both made from it, so there is one rule to read and to change.
 *
 * There is no place for a function in a rule. What cannot be written here cannot be proved here.
 */

/** What a player asks for. `from` and `to` are account IDs. */
export type Request = Readonly<{ from: string; to: string; amount: number }>;

/** An account that the request names. */
export type Account = "from" | "to";

/** A whole number. `balance` is the one before the rule runs, and "amount" the one in the request. */
export type Num =
  | number
  | "amount"
  | Readonly<{ balance: Account }>
  | Readonly<{ add: readonly [Num, Num] }>
  | Readonly<{ sub: readonly [Num, Num] }>;

export type Test =
  | Readonly<{ exists: Account }>
  | Readonly<{ same: readonly [Account, Account] }>
  | Readonly<{ atMost: readonly [Num, Num] }>
  | Readonly<{ not: Test }>;

export type Rule = Readonly<{
  description: string;
  /** The largest balance an account can hold. */
  maxBalance: number;
  /** Tried in this order. The first one that does not hold refuses the action with its reason. */
  guards: readonly Readonly<{ id: string; test: Test; reason: string }>[];
  /** Every new balance is worked out first, then all are written. */
  effects: readonly Readonly<{ account: Account; becomes: Num }>[];
}>;

/** What must be true of a rule. `when` limits it to some requests. All of its tests must hold. */
export type Property = Readonly<{ id: string; revision: number; description: string; when?: readonly Test[] }> & Readonly<{
  promise:
    /** The request is refused and no balance changes. */
    | "refused"
    /** The request is accepted, `from` loses `amount` and `to` gains it. */
    | "moves-amount"
    /** The sum over all accounts stays the same. */
    | "same-total"
    /** Accounts that the request does not name keep their balance. */
    | "others-unchanged"
    /** Every balance is a whole number from 0 to `maxBalance`. */
    | "balances-in-range"
    /** It never throws: every balance it reads or writes exists, and every sum is exact in a double. */
    | "exact";
}>;

export const U32_MAX = 2 ** 32 - 1;

const positive: Test = { not: { atMost: ["amount", 0] } };
const funded: Test = { atMost: ["amount", { balance: "from" }] };
const fits = (maxBalance: number): Test => ({ atMost: [{ add: [{ balance: "to" }, "amount"] }, maxBalance] });

/** A smaller `maxBalance` gives a domain that can be tried out completely. */
export const transferRule = (maxBalance: number = U32_MAX): Rule => ({
  description: "Move money from one account to another",
  maxBalance,
  guards: [
    { id: "from-exists", test: { exists: "from" }, reason: "The paying account does not exist" },
    { id: "to-exists", test: { exists: "to" }, reason: "The receiving account does not exist" },
    { id: "two-accounts", test: { not: { same: ["from", "to"] } }, reason: "Both accounts are the same" },
    { id: "positive-amount", test: positive, reason: "The amount must be more than 0" },
    { id: "enough-funds", test: funded, reason: "The paying account does not have that much" },
    { id: "no-overflow", test: fits(maxBalance), reason: "The receiving account cannot hold that much" },
  ],
  effects: [
    { account: "from", becomes: { sub: [{ balance: "from" }, "amount"] } },
    { account: "to", becomes: { add: [{ balance: "to" }, "amount"] } },
  ],
});

/** The promises. They name what must happen, not which guard does it. */
export const transferProperties = (maxBalance: number = U32_MAX): readonly Property[] => {
  const known: Test[] = [{ exists: "from" }, { exists: "to" }];
  const refused = (id: string, what: string, when: readonly Test[]): Property =>
    ({ id: `refuses-${id}`, revision: 1, description: `A transfer ${what} is refused and changes nothing`, promise: "refused", when });
  return [
    { id: "conserves-total", revision: 1, description: "The total over all accounts stays the same", promise: "same-total" },
    { id: "leaves-others-alone", revision: 1, description: "An account that is not part of the transfer keeps its balance", promise: "others-unchanged" },
    refused("unknown-payer", "from an account that does not exist", [{ not: { exists: "from" } }]),
    refused("unknown-receiver", "to an account that does not exist", [{ not: { exists: "to" } }]),
    refused("same-account", "from an account to itself", [{ same: ["from", "to"] }]),
    refused("invalid-amount", "of nothing or less", [{ atMost: ["amount", 0] }]),
    refused("insufficient-funds", "of more than the payer has", [{ exists: "from" }, { not: funded }]),
    refused("overflow", "of more than the receiver can hold", [{ exists: "to" }, { not: fits(maxBalance) }]),
    {
      id: "moves-the-amount", revision: 1,
      description: "Any other transfer is accepted. The payer loses the amount and the receiver gains it",
      promise: "moves-amount", when: [...known, { not: { same: ["from", "to"] } }, positive, funded, fits(maxBalance)],
    },
    { id: "balances-in-range", revision: 1, description: `Every balance is a whole number from 0 to ${maxBalance}`, promise: "balances-in-range" },
  ];
};
