# Reviewing Promises

For [#20](https://github.com/jsvd/arcane/issues/20). Someone who repairs a failed check can weaken it by accident: delete the invariant, add a `when`, play fewer games, assume more. All tests then pass. So CI compares what is promised with a reviewed copy.

```sh
node scripts/check-promises.mjs                        # run the checks and compare with the copy
node scripts/check-promises.mjs --write                # after a deliberate change: write the copy
node scripts/check-promises.mjs --against origin/main  # what a reviewer has to look at
```

The copy is [promises.json](../scripts/promises/promises.json). The checks are listed in [checks.ts](../scripts/promises/checks.ts).

## What is recorded

| Part | Holds |
| --- | --- |
| `actions` | The arguments an action accepts, the text of `available`, and `choices`. They decide which inputs a check tries |
| `promises` | ID, revision and description, the text of the predicate, and `when`, the cases it applies to |
| `checks` | Method, tool and its version, options, limits, assumptions, and the verdict of each promise |
| `skipped` | What is not checked, and why |
| `tests` | Each fault of [check-faults.mjs](../scripts/check-faults.mjs) with the ordinary tests that must notice it |

The engine's own tools have no version here. They are those of the same commit.

## Three kinds of evidence

| Kind | Where it runs | What a pass says |
| --- | --- | --- |
| Ordinary tests | The jobs for tests and for faults | The written examples behave as stated |
| Bounded results | The job for promises, every time | Nothing broke within the recorded limits |
| Proofs | On someone's machine. CI reads the file with the answers | It holds in every case, under the listed assumptions |

CI needs no solver, as the [pilot](audits/verified-transfer.md#recommendation) recommends. `prove-transfer.mjs --write` stores the report in [evidence.json](../demos/verified-transfer/evidence.json) with a hash of every file that the proof depends on. When one of them changes, even in a comment, the proof is **stale** and counts as no result until it runs again.

The engine is not among those files. That `step` does what the proof expects is one of its assumptions.

## What fails and what is shown

| What happened | CI |
| --- | --- |
| A required check fails, throws, runs out of time or never applies | Fails. `--write` refuses too |
| The evidence of a proof is missing or damaged | Fails. `--write` refuses too |
| The code and the copy differ, in either direction | Fails until the copy is written |
| The copy was written and something was removed, changed or limited | Passes, with a `REVIEW` item as a warning on the pull request and on the summary page |
| Files with the rules of a check changed, and the copy did not have to | Passes, with a `REVIEW` item. Older results do not count for the new rules, and the check ran again |
| A stale proof was written as stale | Passes, with a `STALE` warning in every run until it is proved again |

`more` marks what was only added: a promise, a check, a fault, or a higher limit.

## Changing a rule on purpose

1. Change the rule. Raise the game's `revision` if old recordings play differently, and the invariant's if its meaning changed.
2. Run `node scripts/check-promises.mjs`. A check that fails now has found a broken promise. Fix the rule, or change the promise in the code. Do not lower a limit to get past it.
3. If the rule of the bank transfer changed, run `node scripts/prove-transfer.mjs --write`. Without a solver, leave the proof stale and say so.
4. Run `node scripts/check-promises.mjs --write` and read the diff of `promises.json`. Commit it with the rule.
5. In the pull request, say why each `REVIEW` item is right.

To stop a check, remove it from `checks.ts` and add the reason to `skipped`. Both show up as items.

After a merge conflict in `promises.json`, take either side and write it again. Then look at `--against origin/main`, not at the conflict.

## Reviewing

Read the `REVIEW` items before the code. For each one, ask what could break now without a check noticing. An item without a reason in the pull request is a reason to ask.

An item says that something changed. It does not say whether the promise became weaker, because the command compares text and not meaning.

## Limits

- **The same text is not the same promise.** A predicate may call a function that changed. The changed files are listed, and somebody has to read them. Files in `runtime/` are not listed, because every check depends on them.
- **A name proves nothing.** An unchanged ID and revision only say that nobody changed them.
- **The copy is not a lock.** Whoever can change a rule can also run `--write`, change this command or edit `evidence.json`. That is visible in the diff, and a person has to look.
- **Only games in `checks.ts` are covered.** A new game with invariants has to be added by hand.
- **Cases are not recorded.** How many states or steps a check saw changes with every rule, so it is only in the report. A setup that makes a promise apply in fewer cases shows up as a changed file. Applying in none fails.
- **Only the last commit is compared after a direct push to main.** A pull request is compared as a whole.
