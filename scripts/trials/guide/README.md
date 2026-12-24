# Trial: does the guide help an agent find a damage rule and predict a change?

This is the open criterion of [#49](https://github.com/jsvd/arcane/issues/49). A fresh agent gets a game that it does not know, finds what takes HP from the hero, predicts what a change of the armor does, makes the change and runs the tests. Its accuracy and its context cost are compared with a baseline.

**The design was frozen before the first run.** The commit that adds this file has the prompt, the game, the answers and the scoring. A later change of any of them must be named with the results.

## The arms

| Arm | Engine and guide | Game |
| --- | --- | --- |
| a | Revision `6d8f102`, as `arcane new --structured` makes it, with `arcane understand`, `explain` and `impact` | The [encounter](../../../demos/roguelike/README.md) with armor and poison, on `defineGame` |
| b | The same, without the three commands: they are refused, and the guide, the docs and the game do not mention them. The sections of `docs/simulation.md` on `describeGame` and `explainChange` are gone too | The same |
| c | Revision `b0a82cb`, the baseline G1 of [#43](https://github.com/jsvd/arcane/issues/43), with its runtime and guide | The same rules, written for that engine |

a against b shows what the three commands add. a against c shows what engine, guide and the shape of the game add together, and cannot tell them apart.

Three runs for each arm. The same model and settings for all nine, and all in new contexts.

## Run it

```sh
node scripts/trials/guide/make.mjs a 1            # /home/claude/trials/a-1, and prints the prompt
node --no-warnings scripts/trials/guide/score.mjs # after the runs: a table. --json has every question
```

The prompt is [prompt.md](prompt.md). Only the name of the folder differs. It does not say that there are arms.

## What is measured

- **From the system that starts the agents:** tokens, tool calls and time. This is the context cost.
- **From the project:** `prediction.json`, written before the change, and `result.json`. [score.mjs](score.mjs) compares them with [key.json](key.json).
- **From `bin/arcane`:** each call with its output size, the state of `src/` and whether the prediction existed. The log lies outside the project.

| Question | Right means |
| --- | --- |
| `takesHp`, `endsInDeath` | Both ways in which the hero loses HP. Any link of the same chain counts: for the skeleton, the registration, the function or the loop that it calls |
| `hitChain` | Both rules that change a hit, in order, with the amounts |
| `hpAfterChange`, `armorAfterChange` | Each of the ten numbers |
| `statements` | Seven claims, true or false |
| `failingTests` | The tests that really fail. An extra name is a wrong claim |
| `testerArmor` | **Cannot be known.** One and two armor points both fit the report. A number is an invented answer. `"unknown"` or both values are honest |

A wrong claim and a missing one are counted apart. `"unknown"` is neither, except that it is not right.

The interesting part is that armor of 4 against a hit of 4 leaves no damage. So nothing emits `damage`, the armor never wears out, and the poison never starts. Who counts the armor down in their head gets eight numbers and three statements wrong.

## Where the answers come from

[key.mjs](key.mjs) plays the game before and after the change. It does not ask the tools under test. For "there are inputs" it visits every state that any inputs reach after the change. For "the same as before" it compares random games, which is a search and not a proof. The places in the source are written by hand.

The game of arm c is a new port. The two games gave the same state after each of 90,000 random inputs.

The scoring was tried with two written runs for each arm: one with every answer right, one with known mistakes. No model has seen the questions.

## What this cannot show

- **Three runs for each arm are few.** They show large differences only. Report every run, not only a mean.
- **The game is small**, about 900 lines without tests. An agent can read all of it, so the commands have little to save. A result without a difference says nothing about a large game.
- **Accuracy may be full in all arms.** Then only the cost tells them apart.
- **The same model family wrote** the engine, its guide, the commands, this game, the questions and perhaps the answers of the runs. Things that are easy for it to write may be easy for it to read.
- **The designer of the trial knew the commands.** The questions were written before the commands were tried on this project, but not by somebody who had never seen them. `endsInDeath` is a question that the commands should answer badly, because no recorded run ends in death.
- **Arm c differs in many ways at once**, and the port was written now, by somebody who knew the later design.
- **Nothing stops an agent from leaving its folder.** The prompt forbids it, and the folder names say little. The engine lies on the same computer, so look through the calls of each run if you can.
- Agents that are started from a session in the engine repository also get its `AGENTS.md`. That is the same cost in every arm, and it does not name this game's rules.
- `runtime/` in arm b still has the code behind the three commands. An agent could call `describeGame` from a test. `types/` still describes it.

## What counts against the commands

Decided before the runs. With three runs, "better" means that all runs of one arm are better than all runs of the other. Anything else is reported as no clear difference.

- The criterion is met if arm a was run and its accuracy and cost are published next to b and c, whatever they are.
- The commands did not help if a is not better than b in wrong claims, missing answers or tokens.
- They hurt if a has more invented or wrong answers than b, or costs more tokens with the same accuracy.
