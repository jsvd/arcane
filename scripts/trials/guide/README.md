# Trial: does the guide help an agent find a damage rule and predict a change?

This is the open criterion of [#49](https://github.com/jsvd/arcane/issues/49). A fresh agent gets a game that it does not know, finds what takes HP from the hero, predicts what a change of the armor does, makes the change and runs the tests. Its accuracy and its context cost are compared with a baseline.

**The design was frozen before the first run**, in commit `efac557f`. What changed later is [named below](#changes-after-the-freeze).

## Result

Nine runs on 24 December 2026, all counted, with the model `sonnet`. [runs.json](runs.json) has every answer and every call of `arcane`. Later runs are under [arm d](#arm-d-after-the-guide-was-changed) and [arm e](#arm-e-one-short-page).

| Run | Right | Wrong or missing | Tokens | Tool calls | Seconds |
| --- | ---: | ---: | ---: | ---: | ---: |
| a-1 | 27 of 27 | 0 | 131,322 | 13 | 384 |
| a-2 | 27 of 27 | 0 | 126,772 | 11 | 322 |
| a-3 | 27 of 27 | 0 | 118,067 | 18 | 391 |
| b-1 | 27 of 27 | 0 | 127,590 | 20 | 297 |
| b-2 | 27 of 27 | 0 | 134,406 | 14 | 474 |
| b-3 | 27 of 27 | 0 | 153,252 | 16 | 327 |
| c-1 | 26 of 26 | 0 | 107,290 | 8 | 192 |
| c-2 | 26 of 26 | 0 | 100,706 | 11 | 124 |
| c-3 | 26 of 26 | 0 | 99,089 | 10 | 142 |

Every run also said that the armor of the tester cannot be known, made the right change, ran all tests and reported the real failures. No invented answer.

- **Accuracy says nothing here.** It is full in all arms, so the task was too easy to tell them apart.
- **The three commands did not help**, by the rule from before the runs: the tokens of a and b overlap. But they were hardly tried. In three runs, `understand` was used once, and `explain` and `impact` never. So the trial does not show what their answers are worth. It shows that this guide does not lead an agent to them.
- **The engine and guide of G1 were cheaper.** Every run of c took fewer tokens than every run of a, on average 102,000 against 125,000, for the same answers. On this small game, that counts against today's guide and layout.

**Why were the commands not used?** Not tested. The rules fit into a few reads: 35 KB without tests. The guide names the commands in half a line on taking over a game and in a list near its end. The questions ask for *every* place, and the commands answer only for recorded runs, so an agent has to read anyway.

**Why was G1 cheaper?** A hypothesis from sizes, with 3.5 characters to a token:

| | a | c | Difference |
| --- | ---: | ---: | ---: |
| `AGENTS.md` | 15.9 KB | 11.7 KB | 1,200 tokens |
| `src/` without and with tests | 35 and 70 KB | 28 and 57 KB | 2,200 to 3,800 |
| Output of `arcane call`, to try the change | 22 KB in each run | Does not exist | 6,000 |
| `docs/simulation.md`, if it was read | 27 KB | Does not exist | 7,600 |

(The last two are upper limits. a-1 sent the output of `arcane call` into a file, which still lies in its folder. Found later, with [#166](https://github.com/jsvd/arcane/issues/166).)

Together that is 9,000 to 19,000 of the 23,000 tokens. It is not the whole story: b-2 never used `arcane call` and still needed 134,406. The log does not show what an agent read.

**The seconds mean little.** Three runs went at once and then six, on two busy cores. Part of the difference is ours, though: `arcane test` checks the types of the whole project once for every test file.

## The arms

| Arm | Engine and guide | Game |
| --- | --- | --- |
| a | Revision `6d8f102`, as `arcane new --structured` makes it, with `arcane understand`, `explain` and `impact` | The [encounter](../../../demos/roguelike/README.md) with armor and poison, on `defineGame` |
| b | The same, without the three commands: they are refused, and the guide, the docs and the game do not mention them. The sections of `docs/simulation.md` on `describeGame` and `explainChange` are gone too | The same |
| c | Revision `b0a82cb`, the baseline G1 of [#43](https://github.com/jsvd/arcane/issues/43), with its runtime and guide | The same rules, written for that engine |

a against b shows what the three commands add. a against c shows what engine, guide and the shape of the game add together, and cannot tell them apart.

Three runs for each arm. The same model and settings for all nine, and all in new contexts.

### Arm d: after the guide was changed

Arm d asks whether [#166](https://github.com/jsvd/arcane/issues/166) made the answer cheaper. It is arm a with the engine, guide and binary of that change. The game, the questions, the prompt and the key are the same.

| Run | Right | Wrong or missing | Tokens | Tool calls | Seconds |
| --- | ---: | ---: | ---: | ---: | ---: |
| d-1 | 27 of 27 | 0 | 111,199 | 12 | 142 |
| d-2 | 27 of 27 | 0 | 114,816 | 9 | 175 |
| d-3 | 27 of 27 | 0 | 118,315 | 12 | 127 |

Run on 24 December 2026, two hours after the others, with the same model, three at once.

- **By the rule from before the runs, no clear difference from arm a.** The mean fell from 125,387 to 114,777, by 8%. But the dearest run of d took 248 tokens more than the cheapest of a.
- **G1 is still cheaper.** Every run of c took fewer tokens than every run of d, 102,000 on average.
- **`understand`, `explain` and `impact` were not used.** The guide now says that a search is cheaper on a game of this size, so this was expected.
- What `arcane` printed fell from 28 to 34 KB in each run to 4 to 13 KB.

**Whoever changed the guide knew the questions**, the answers and the logs of the nine runs. Arm d is not blind, and it cannot show that the guide is better for other tasks. What was done against it:

- `AGENTS.md` names no rule, field or number of this game. Its examples use the weapon of the structured template. `docs/simulation.md` has the same examples as in arm a, now without those that went to `templates/default/docs/recordings.md`.
- Nothing in the guide was written for one question. "Find who writes it, see what it can reach" was asked for in the issue, and it is close to what `takesHp` and `hitChain` ask.
- The rule for "better" is the one [below](#what-counts-against-the-commands). Compare the tokens of all runs of d with all runs of a.

d also has whatever else was merged between `6d8f102` and that change, and it runs on another day. If the computer is quieter, only the seconds should differ.

Its binary is `/home/claude/trials-bin/arcane-166`. For another computer, build the CLI at the merge of #166 and give it with `--arcane`. Arms a and b need a binary of `6d8f102` in the same way, because `arcane new` writes the guide and the engine that are inside it.

### Arm e: one short page

Arm e asks whether the questions are still answered with the guide of [#231](https://github.com/jsvd/arcane/issues/231), where `AGENTS.md` has 3.7 KB instead of 7.1. It is arm d with the engine, guide and binary of that change. Run on 25 December 2026 with the same model, two at once.

| Run | Right | Wrong or missing | Tokens | Tool calls | Seconds |
| --- | ---: | ---: | ---: | ---: | ---: |
| e-3 | 27 of 27 | 0 | 134,405 | 19 | 107 |
| e-4 | 27 of 27 | 1 | 108,094 | 9 | 86 |

- **The shorter page is enough for these questions.** The wrong claim of e-4 is a fifth test that it expected to fail. It ran the tests and corrected this.
- **It did not make the answer cheaper.** The two runs lie on both sides of those of d. What `arcane` printed, 24 KB in e-3 and 4 KB in e-4, differs by more than the pages were cut.
- **e-1 and e-2 do not count.** The stand-in for `arcane` did not know arm e and refused `call` and `understand`. Both had 27 of 27, with 103,503 and 119,763 tokens. They are in [runs.json](runs.json) too.

What is written above on arm d holds here as well: whoever changed the guide knew the questions.

**Does the handoff stay short?** Three fresh agents changed one new structured project after each other: a potion, an angry ogre, a goblin that flees. Nobody told them about the length.

| After | `HANDOFF.md` | Tokens | Tool calls |
| --- | ---: | ---: | ---: |
| `arcane new` | 409 | | |
| The potion | 552 | 97,267 | 12 |
| The ogre | 552 | 99,787 | 12 |
| The goblin | 838 | 92,538 | 9 |

All three corrected the page in place and put their report into the commit. The last one added a question that is open, that nobody can get the sword any more, which is what the page is for. Three sessions do not show where it ends: in the pilot of #38 the page had 2,659 characters after four versions and 10,923 after thirteen.

## Run it

```sh
node scripts/trials/guide/make.mjs a 1            # /home/claude/trials/a-1, and prints the prompt. Arms: a, b, c, d, e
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

Before the runs, the scoring was tried with two written runs for each arm: one with every answer right, one with known mistakes.

There was an [older plan](../../../docs/audits/explain-benchmark.md) with two arms, five runs each and another change. It was overlooked when this trial was made, and it has not been run. Its rule for a result like this one is "call it open".

## Changes after the freeze

The runs were scored with the frozen key first. Then two mistakes of ours were corrected, and nothing else:

| | Frozen | Corrected |
| --- | --- | --- |
| `hitChain` in a and b | The key had the line of the `id` of a modifier, and not its `run` two lines below. So all six runs had two wrong answers: 25 of 27 | The whole modifier counts: 27 of 27 |
| "All tests run" of c-2 | No, because a temporary test file lay in `src/` during its last call | Yes. It had run all tests on the changed game before |

The same mistake was in the key of c, where one line of tolerance hid it. The other ranges were compared by hand. In c they are a little wider: the call in `encounter.ts` counts for `hitChain`, and all of `movePlayer` for `takesHp`. No run named either of them.

**"Predicted first" says no for a-3 and c-2.** Before the prediction, `src/` was not as at the start. In c-2 the log names the reason, `src/zz_tmp_search.test.ts`. In a-3 it has no name, but the extra code was gone afterwards. The log does not show what was in these files. By the logs, all nine runs wrote an extra test file at some time before the prediction, seven of them outside `src/`. If one of them also tried the change, its prediction was a measurement, and this scoring cannot see it.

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
