# The run of the enemy experiment

For [#54](https://github.com/jsvd/arcane/issues/54). The [brief](../README.md) of #53 fixes the question, the limits and the seeds. This folder runs it. Nothing here changes the game.

## Run it

Each stage needs a commit of the one before, so the history shows the order.

```sh
node scripts/tune-enemy.mjs open        # measure the baseline again, note the files that must not change
node scripts/tune-enemy.mjs tune        # baseline, control and every proposal on the tuning seeds
node scripts/tune-enemy.mjs choose      # rank what passed
node scripts/tune-enemy.mjs held-out    # the chosen one on the held-out seeds, once
node scripts/tune-enemy.mjs check       # play all of it again and compare
```

| File | Holds |
| --- | --- |
| [proposals.json](proposals.json) | What to try, why, and what should happen. Written before any of it was played |
| [harness.ts](harness.ts) | Limits, order, ranking and the verdict. All that is known about a run is read from its log |
| [pursuit.ts](pursuit.ts) | The room as a game for `step`, for the engine's own tools |
| `run.jsonl` | The log: one line for each seed, with its four games, time and a hash of the complete trials |
| `protected.json` | Hashes of the game, its tests, goals and contracts, and the engine, from before the run |

**A proposal is two numbers and two sentences.** It has no field for a goal, a check, a seed or a file, and any other field is refused. Before and after every run the harness compares the protected files. One changed byte stops the experiment.

**Interruptions.** Every seed is written to the log before the next one is played. After a crash or a kill the same command goes on. The run that was cut off stays in the log, and so do its trials, its time and its attempt. A proposal is not played twice. The held-out seeds are not looked at twice, so a cut there ends the experiment without a recommendation.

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
