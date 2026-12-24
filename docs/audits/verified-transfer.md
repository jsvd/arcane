# A proved transfer: pilot and recommendation

For [#18](https://github.com/jsvd/arcane/issues/18). 24 December 2026. The rule moves money between accounts in a [game on `step`](../simulation.md). It returns a new state, as [RFC 1](../rfcs/0001-one-step.md) asks.

**Recommendation: defer.** Keep this example and its command. Do not add a rule language to the engine, and do not require a solver in CI. The [reasons](#recommendation) are below.

```sh
node scripts/prove-transfer.mjs                # needs Node 24, and Python with pip the first time
target/z3-5.5.0/bin/z3 demos/verified-transfer/theorem.smt2     # only the questions and the answers
```

## One rule, two uses

[rule.ts](../../demos/verified-transfer/rule.ts) holds the transfer as plain data: guards in order, then two new balances that are written together. It cannot hold a function.

```
                    ┌─ interpret.ts ─→ available() and run() ─→ step(bank, …)
rule.ts (one rule) ─┤                                             ▲  compared case by case
                    └─ encode.ts ────→ theorem.smt2 ───→ Z3 ──────┘
```

The promises are data too, and are used twice in the same way: as [invariants](../simulation.md#invariants) of the game and as questions for the solver.

## The theorem

For every number of accounts *n* ≥ 0, every balance *b(0 … n−1)* from 0 to 2³²−1, and all whole numbers *from*, *to* and *amount*. An account exists if its number is from 0 to *n*−1. *b′* is the balance after the action.

| Property | Claim |
| --- | --- |
| `engine.steps-complete` | The action does not throw. It reads and writes only accounts that exist, and every sum or difference that it works out is at most 2⁵³−1 in size, so a double holds it exactly |
| `refuses-unknown-payer`, `refuses-unknown-receiver`, `refuses-same-account`, `refuses-invalid-amount`, `refuses-insufficient-funds`, `refuses-overflow` | If *from* or *to* does not exist, *from* = *to*, *amount* ≤ 0, *amount* > *b(from)* or *b(to)* + *amount* > 2³²−1, the action is refused, so *b′* = *b* |
| `moves-the-amount` | In every other case it is accepted, with *b′(from)* = *b(from)* − *amount* and *b′(to)* = *b(to)* + *amount* |
| `leaves-others-alone` | *b′(a)* = *b(a)* for every other existing account *a* |
| `conserves-total` | *Σ b′* = *Σ b*, as whole numbers without a limit |
| `balances-in-range` | *b′(a)* is from 0 to 2³²−1 for every existing account *a*. So the next transfer starts from a state that the theorem covers |

The exact text is [theorem.smt2](../../demos/verified-transfer/theorem.smt2). Each property has two questions. `breaks` must be `unsat`: no case breaks it. `applies` must be `sat`: some case is covered. A rule that refuses everything therefore proves nothing about the total. The other properties speak about an action that finishes, and the first one says that it always does.

**Any number of accounts.** No question fixes *n*. Balances are an array without a size, and `other` stands for any account. Only the total needs more, because a solver has no sum over *n* items. So the formulas state how the sum over the first *k* accounts changes, `change(k)`, and Z3 checks the two premises of an induction: `total-base` for *k* = 0, and `total-step` from *k* to *k* + 1. That the premises give the claim for every *n* is the usual induction argument. **No tool checked that last step.**

## Assumptions

The report prints these. [prove.ts](../../demos/verified-transfer/prove.ts) holds the list.

| Assumption | Status |
| --- | --- |
| **The interpreter does what the formulas say** | **Tested, not proved.** See [below](#model-and-code) |
| Every balance is in range before the transfer | `setup` refuses others, and `balances-in-range` keeps it. A world that was edited or loaded is not checked |
| Finitely many accounts with one ID each, numbered in any order | True of the keys of an object. Argued, not checked |
| Induction over the number of accounts | Argued, not checked. Its premises are proved |
| One transfer per step, no systems, no reactions | The prover refuses a game with systems or reactions. Several transfers follow one by one, each from a covered state |
| `step` keeps the state when an action is refused | Tested by the engine |
| Z3, Node and V8 are correct | Trusted. Z3's proofs were not checked by another tool |

## Model and code

Z3 proves something about the formulas. The game runs the interpreter. Three checks connect them, and none of them is a proof.

| Check | Cases | Compared with | Needs Z3 |
| --- | ---: | --- | --- |
| Edges of 31, 32 and 53 bits | 6,912 | The formulas, and plain code written by hand | Only for the formulas |
| Every transfer in a bank of three accounts with 0 to 3 coins, unknown accounts included, and amounts from −1 to 4 and ±(2⁵³−1) | 8,192 | The same | Only for the formulas |
| Eleven broken rules, in a bank of up to 2 coins | 3,024 each | The formulas, throwing included. Also which promises break, against a [list made by hand](../../demos/verified-transfer/broken.ts) | Only for the formulas |

Two experiments show the gap:

- **Other code in the action.** [`handWrittenBank`](../../demos/verified-transfer/broken.ts) keeps the guards and replaces `run` with a version that uses `| 0`. The prover answers `unknown`, "the transfer runs code that was not made from a rule". The small bank passes. The edges find it, and it is saved in [wrapped-balance.json](../../demos/verified-transfer/failures/wrapped-balance.json).
- **A wrong interpreter.** With `| 0` in the interpreter's addition, all 24 answers of Z3 stay the same, because the rule did not change. The comparison finds the first difference at a balance of 2,147,483,647, and the command says that nothing is proved about the game. The fault `rule-runs-differently` repeats this for the tests.

## Mistakes in the rule

Each guard was deleted, two were swapped, and the new balances were changed. Z3 finds exactly the promises that the hand-made list names. Every counterexample is written as a bank and a request and played through `step`. It counts only if the game breaks the same promise. Otherwise the verdict is `unknown`.

| Mistake | What Z3 found |
| --- | --- |
| No check for two accounts | ann has 4 and pays herself 4. The credit overwrites the debit, and the total grows by 4. [Saved](../../demos/verified-transfer/failures/transfer-to-self.json) |
| One coin too many arrives | The total grows by 1. [Saved](../../demos/verified-transfer/failures/one-coin-too-many.json) |
| Room is checked before funds | Every result is right, but the check adds an amount of any size, so the sum may be rounded |

```sh
node scripts/replay-failure.mjs demos/verified-transfer/failures/*.json
```

A solver that times out, says `unknown`, prints an error or leaves out an answer proves nothing. Neither does one whose assumptions contradict each other. `--timeout 5` shows it. The [tests](../../demos/verified-transfer/verified-transfer.test.ts) cover each case with a pretend solver, so they need no Z3.

## Cost

Node 24.24 on a shared two-core machine with a load near 5.

| | Time |
| --- | ---: |
| Install Z3 5.5.0, once: a 40 MB download, 89 MB on disk in `target/` | 1.6 s |
| Z3 on `theorem.smt2`, 24 questions | 0.02 s |
| The whole command, first time | 12 s |
| The whole command, after a change | 10–11 s |
| The tests without Z3, part of the normal suite | 1.5 s |

Nothing is cached between runs, because the proof takes less time than starting Node. Almost all of the time goes into comparing the model with the code.

The other cost is code: about 540 lines for the rule, the interpreter, the encoding and the report. The transfer written by hand takes about ten.

**Pinned.** [z3-requirements.txt](../../scripts/z3-requirements.txt) names one version with the hash of each wheel. The command refuses another version. Only Linux x64 was tried. A normal build, the tests, CI and `arcane new` do not use it.

**After a deliberate rule change,** a test fails until `node scripts/prove-transfer.mjs --write` has written the new theorem. Review its difference like code. A removed promise or a narrower condition shows there. The same command writes `evidence.json`, from which CI can tell whether the proof is still about the current files. See [Reviewing promises](../reviewing-promises.md).

## A solver or a deductive tool

Only Z3 was run. Dafny and Lean were **not reachable in this environment**: the network refused their download hosts. Their columns come from general knowledge and are **unverified**.

| | Z3 with SMT-LIB (run) | Dafny (unverified) | Lean (unverified) |
| --- | --- | --- | --- |
| Finding the proof | Automatic for this rule | Mostly automatic, with contracts. It uses a solver such as Z3 | Written by hand, with tactics for arithmetic |
| A total over any number of accounts | Split by hand into two premises | A recursive sum and a lemma, with the induction checked too | The same, with library sums |
| A wrong rule | A concrete case to play | A failed line, and a case that may need work to read | An open goal. No case by itself |
| What has to be trusted | All of Z3 | The verifier and its solver | A small kernel |
| Connection to the game | Our interpreter and encoding | Its own language. It can produce JavaScript, which would replace the interpreter | Its own language. A translation is still needed |
| Installing | A Python package | A .NET program | A toolchain, and a large library for sums |

Z3 fits because a transfer is a case split over linear arithmetic, and because a counterexample can be played. A deductive tool would close the induction, which is the smallest gap here. The largest one, between model and TypeScript, would stay or move to another translator.

The npm registry also lists LemmaScript, which describes itself as making Dafny or Lean from annotated TypeScript. That would address the larger gap. It was not run, because it needs those tools. The papers that #18 links were not read either.

## Recommendation

**Defer.** The method works and is cheap to run. It does not yet pay for itself:

- **It covers too little.** None of the 19 actions in the engine's games on `step` can be written in this rule language: breakout, card battler, key puzzle, both roguelikes, sokoban, the hunt in the ruin and the structured template. They use positions, surfaces, lists, dice and phases.
- **It found no mistake that the tests miss.** All eleven show up in a bank of up to 2 coins, without a solver. The proof adds the claim for all other balances and numbers of accounts. Writing the formulas did raise one question that the first tests did not ask, whether a sum can be rounded.
- **The tests stay necessary.** The weakest link is the translation, and only the comparison looks at it.

**What to use instead:** invariants with `checkRandomPlay` or `checkReachableStates`, a rule with a small limit tried out completely, and plain code for the edges.

**Reconsider when one of these is true:**

- A game has a rule whose failure is expensive and whose numbers cannot be tried out, such as trade between players.
- Three rules in real games fit such a language without bending them.
- A tool that checks TypeScript itself can be installed and proves this transfer from its source.

**What deferral means for other work:**

- [#20](https://github.com/jsvd/arcane/issues/20) can use this pilot as its one example of a proof: `theorem.smt2`, the list of assumptions and the pinned version are what has to be reviewed. It should not make a solver a required check.
- [#54](https://github.com/jsvd/arcane/issues/54) cannot claim proofs for rule variants. Its evidence is tests and bounded search.
