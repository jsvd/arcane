# What a Check Shows

For [#114](https://github.com/jsvd/arcane/issues/114). Before you write "guaranteed", "always" or "verified", find your evidence in the table and claim no more than its row allows.

Three pages have the details: [Simulation](simulation.md#what-a-verdict-means) defines the verdicts, [Engine guarantees](audits/engine-guarantees.md) lists what is tested and what each command costs, and [Reviewing promises](reviewing-promises.md) says how CI notices a weaker promise.

## Which evidence supports which claim

Run everything from the repository root with Node 24.

| Evidence | Command or function | Says | You may claim | You may not claim |
| --- | --- | --- | --- | --- |
| Example or regression test | `node --test <file>`, `./scripts/run-tests.sh` | pass, fail | These inputs give these results | Anything about other inputs |
| Injected fault | `node scripts/check-faults.mjs <name>` | `caught` | The named test notices this mistake | That it notices others |
| Saved failure | `node scripts/replay-failure.mjs <file>` | `Reproduced`, `Regression` and [others](simulation.md#saved-failures) | This defect is still there, or has not come back in this game | That its cause is gone |
| Random play, a property test | `checkRandomPlay` | [Verdict](#read-the-whole-report) | It held in the games of this seed | That no game breaks it |
| Bounded exploration | `checkReachableStates` | Verdict | With `frontier 0`: it holds in every state from this start, with the dice of this seed | Anything about other starts, seeds or moves that were not listed |
| Goal search | `session.findActions` | `found`, `not-within-ticks`, `incomplete` | A shortest way, or none up to `maxTicks` | "Impossible", after `incomplete` |
| Scripted players | `compareCorpora` | Rates with 95% intervals | What a change does to these policies | That people find it fair or fun |
| Host parity | `node scripts/check-parity.mjs` | Same, or the first tick that differs | These runs are equal in Node and embedded V8 on this machine | Equality on systems [where it was not compared](audits/engine-guarantees.md#runtime-matrix) |
| The same games in a browser | `node scripts/check-browser.mjs` | Same as Node, or the first tick that differs | These runs are equal in the browser that it names | Equality in other browsers, or in [functions whose last digit is open](simulation.md#numbers) |
| Machine-checked proof | `node scripts/prove-transfer.mjs` | `proved`, `failed`, `unknown` | It holds in every case of the model, under the listed assumptions | Anything about code that the model does not describe |
| Model checking of Rust, optional | [`scripts/kani/check.sh`](audits/rust-model-checking.md) | `SUCCESSFUL`, `FAILED`, or it did not end | It holds for every number in the stated range and this number of corners | Anything about code that was replaced, or about a check that did not end |
| Recorded frame, rendered pixels, GPU time | [Three different things](rendering-philosophy.md#what-a-rendering-check-shows) | | | |
| Human playtest | Someone plays it | What they did and said | How it was for these people, in this build | That a rule is correct, or that others will agree |

No row replaces another. The transfer below has a proof and still needs its tests.

## Read the whole report

`passed-within-bounds` and `proved` are the only good verdicts. `failed`, `not-applicable` and `unknown` are not, and `assertPassed` throws for them. Then look at:

| In the report | Ask |
| --- | --- |
| `Limits`, `Explored` | Which seed, how many games or states? Is `frontier` 0? |
| `460 of 3827 cases` | In how many cases did the promise apply? |
| `Actions that never ran` | These were not tested, whatever the verdict says |
| `Assumptions` | What has to be true for the verdict to mean anything? |

## One check, and its failing control

The [key puzzle](../demos/key-puzzle/key-puzzle.ts) asks whether the player can get stuck. In the level `"key"` the chest holds a spare key. In `"gold"` it does not, and opening it wastes the only key. That level is the control: a check that passes both would be worthless.

```sh
node --input-type=module -e '
import { puzzle } from "./demos/key-puzzle/key-puzzle.ts";
import { checkReachableStates, reportText } from "./runtime/testing/index.ts";
for (const [chest, limits] of [["key", {}], ["gold", {}], ["key", { maxStates: 14 }]]) {
  console.log(reportText(checkReachableStates(puzzle, { seed: 1, options: { chest }, goal: (s) => s.escaped, ...limits })));
}'
```

Revision `1bc8667`, Node 24.24.0, Linux x64. The lines about getting stuck:

```
Limits: seed 1, maxStates 10000. Explored: states 59, steps 354, depth 11, frontier 0.
passed within these bounds: engine.goal-stays-reachable (revision 1, 59 of 59 cases). Every reachable state still has a way to the goal

Limits: seed 1, maxStates 10000. Explored: states 41, steps 246, depth 10, frontier 0.
FAILED: engine.goal-stays-reachable (revision 1, 41 of 41 cases). the goal cannot be reached any more. This is so in 8 of 41 states
  From seed 1, 5 steps:
  1. move direction="up"
  2. move direction="down"
  3. move direction="down"
  4. move direction="right"
  5. open lock="chest"

Limits: seed 1, maxStates 14. Explored: states 14, steps 64, depth 4, frontier 4.
Actions that never ran: open
UNKNOWN: engine.goal-stays-reachable (revision 1, 14 of 14 cases). limit: the limit of 14 states was reached. 4 of 14 states were not fully tried. Every game of up to 3 steps was covered
```

| Run | Say | Do not say |
| --- | --- | --- |
| 1 | From this start, with one action per step, the player cannot get stuck in the level `"key"`. All 59 states were visited | The puzzle is proved safe |
| 2 | The control fails as it should. Five steps lead into a dead end | The check finds every kind of mistake |
| 3 | The search stopped at 14 states. It did not try to open anything | It passed as far as it got |

The tests count the states [by hand on the map](../demos/key-puzzle/key-puzzle.test.ts), so the numbers do not rest on the search alone. The dead end is also kept as a [file](../demos/key-puzzle/failures/chest-takes-the-key.json).

## Not seen is not impossible

Who can end the encounter? The [manifest](simulation.md#observed-means-seen-not-complete) answers from two recorded runs:

```
$ arcane explain game.phase --writers --entry demos/roguelike/encounter-visual.ts
Seen to write state.game.phase:
  action:move  demos/roguelike/encounter.ts:110  runs escape  tests demos/roguelike/encounter.test.ts
  …
Unknown:
  game:roguelike-encounter: The rules were only seen in the listed runs. They may read, write and emit more
```

`system:enemies` is missing, and it does write the field: it sets `"dead"` when the hero has no HP left. The hero dies in neither run. Take one step right and then only draw the sword, and `explainChange` names `system:enemies` as the writer at tick 10. So write "no recorded run shows another writer", and never "only `action:move` writes it". For "cannot", read the rule, or declare an [invariant](simulation.md#invariants) and explore every state.

## The transfer: a proof and what it rests on

[The pilot](audits/verified-transfer.md) moves money between accounts. Its parts are easy to mix up:

| Part | Evidence | Where |
| --- | --- | --- |
| The rule, written as data and translated to formulas | **Proved** by Z3 5.5.0, for all balances from 0 to 2³²−1 and any number of accounts, under seven assumptions | [theorem.smt2](../demos/verified-transfer/theorem.smt2) |
| The interpreter, which is the code that runs | **Tested** on 15,104 cases against the formulas and against plain code. This is one of the assumptions | [Model and code](audits/verified-transfer.md#model-and-code) |
| The induction over the number of accounts | **Argued.** The solver checked both premises and not the last step | [The theorem](audits/verified-transfer.md#the-theorem) |
| `step`, Node, V8 and Z3 | **Tested or trusted** | [Assumptions](audits/verified-transfer.md#assumptions) |

Why the second row matters: one bank keeps the guards and has a hand-written `run`. The theorem stays true, and this bank still breaks when a balance passes 2,147,483,647. The prover answers `unknown` for it, because it did not make that code.

```
$ node scripts/replay-failure.mjs demos/verified-transfer/failures/wrapped-balance.json
demos/verified-transfer/failures/wrapped-balance.json: Reproduced: "conserves-total" breaks after 1 steps (1 before shortening): the total changed by -4294967296
```

**The solver is optional.** The tests, CI and new projects do not need it. CI reads the stored answers from [evidence.json](../demos/verified-transfer/evidence.json):

```
$ node scripts/check-promises.mjs
Bounded results, checked now. Cases outside these limits may still fail
  …
  key-puzzle-every-state: 5 promises passed, exhaustive, seed 1, maxStates 10000
Proofs, read from files and not run here
  bank-transfer-proof: proved. 11 promises, z3 5.5.0, 7 assumptions
```

**What invalidates it.** A change to any file with a hash in `evidence.json`, even a comment, makes the proof stale, and it counts as no result until it runs again. A change to `step` does **not** make it stale, because the engine is an assumption and not an input. Neither does a new Node version. After such a change the tests have to answer.

**Reviewing a change** starts with the `REVIEW` items of `node scripts/check-promises.mjs --against origin/main`. An unchanged name says nothing about an unchanged promise. The steps are in [Reviewing promises](reviewing-promises.md#reviewing).

## Can the next person change it?

The [engineering philosophy](engineering-philosophy.md#can-the-next-person-change-it) asks four questions about a change. Answers from one session are examples, like any other test.

The measurement is [#38](https://github.com/jsvd/arcane/issues/38): ten changes to one game, each in a fresh session, with acceptance tests that the session does not see. Its result is the tenth change compared with the first, and with the same game made without Arcane: time, tokens, changed lines, regressions, old saves that still load, and time to reproduce a defect. Setup is counted apart, and unfinished tasks count.

**It has been run once, and Arcane did not win.** All [three versions of the game](../scripts/trials/maintenance/README.md#the-pilot) came through ten changes without a mistake, and the one with Arcane took 1.43 times the tokens of plain TypeScript with a page of conventions. One run of each is a description and no proof, and the game was too small for any of them to fail. So "easy to change" is still the engine's goal and not a result.

## Reporting

```
Revision:    1bc8667, Node 24.24.0, Linux x64
Claim:       the player cannot get stuck in the key puzzle with a spare key
Check:       checkReachableStates, seed 1, options { chest: "key" }, maxStates 10000
Result:      passed-within-bounds, 59 states, frontier 0
Control:     options { chest: "gold" }: failed after 5 steps, as expected
Assumptions: one action per step. Rules read only the state
Skipped:     prove-transfer.mjs, because Z3 is not installed here
```

- Copy the result name. Do not translate `unknown` into "no problems found".
- Name every check that was skipped, stopped or cut short, with the reason. `run-gpu-tests.sh` exits with 77 and prints `SKIPPED` without a GPU. That is not a pass.
- Name the version of a tool that did the work, such as a solver, a graphics driver or the model of an agent.
- For a failure, give the file or the actions that repeat it.
