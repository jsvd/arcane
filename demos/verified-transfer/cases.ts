/** Transfers to try out, and three ways to work out what they do: the game, the formulas and plain code. */

import { createWorld, step } from "../../runtime/sim/index.ts";
import type { bank } from "./bank.ts";
import { ruleText } from "./encode.ts";
import { findValues } from "./prove.ts";
import type { Solver } from "./prove.ts";
import type { invariantsOf } from "./interpret.ts";
import type { Rule } from "./rule.ts";

/** Accounts are positions in `balances`. Any other position is an account that does not exist. */
export type Case = Readonly<{ balances: readonly number[]; from: number; to: number; amount: number }>;
export type Outcome = "throws" | Readonly<{ accepted: boolean; balances: readonly number[] }>;

const range = (from: number, to: number): number[] => Array.from({ length: to - from + 1 }, (_, i) => from + i);

function* transfers(values: readonly number[], third: readonly number[], amounts: readonly number[]): Generator<Case> {
  for (const a of values) for (const b of values) for (const c of third) {
    for (const from of [0, 1, 2, 3]) for (const to of [0, 1, 2, 3]) {
      for (const amount of amounts) yield { balances: [a, b, c], from, to, amount };
    }
  }
}

/** Every transfer in a bank of three accounts that hold from 0 to `max`, and two amounts that cannot be added exactly. */
export const smallBank = (max: number): Case[] => [...transfers(range(0, max), range(0, max),
  [...range(-1, max + 1), -Number.MAX_SAFE_INTEGER, Number.MAX_SAFE_INTEGER])];

/** Balances and amounts at the edges of 32 bits, 31 bits and what a double holds exactly. */
export function boundaries(): Case[] {
  const [u32, i32, safe] = [2 ** 32 - 1, 2 ** 31 - 1, Number.MAX_SAFE_INTEGER];
  return [...transfers([0, 1, i32, i32 + 1, u32 - 1, u32], [7],
    [-safe, -u32, -1, 0, 1, 2, i32, i32 + 1, u32 - 1, u32, u32 + 1, safe])];
}

/** What a transfer must do, written by hand and without looking at the rule. */
export function expected({ balances, from, to, amount }: Case, max: number): Outcome {
  const exact = balances.map(BigInt);
  const accepted = from < balances.length && to < balances.length && from !== to &&
    amount >= 1 && exact[from] - BigInt(amount) >= 0n && exact[to] + BigInt(amount) <= BigInt(max);
  if (accepted) {
    exact[from] -= BigInt(amount);
    exact[to] += BigInt(amount);
  }
  return { accepted, balances: exact.map(Number) };
}

function request(game: typeof bank, { balances, from, to, amount }: Case) {
  const id = (i: number) => `account ${i}`;
  const accounts = Object.fromEntries(balances.map((balance, i) => [id(i), balance]));
  const world = createWorld(game, { seed: 1, options: { accounts } });
  return { world, action: { type: "transfer", from: id(from), to: id(to), amount } as const };
}

export function inGame(game: typeof bank, one: Case): Outcome {
  const { world, action } = request(game, one);
  try {
    const { applied, world: { state } } = step(game, world, [action]);
    return { accepted: applied.length === 1, balances: Object.values(state.accounts) };
  } catch {
    return "throws";
  }
}

/** The promises that the game breaks in one of the cases, by ID. The engine sees a rule that throws. */
export function brokenPromises(game: typeof bank, cases: readonly Case[]): string[] {
  const broken = new Set<string>();
  const promises = game.invariants as ReturnType<typeof invariantsOf>;
  for (const one of cases) {
    const { world, action } = request(game, one);
    try {
      const { world: after, events, applied, rejected } = step(game, world, [action]);
      const played = { before: world.state, actions: [action], after: after.state, events, applied, rejected };
      for (const { id, when, step: check } of promises) if (when(played) && check(played) !== true) broken.add(id);
    } catch {
      broken.add("engine.steps-complete");
    }
  }
  return [...broken].sort();
}

/** All cases at once, because every start of the solver takes time. */
export function inFormulas(rule: Rule, cases: readonly Case[], solver: Solver): Outcome[] {
  const terms = cases.flatMap(({ balances, from, to, amount }) => {
    const before = balances.reduce((array, value, i) => `(store ${array} ${i} ${value})`, "((as const (Array Int Int)) 0)");
    const values = [before, balances.length, from, to, amount < 0 ? `(- ${-amount})` : amount].join(" ");
    return [`(finishes ${values})`, `(allowed ${values})`, ...balances.map((_, i) => `(select (after ${values}) ${i})`)];
  });
  const values = findValues(`(set-logic ALL)\n${ruleText(rule)}`, terms, solver);
  if (!values) throw new Error("the solver did not work out the cases");
  let at = 0;
  return cases.map(({ balances }) => {
    const [finishes, accepted] = [values[at++], values[at++] as boolean];
    const after = balances.map(() => values[at++] as number);
    return finishes ? { accepted, balances: after } : "throws";
  });
}
