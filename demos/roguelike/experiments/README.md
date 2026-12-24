# Enemy experiment: room to disengage

This is the brief for [#53](https://github.com/jsvd/arcane/issues/53). It fixes the goals, limits and seeds before anyone tunes the skeleton. [#54](https://github.com/jsvd/arcane/issues/54) runs the experiment. No candidate has been tried yet.

**Design intent.** Players should get more chances to break away from a skeleton, and the skeleton should stay dangerous. At the baseline it follows at the hero's own speed and never loses ground, so a hero who runs in the open cannot get away.

[skeleton-disengage.json](skeleton-disengage.json) is the full record. This page explains it. If the two differ, the JSON file wins.

## Scope

One encounter: the 12 × 7 room from [#43](../README.md), one hero, one skeleton, stairs at (5,4), no equipment or Focus. A seed picks the two start tiles and the random policy's moves. The skeleton starts 3 to 7 steps away, each distance equally likely. A candidate changes two values and passes them to `movePlayer`:

| Parameter | Meaning | Baseline | Permitted |
| --- | --- | ---: | --- |
| `alertRadius` | The skeleton ignores a hero farther away than this | 6 | 4, 5, 6 |
| `restEvery` | It skips its pursuit step on turns divisible by this, but still attacks. 0 means never | 0 | 0, 2, 3, 4 |

That leaves 11 candidates. Health, attack, the room, the policies and the thresholds are not parameters. The defaults keep the original game. Saves do not store the rules, so the runner must pass the same rules after a load.

## Hard checks and minimum threat

A candidate that fails any of these is rejected, whatever its other scores.

| Check | What must hold |
| --- | --- |
| `save-roundtrip` | On every turn, a save loads to the same state and plays on in the same way |
| `legal-movement` | Every turn moves each living actor at most one step, onto a free walkable tile |
| `winning-witness` | Every seed has a recorded win that replays to the same final state |
| Minimum threat, standing still | The skeleton still hits a hero who waits, on at least 40% of the seeds where the baseline does |
| Minimum threat, careless play | It still deals at least 50% of the baseline damage to random and stairs-first play |

A check with no cases is inconclusive, never a pass. The checks cover the turns that were played. They prove nothing about other inputs.

The 40% limit matches the permitted radii. A radius of 4 should still catch about half of the heroes that a radius of 6 catches, and a radius of 3 about a quarter. Both limits are design judgements.

## Preferences

The primary metric is **disengage share**. The `break-away` policy walks up to the skeleton, then runs. The metric is the share of contacts where the hero then gets four or more steps away from a living skeleton. Contact means the two are adjacent at the end of a turn.

Turns to contact, escape share and damage are reported beside it. They never rank a candidate, because of the control below.

## The passive control

The control is a skeleton that never acts (`alertRadius` 0). It is outside the permitted values on purpose. These numbers come from the real game on the 64 baseline seeds. The first three rows cover 128 trials: 64 random and 64 stairs-first.

| Measurement | Baseline | Passive | Looks better |
| --- | ---: | ---: | --- |
| Mean turns to contact (none counts as 60) | 11.8 | 43.4 | Passive |
| Escapes: stairs reached, skeleton alive | 29% | 66% | Passive |
| Mean damage taken | 7.2 | 0 | Passive |
| Disengage share | 0 of 64 | 59 of 59 | Passive |
| Hard checks | 3 pass | 3 pass | Neither |
| Hits a hero who stands still | 54 of 64 | 0 of 64 | |
| Damage share kept | 100% | 0% | |
| **Minimum threat** | **pass** | **fail** | |

Every preference favours a skeleton that has stopped being an enemy, including the primary metric. Only minimum threat rejects it. On 5 seeds the passive skeleton is never reached, because the policy steers around the stairs and gets stuck.

```sh
node scripts/measure-enemy-control.mjs   # 512 trials; fails if these numbers change
node --test demos/roguelike/experiments/*.test.ts
```

## Seeds, budget and stopping

| Set | Seeds | Use |
| --- | ---: | --- |
| Baseline | 64 | Measure the baseline and the control. Already played |
| Tuning | 64 | Compare candidates. Not played yet |
| Held-out | 128 | Judge the one selected candidate, once. Not played yet |

No two seeds in any set share a start, so held-out results are not repeats of tuning starts.

The budget is 6 attempts, 60 turns per trial, 3,072 trials and 600 seconds. The trial limit is exactly what the full plan needs. The control run above took 13 s of CPU time for 512 trials on a shared two-core machine.

The run stops at the first of these: the recorded numbers do not reproduce, the attempts or the budget run out, the held-out evaluation finishes, or the description changes. A rejected or crashed proposal uses an attempt.

The result is **inconclusive**, with no recommendation, when any of these holds:

- Fewer than 80% of seeds reach contact in both runs.
- The 95% interval for the held-out effect includes zero, or the effect is below 0.2.
- The baseline shows no threat to compare with.
- A hard check has no cases or does not finish.
- A limit stops the run before the held-out evaluation ends.

## What the metrics cannot answer

A person has to play for these. Play the baseline and the candidate from the same start, without being told which is which.

1. When you got away, did it feel earned, or did the skeleton seem to give up? What told you?
2. Could you tell when the skeleton was about to pause, and did you plan a move around it?

The policies are simple scripts, and a high disengage share does not show that the game is more fun.

## Revision

`revision` is a hash of the file's content. The [loader](experiment.ts) compares it with the content and with the revision that a reviewer approved. That second value is pinned in the [test](experiment.test.ts), so an edit to the file alone is rejected. The hash finds changes. It does not stop someone who edits both places, so review any change to the pin.

To change the experiment, edit the JSON file, run the test to get the new hash, update both places and choose new held-out seeds if the old ones were played. Bump a policy's version when it chooses differently. The recorded measurements catch a missed bump that changes the baseline results.

## Evidence this needs from other work

| Issue | Needed for |
| --- | --- |
| [#16](https://github.com/jsvd/arcane/issues/16) | Check ids, versions, case counts and a verdict that separates pass, fail and inconclusive. The small version here should move to that registry |
| [#20](https://github.com/jsvd/arcane/issues/20) | Showing a changed check, limit or seed set as a review item, and marking old results as stale |
| [#24](https://github.com/jsvd/arcane/issues/24) | A batch runner with paired per-seed results, uncertainty, revisions, and crashes kept apart from turn limits. It is [here](../../../docs/simulation.md#comparing-versions-of-a-game), and [plays the same trials](corpus.test.ts). `estimateMean(differences, { seed: 53 })` gives the registered interval |
| [#38](https://github.com/jsvd/arcane/issues/38) | Time, tokens and changed lines for every attempt, including rejected ones |
