import { describe, it, assert } from "../../runtime/testing/harness.ts";
import { defineGame } from "../../runtime/sim/index.ts";
import type { AnyGame } from "../../runtime/sim/types.ts";
import { checkRandomPlay } from "../../runtime/testing/random-play.ts";
import { compareInventories, createInventory, describeCheck, describeRules } from "./inventory.ts";
import type { Inventory } from "./inventory.ts";

/** A vault that only takes coins. Each test changes one thing about it. */
const vault = defineGame({
  id: "vault",
  revision: 1,
  setup: () => ({ coins: 0 }),
  actions: {
    add: {
      description: "Put coins in",
      args: { size: ["small", "large"] },
      available: ({ coins }) => coins < 5 || "The vault is full",
      run: ({ coins }, { size }) => ({ coins: coins + (size === "small" ? 1 : 10) }),
    },
  },
  invariants: [
    { id: "not-negative", revision: 1, description: "There is no debt", state: ({ coins }) => coins >= 0 || "debt" },
    { id: "fits", revision: 1, description: "At most 100 coins", state: ({ coins }) => coins <= 100 || "too many" },
  ],
});
const [notNegative, fits] = vault.invariants!;

type Parts = Parameters<typeof createInventory>[0];

function inventoryOf(game: AnyGame = vault, limits = {}, change: (parts: Parts) => Partial<Parts> = () => ({})): Inventory {
  const report = checkRandomPlay(game, { seed: 1, runs: 5, steps: 10, ...limits });
  const parts = {
    ...describeRules(game),
    checks: { "vault-random-play": describeCheck(report) },
    skipped: { sound: { reason: "There is no device" } },
    tests: { "lost-coin": { breaks: "A coin is lost", caughtBy: ["vault.test.ts > keeps coins", "vault.test.ts > counts"] } },
  };
  return createInventory({ ...parts, ...change(parts) });
}

const reviewed = inventoryOf();
const changesTo = (after: Inventory) => compareInventories(reviewed, after).map(({ kind, text }) => `${kind}: ${text}`);
const withInvariants = (...invariants: unknown[]) => inventoryOf({ ...vault, invariants } as AnyGame);

/** Each pattern must match one line, and no line may be left over. */
function assertChanges(after: Inventory, patterns: readonly RegExp[]): void {
  const lines = changesTo(after);
  assert.equal(lines.length, patterns.length, lines.join("\n"));
  patterns.forEach((pattern, i) => assert.match(lines[i], pattern));
}

describe("The review list", () => {
  it("is empty when nothing changed, for any order of the rules", () => {
    assertChanges(withInvariants(fits, notNegative), []);
  });

  it("names a promise that was removed, and the check that lost it", () => {
    assertChanges(withInvariants(notNegative), [
      /^review: promise "vault\/fits" was removed[^]*At most 100 coins/,
      /^review: check "vault-random-play": removed from results\.passed-within-bounds\n    fits$/,
    ]);
  });

  it("shows a promise that applies to fewer cases, although its name and revision are the same", () => {
    const some = { ...fits, when: ({ coins }: { coins: number }) => coins > 3 };
    assertChanges(withInvariants(notNegative, some), [
      /^review: promise "vault\/fits": applies to fewer cases[^]*coins > 3/,
      /^review: promise "vault\/fits": its revision is still 1\./,
    ]);
  });

  it("shows a changed predicate and does not say what it means", () => {
    const loose = { ...fits, state: ({ coins }: { coins: number }) => coins <= 1000 || "too many" };
    assertChanges(withInvariants(notNegative, loose), [
      /^review: promise "vault\/fits": state changed\n    before: [^]*<= 100 [^]*after: [^]*<= 1000 /,
      /its revision is still 1\./,
    ]);
    // With a new revision, only the change itself is left to read.
    assertChanges(withInvariants(notNegative, { ...loose, revision: 2 }), [/revision changed/, /state changed/]);
  });

  it("shows inputs that are no longer accepted", () => {
    const { add } = vault.actions;
    assertChanges(inventoryOf({ ...vault, actions: { add: { ...add, args: { size: ["small"] } } } } as AnyGame), [
      /^review: action "vault\/add": removed from args\.size\n    large$/,
    ]);
    assertChanges(inventoryOf({ ...vault, actions: { add: { ...add, available: () => "Closed" } } } as AnyGame), [
      /^review: action "vault\/add": available changed/,
    ]);
  });

  it("tells a lower bound from a higher one", () => {
    assertChanges(inventoryOf(vault, { runs: 4 }), [/^review: .*limits\.runs is lower\n    before: 5\n    after:  4$/]);
    assertChanges(inventoryOf(vault, { runs: 6 }), [/^more: .*limits\.runs is higher/]);
    // Stopping after a while is a bound too.
    assertChanges(inventoryOf(vault, { timeLimitMs: 60_000 }), [/^review: .*limits\.timeLimitMs is lower\n    before: nothing/]);
    // One seed is not less than another.
    assertChanges(inventoryOf(vault, { seed: 0 }), [/^review: .*limits\.seed changed/]);
  });

  /** The inventory with some fields of its check replaced. */
  const withCheck = (fields: Record<string, any>) =>
    inventoryOf(vault, {}, ({ checks }) => ({ checks: { "vault-random-play": { ...checks["vault-random-play"], ...fields } } }));
  const old = reviewed.checks["vault-random-play"] as Record<string, any>;

  it("shows assumptions that came and went", () => {
    assertChanges(withCheck({ assumptions: [...old.assumptions, "Nobody steals"] }), [/^review: .*added to assumptions\n    Nobody steals$/]);
    assertChanges(withCheck({ assumptions: old.assumptions.slice(1) }), [/^review: .*removed from assumptions/]);
  });

  it("shows another tool, a result that is stale and a check that is gone", () => {
    assertChanges(withCheck({ tool: "z3 5.5.1" }), [/^review: .*tool changed\n    before: arcane\.random-play\n    after:  z3 5\.5\.1$/]);
    assertChanges(withCheck({ results: { stale: old.results["passed-within-bounds"] } }), [
      /^review: .*removed from results\.passed-within-bounds/, /^review: .*added to results\.stale/,
    ]);
    assertChanges(inventoryOf(vault, {}, () => ({ checks: {} })), [/^review: check "vault-random-play" was removed/]);
  });

  it("shows new gaps, and lost faults or tests that catch them", () => {
    assertChanges(inventoryOf(vault, {}, () => ({ skipped: {} })), [/^more: skipped check "sound" was removed/]);
    assertChanges(inventoryOf(vault, {}, ({ skipped }) => ({ skipped: { ...skipped, proof: { reason: "No time" } } })),
      [/^review: skipped check "proof" is new\n[^]*No time/]);
    assertChanges(inventoryOf(vault, {}, () => ({ tests: {} })), [/^review: fault for the ordinary tests "lost-coin" was removed/]);
    assertChanges(inventoryOf(vault, {}, ({ tests }) => ({ tests: { "lost-coin": { ...tests["lost-coin"], caughtBy: ["vault.test.ts > counts"] } } })),
      [/^review: .*removed from caughtBy\n    vault\.test\.ts > keeps coins$/]);
  });

  it("does not ask for a review of something that is only added", () => {
    const more = { id: "whole", revision: 1, description: "Coins are not cut", state: ({ coins }: { coins: number }) => Number.isInteger(coins) || "cut" };
    assertChanges(withInvariants(notNegative, fits, more), [
      /^more: promise "vault\/whole" is new/, /^more: check .*added to results\.passed-within-bounds\n    whole$/,
    ]);
  });
});
