# The run of the enemy experiment

For [#54](https://github.com/jsvd/arcane/issues/54). The [brief](../README.md) of #53 fixes the question, the limits and the seeds. This folder runs it. Nothing here changes the game.

**Result: the rules of the brief recommend `pause-4`, and a person still has to decide.** With it the skeleton takes no step in every fourth turn. On the held-out seeds every scripted hero got away, 128 of 128, and none did in the original. But that took 19 turns of running on average, in a room whose stairs are 5 turns away. The scores cannot tell whether anyone would notice, and even less whether it is more fun.

```sh
node scripts/tune-enemy.mjs page --out dist/skeleton    # the page for the decision, and the blind playtest beside it
```

Put the folder on a web server with `https`. The page fits on a phone, and its button opens the [playtest](playtest-visual.ts): both versions from the same point, called A and B by chance, until **Reveal**. **Start here** makes the current turn the point where both start.

## Run it

Each stage needs a commit of the one before, so the history shows the order.

```sh
node scripts/tune-enemy.mjs open        # measure the baseline again, note the files that must not change
node scripts/tune-enemy.mjs tune        # baseline, control and every proposal on the tuning seeds
node scripts/tune-enemy.mjs choose      # rank what passed
node scripts/tune-enemy.mjs held-out    # the chosen one on the held-out seeds, once
node scripts/tune-enemy.mjs check       # play all of it again and compare
```

To look closer, and to end it:

```sh
arcane dev demos/roguelike/experiments/run/playtest-visual.ts                       # the playtest in a window
node scripts/tune-enemy.mjs compare --seed 3001 --player random-legal --turn 3      # two branches from one turn, and why they part
node scripts/check-enemy-page.mjs /tmp/pictures                                     # page and playtest at the size of a phone, in Chromium
git apply demos/roguelike/experiments/run/pause-4.patch                             # only after a person decided to
git rm -r demos/roguelike/experiments/run scripts/tune-enemy.mjs scripts/tune-enemy.test.mjs scripts/check-enemy-page.mjs   # discard all of it
```

The game does not know about this folder. To discard it, also take its lines out of the code map.

| File | Holds |
| --- | --- |
| [proposals.json](proposals.json) | What to try, why, and what should happen. Written before any of it was played |
| [harness.ts](harness.ts) | Limits, order, ranking and the verdict. All that is known about a run is read from its log |
| [pursuit.ts](pursuit.ts) | The room as a game for `step`, for the engine's own tools |
| [findings.ts](findings.ts), [page.ts](page.ts) | The games to show, the numbers beside the scores, and the page |
| [playtest.ts](playtest.ts), [playtest-visual.ts](playtest-visual.ts) | The blind comparison, and its picture |
| [pause-4.patch](pause-4.patch) | Would change the encounter. It is not applied |
| `run.jsonl` | The log: one line for each seed, with its four games, time and a hash of the complete trials |
| `protected.json` | Hashes of the game, its tests, goals and contracts, and the engine, from before the run |

**A proposal is two numbers and two sentences.** It has no field for a goal, a check, a seed or a file, and any other field is refused. Before and after every run the harness compares the protected files. One changed byte stops the experiment.

**Interruptions.** Every seed is written to the log before the next one is played. After a crash or a kill the same command goes on. The run that was cut off stays in the log, and so do its trials, its time and its attempt. A proposal is not played twice. The held-out seeds are not looked at twice, so a cut there ends the experiment without a recommendation.

## Results

Tuning, 64 seeds. The interval belongs to the paired difference from the original.

| Proposal | Radius, rest | Expected to get away | Got away | Waiting heroes hit | Damage kept | |
| --- | --- | --- | --- | ---: | ---: | --- |
| Original | 6, never | | 0 of 64 | 100% | 100% | |
| Control, never acts | 0, never | | 59 of 60 | 0% | 0% | Rejected: no threat |
| `pause-4` | 6, 4 | 30 to 60% | 64 of 64 (no spread) | 100% | 113% | **Chosen** |
| `pause-3` | 6, 3 | 60 to 95% | 91% (83 to 97) | 100% | 115% | |
| `pause-2` | 6, 2 | 90 to 100% | 64 of 64 (no spread) | 100% | 113% | Tie, tried later |
| `short-sight` | 4, never | 0% | 0 of 63 | 42% | 87% | No effect |
| `half-asleep` | 4, 2 | 90 to 100% | 63 of 63 (no spread) | 42% | 101% | Tie, tried later |
| `nearly-blind` | 3, 3 | | | | | Refused, not played |

All played versions passed the three hard checks. Held-out, 128 seeds, once:

| | Original | `pause-4` | Change |
| --- | ---: | ---: | --- |
| Got away after contact | 0 of 128 | 128 of 128 | +100 points. All pairs changed alike, so the bootstrap has no spread. One group alone: 97% or more |
| Waiting heroes hit | 102 | 102 | 100% kept, 40% needed |
| Damage to random and stairs-first play | 7.73 | 8.08 | 104% kept, 50% needed |
| Hard checks | pass | pass | 15,776 and 15,162 turns, 128 wins each |

**These numbers were looked up afterwards.** They explain, and they decided nothing:

| Turns from contact to getting away | Mean | Range | Seeds |
| --- | ---: | --- | --- |
| `pause-4` | 19.2 | 9 to 38 | Held-out |
| `pause-4` | 18.4 | 9 to 37 | Tuning |
| `pause-3` | 10.6 | 7 to 18 | Tuning |
| `pause-2` | 6.8 | 5 to 14 | Tuning |
| `half-asleep` | 6.6 | 5 to 14 | Tuning |

- **The primary metric was full.** It asks whether a hero gets away within 60 turns, and not how soon. Three candidates reached 100%, so the order of the attempts decided. `pause-2` frees a hero in little more than a third of the time, and the brief cannot prefer it.
- **My expectations were wrong twice.** `pause-4` did far better than expected, because the runner goes around the room again and again. And I expected every pause to lower the damage to careless play. It did not: on the held-out seeds the total rose by 4%, which can be chance. A hero who moves at random loses 1.2 HP more with `pause-4` (0.3 to 2.0) and kills the skeleton less often, in 55% of the games instead of 70%. One who heads for the stairs loses 0.5 HP less (0.3 to 0.7).
- **Nobody has to run here.** Two hits kill the skeleton, and it hits back once, for 4 of 20 HP. The brief measures running, and a person may prefer to fight.

The rule for the games to show gave rooms 1 to 3 of the playtest:

| Version | Win | Loss | Strange |
| --- | --- | --- | --- |
| Original | Seed 3001, stairs-first, turn 3, unhurt. The same in both | Seed 3013, random, dead in turn 15 | Seed 3052, random, dead in turn 14. With `pause-4` it kills the skeleton |
| `pause-4` | The same game | Seed 3001, random, dead in turn 17 | The same as its loss. In the original that hero kills the skeleton and wins in turn 44 |

## What the patch would cost

[pause-4.patch](pause-4.patch) changes the encounter and its viewer, and not the generated dungeon, which the experiment never played. It was applied in a copy. **23 of the 132 other tests of the roguelike failed there**, because the encounter is the engine's reference: its trace, manifest, saved failure and the examples of other tools have its numbers. The hero of the damage route is not hit any more. Tests outside `demos/roguelike` were not run with it. So applying means new expected values in all of these, and a new brief before another experiment.

## Costs

| | |
| --- | --- |
| Trials | 2,816 of 3,072: 1,792 on the tuning seeds and 1,024 on the held-out ones |
| Time | 119 of 600 s, on two shared cores with a load near 8 |
| Attempts | 6 of 6: five played, one refused |
| Changed lines of the game | 0. The patch has 10 lines added and 7 removed |
| Repeats | 512 games before the start, and every game twice more in `check` |
| Tokens | Not measured. See deviation 6 |

Candidate revisions: every start in the log has the commit and the rules.

## What the engine lacked

- **No reason for a thing that did not happen.** `compare` explains why the skeleton moved in one branch. For the rest it says "No rule changed it". `restEvery` would have to emit an event.
- **A browser build takes no JSON imports**, so the playtest repeats a few values of the brief and a test compares them.
- **Corpora are compared by game ID, and branches need another ID or revision.** So the rules are packed into the revision number.
- **`playCorpus` has no limit for the whole run and no log.** Attempts, budget and going on after an interruption are in [harness.ts](harness.ts). It is small, and one experiment is not enough to make it a part of the engine.
- **No second metric for a tie**, and nothing that warns when a metric is full. That is a gap in the brief. The next one should count turns.

## Deviations from the brief

Written on 24 December 2026, before any candidate was played. The brief still fits the engine at `6d8f102`: its measurements come out again, and its content has the approved hash. These points it leaves open:

1. **All pairs change in the same way.** The brief registers a percentile bootstrap. If every difference is equal, its interval is that one value. `estimateMean` gives no interval there, because no spread was seen. The verdict follows the brief. The report has to say it when this happens.
2. **Repeats are not trials.** The first stopping rule needs 512 games on the baseline seeds, and `check` plays everything again. The plan of the brief needs exactly its 3,072 trials without them, so they cannot be meant. They are reported apart.
3. **A baseline or control that is cut off** uses one attempt, like every interrupted run, and is played again. A proposal that is cut off is not.
4. **Time** is that of playing and checking. The breaks between stages do not count.
5. **Few contacts on the tuning seeds** do not keep a candidate out of the ranking. The brief lists that rule for the result, so it is applied to the held-out seeds.
6. **Tokens** ([#38](https://github.com/jsvd/arcane/issues/38)) cannot be measured from inside a session. Time and changed lines can.

7. **What the proposer knew.** The [table of the encounter](../../README.md#other-rules-for-the-skeleton) shows six turns with a radius of 4, from an example for another tool. The brief itself says that a radius of 4 should catch about half of the waiting heroes. Nothing else about a candidate was known when the proposals were written.

**The games that the report shows** are picked by rule, so that nobody can pick nice ones. All come from the held-out seeds, or from the tuning seeds if there was no choice. For each version:

- **A win:** the first seed that the stairs-first player wins.
- **A loss:** the first seed on which the random player dies.
- **A strange game:** the seed and player, without the one who stands still, where this version cost the hero the most HP compared with the other one. The first one on a tie.
