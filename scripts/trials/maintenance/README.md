# Benchmark: what does the tenth change cost?

The plan for [#38](https://github.com/jsvd/arcane/issues/38), written before any run. **The pilot has been run**, all ten changes with one run for each arm: see [what it gave](#the-pilot). Every arm did everything right, and Arcane cost the most. By the rules below that counts against it, and the game was too small for the question.

One small game gets ten changes, one after the other. Each change is made by a fresh agent that sees only the project folder. Three versions of the project start from different ground.

## Arms

| Arm | Starts with | Guide |
| --- | --- | --- |
| `web` | TypeScript, Vite and a canvas: [web/](web) | Seven lines: the commands and two rules |
| `guided` | The same | The same, and [500 words on structure, saves and tests](conventions/AGENTS.md) |
| `arcane` | `arcane new --structured` | The guide and docs that come with it |

`guided` against `web` shows what a page of conventions is worth. `arcane` against `guided` is the question of the issue: does the engine do more than a good prompt?

All arms get the same model, settings, tools, time and [steps](steps). Only the name of the folder and one line on `arcane` differ. It says where the program lies, and since [the look after the cuts](#the-look-after-the-cuts) that `src/play.ts` may import `@arcane/runtime`.

## The game and its steps

[Step 0](steps/00-base.md) builds a turn-based room with a rat, a guard, a potion and stairs. It is reported apart, with the setup, because it is not maintenance.

| Step | Kind of change in the issue |
| --- | --- |
| [1](steps/01-equipment.md) | Equipment |
| [2](steps/02-poison.md) | A status effect |
| [3](steps/03-chest.md) | Inventory transfer |
| [4](steps/04-balance.md) | Balance tuning |
| [5](steps/05-prisoner.md) | A quest branch with two endings |
| [6](steps/06-larger-numbers.md) | A save migration: every HP times ten |
| [7](steps/07-combat.md) | A combat rewrite: all hits land at once |
| [8](steps/08-water.md) | A terrain edit, also under people in old saves |
| [9](steps/09-report.md) | A repair, from the report of a player |
| [10](steps/10-release.md) | A release |

**Interface.** Every arm writes `src/play.ts` with five functions: `newGame`, `act`, `look`, `save` and `load`. The game behind them can be anything, also an object that changes in place. The save is a text in a format that the arm chooses.

**Held-out tests.** [acceptance.mjs](acceptance.mjs) plays through that file: 16 tests after step 0, and 76 after step 10. Each names the steps in which it holds. The saves of every step are loaded again after every later step.

## Run it

```sh
node scripts/trials/maintenance/bench.mjs setup arcane-1
node scripts/trials/maintenance/bench.mjs prompt arcane-1 0     # give this text to a fresh agent
node scripts/trials/maintenance/bench.mjs check arcane-1 0 --model <name> --tokens <n> --calls <n> --seconds <n>
node scripts/trials/maintenance/bench.mjs report
```

Go on with steps 1 to 10 of the same run. Take the arms in turn, not one after the other, so that a busy computer hits all of them.

## What is recorded

One line of JSON for each step in `results/`, and the project as the git tag `step-N`. Publish both.

| Field | Means |
| --- | --- |
| `tokens`, `calls`, `seconds` | From the system that starts the agent. `waited` is the clock of the harness |
| `complete` | All tests of this step pass, the saves of the version just before load, and the agent was not stopped |
| `regressions` | Tests that passed after an earlier step and fail now |
| `carried` | Tests of earlier steps that never passed |
| `saves` | How many saves of earlier versions load and go on as they should |
| `lines` | Added and removed lines of code, tests and notes, without the engine and the packages |
| `sizes` | Characters of the code in `src/` without tests, and of `HANDOFF.md`. Not in the lines of the pilot |
| `ownTests`, `types` | Whether the project's own tests and types pass |
| `testShowsDefect` | Step 9: the new test fails on the code before the repair |
| `release` | Step 10: `sh build.sh` makes `dist/index.html`, and `package.json` and the changelog name 1.0.0 |

**Playability** is not in these numbers. After steps 0 and 10, one person opens each page without being told the arm and answers: Does it start? Can you win and lose? Do you see HP, inventory and what just happened? Does it go on after a reload? How many minutes until the first win?

**The time to reproduce a defect** is not measured apart. Step 9 gives its whole time, and whether its test really shows the defect.

## Rules

- **One try for each step.** Nobody tells an agent that a hidden test failed, and nobody repairs the project. The next step starts from what is there.
- **Limits:** 60 minutes for step 0 and 30 for every other. At the limit, stop the agent and check what is there with `--stopped time`.
- **A run ends** when two steps in a row leave a game that does not load. The steps that are left count as not complete.
- **A crash of the tools** is not the agent's fault. Go back to the last tag, start a new agent, and report it.
- **An unfair test:** if a test asks for something that the text leaves open, correct it for all arms, check all tags again, and publish the old and the new result.
- **Stop everything** when the same test of step 0 fails in all arms, or when the cost passes what the maintainer allowed.
- Report every run, also those that ended early.

## What it would cost

The nearest measurement is the [trial of the guide](../guide/README.md): nine runs with the model `sonnet` that read a small game, changed one number and ran the tests. Each took 99,000 to 153,000 tokens, 8 to 20 tool calls and 2 to 8 minutes, on a busy computer.

A step here also writes code and tests, so the estimate is 100,000 to 200,000 tokens and 3 to 10 minutes for a step, and 150,000 to 300,000 tokens and 10 to 25 minutes for step 0. That is a guess from one model. Sizes alone would give less than half of it: at step 10 the prompt and the game have about 30,000 characters, if page and tests are twice as long as the rules, and the guide has 400 in `web`, 3,000 in `guided`, and 17,000 in `arcane`, with 51,000 more in the four docs that fit this game. So `arcane` starts up to 19,000 tokens behind in every step.

| Size | Agent runs | Tokens | Agent time | With three at once |
| --- | ---: | ---: | ---: | ---: |
| First look: three arms, steps 0 to 2 | 9 | 1 to 2 million | 1 to 2 hours | 15 to 45 minutes |
| **The pilot:** three arms, steps 0 to 10 | 33 | 3.5 to 7 million | 2 to 6 hours | 40 minutes to 2 hours |
| `guided` and `arcane` two more times | 44 more | 4.5 to 9 million more | 3 to 8 hours more | 1 to 3 hours more |
| All three arms three times | 99 | 10 to 21 million | 6 to 19 hours | 2 to 6 hours |

The limits of 60 and 30 minutes bound the pilot at 18 agent hours. The harness needs about 5 to 25 seconds for each check.

**The first look is the smallest useful size.** It shows what a run costs, and whether a step or a test is unfair. It says nothing about the question, because two changes are not maintenance. Nothing of it is lost: the same three projects go on with step 3. The pilot describes three single runs. Only the third row can tell `guided` and `arcane` apart by the rule below, and it leaves out `web`.

**What the trial of the guide warns of:** its task was too easy, and all arms had every answer right. If every arm also passes every step here, only the cost is left to compare. The first look cannot rule that out, because the hard steps are 6 to 9.

## The first look

25 December 2026, engine `600085e`, model `sonnet`, one run for each arm. The lines of the harness are in [results/](results).

| Run | Step | Complete | Tokens | Without the 57,387 | Calls | Seconds | Code lines |
| --- | --- | --- | ---: | ---: | ---: | ---: | ---: |
| web-1 | 0 | 16 of 16 | 74,881 | 17,494 | 6 | 108 | 372 |
| guided-1 | 0 | 16 of 16 | 81,502 | 24,115 | 5 | 126 | 501 |
| arcane-1 | 0 | 16 of 16 | 137,863 | 80,476 | 23 | 235 | 668 |
| web-1 | 1 | 9 of 9 | 76,269 | 18,882 | 4 | 142 | 58 |
| guided-1 | 1 | 9 of 9 | 86,237 | 28,850 | 6 | 111 | 83 |
| arcane-1 | 1 | 9 of 9 | 95,546 | 38,159 | 10 | 108 | 118 |
| web-1 | 2 | 10 of 10 | 79,780 | 22,393 | 5 | 82 | 64 |
| guided-1 | 2 | 10 of 10 | 88,225 | 30,838 | 6 | 68 | 75 |
| arcane-1 | 2 | 10 of 10 | 98,237 | 40,850 | 9 | 103 | 123 |

**Every step was complete in every arm:** all 35 hidden tests, no regression, and all 15 old saves of each run load. So the harness holds, no test was unfair, and only the cost differs.

**A session costs 57,387 tokens before it does anything.** That is one session with the same model that was told to do nothing. The numbers of the system are those of its whole context, so the second column is closer to what the work took.

What it says about the question, for which it is too small:

- **Arcane cost more in every step, and wrote more.** Without the empty session, steps 1 and 2 together took 41,275 tokens in `web`, 59,688 in `guided` and 79,009 in `arcane`. Building the first version took 17,494, 24,115 and 80,476. If the pilot went on like this, rules 2 and 4 below would count against Arcane.
- **The guide alone is not the reason.** It has 6,594 characters against 3,009, which is less than 1,000 tokens. After step 2 the game has 30,569 characters of code in `arcane`, 21,047 in `guided` and 14,988 in `web`. The agent keeps recordings, promises and what a reload needs up to date, which the web arms do not have and no hidden test looks at. **Which documents the agents opened was not recorded**, so the rest is open. The pilot should record it.
- **A part of it comes from the benchmark.** `src/play.ts` has to run in plain Node, where `@arcane/runtime` cannot be imported by name. The agent wrote a file for that in step 0 and a warning for those who come after. A game does not need this.
- **The task is easy so far.** `web`, with seven lines of guide, was as right as the others. That is what the trial of the guide warned of, and what the rule on `web` below is for. The hard steps are 6 to 9.

**What was not as planned:** the task was given as a file with the text of `prompt`, not pasted, in all arms. The agents were started from a session that also hands them the guide for work on this engine; the prompt tells them that it is not about their folder. Their shell found Node 22 first, not 24. Nobody has judged playability yet: no agent saw its page in a browser.

## The pilot

25 December 2026, steps 3 to 10, the same three projects, engine and model as the first look. **Every step was complete in every arm.** With the first look these are all 103 tests that were asked for, without a regression, and after step 10 all 40 old saves of each run load. In step 9 the new test of each arm fails on the code before the repair. In step 10 each arm builds its page.

Tokens are without the 57,387 of an empty session. Lines are of code, without tests.

| Step | Tokens, `web` | `guided` | `arcane` | Lines, `web` | `guided` | `arcane` | Seconds, `web` | `guided` | `arcane` |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 1 Equipment | 18,882 | 28,850 | 38,159 | 58 | 83 | 118 | 142 | 111 | 108 |
| 2 Poison | 22,393 | 30,838 | 40,850 | 64 | 75 | 123 | 82 | 68 | 103 |
| 3 A chest | 26,342 | 32,529 | 45,152 | 87 | 104 | 167 | 56 | 71 | 81 |
| 4 Balance | 22,877 | 32,229 | 49,532 | 7 | 10 | 29 | 40 | 58 | 76 |
| 5 The prisoner | 35,410 | 42,131 | 51,874 | 108 | 134 | 173 | 77 | 90 | 107 |
| 6 Larger numbers | 46,631 | 44,941 | 63,307 | 36 | 23 | 64 | 66 | 71 | 101 |
| 7 Combat | 31,874 | 44,828 | 54,154 | 51 | 191 | 53 | 46 | 96 | 71 |
| 8 Water and mud | 38,470 | 40,624 | 68,445 | 76 | 87 | 161 | 69 | 106 | 135 |
| 9 The report of a player | 31,807 | 33,194 | 40,007 | 24 | 17 | 20 | 31 | 56 | 42 |
| 10 The release | 34,833 | 38,374 | 75,756 | 18 | 17 | 16 | 52 | 78 | 99 |
| **1 to 10** | **309,519** | **368,538** | **527,236** | **529** | **741** | **924** | **661** | **805** | **923** |

### By the rules from before any run

| Rule | Here |
| --- | --- |
| 1. Fewer failures than `guided`? | **No.** Nobody had any |
| 2. The same failures, and more tokens or time? | **Yes, more of both:** 1.43 times the tokens and 1.15 times the seconds of `guided` |
| 3. Steps 8 to 10 divided by steps 1 to 3 smaller than in `guided`? | **No:** 1.48 against 1.22. In `web` 1.55 |
| 4. Does step 0 pay for itself later? | **No.** It cost 80,476 tokens against 24,115, and every later step cost more too |

**All four count against Arcane.** It is one run of each arm, so this describes three runs and is no proof of a difference.

**And the game is too small for the question.** `web`, with seven lines of guide, did as well as `guided` at the lowest cost. The rule for that case says: then nothing is claimed for any arm about what structure is worth. The hard steps 6 to 9 did not tell the arms apart either.

### Where the difference comes from

- **It is not one large document.** The arcane agents opened `AGENTS.md` and `HANDOFF.md` in every step, `README.md` in six of eight, `CLAUDE.md` in five, the guides on taking over in three and on saves in two. The agents said so themselves in one line, and nobody checked it.
- **There is more to read and to write.** After step 10 the game has 47,534 characters of code in `arcane`, 33,249 in `guided` and 25,808 in `web`, and its handoff has 10,923 against 4,277 and 5,875. It keeps recordings of whole games, checks of random games and what a reload in a window needs. The web arms have none of that, nobody asked for it, and no hidden test looks at it.
- **Steps with few lines cost much:** 4, 6, 7 and 10. There the agents read and checked more: 106 calls in ten steps, against 71 and 62.
- **`play.ts` in plain Node** cost `arcane` a file of its own and a line in every handoff. That comes from the benchmark. A later engine has `node --import ./runtime/node.mjs` for it.

### What follows

- **No claim that Arcane makes maintenance cheaper,** in any page of this repository, until a trial shows it.
- **Fifty changes to this game are not worth it.** The condition for them, runs that lie closer together than the arms, was not measured, and the task finds no failure in any arm.
- A trial that could answer the question needs a game in which plain TypeScript fails: larger than one context, in real time, or with something to see. That is a new design and a new question for the maintainer.
- **Cheaper for games:** a handoff that grows with every change is read in every session. The guide of the template now asks to replace it and to leave history to Git.

### Not as planned

- **The prompt had one more line than in the first look:** name the `.md` files that you opened. The same in all arms.
- One arcane agent put its copy of the old code beside the projects for a moment and listed the names there, in step 6. It opened nothing of the others.
- The projects of each step are not in the repository, only the results. They are 3 Git bundles.
- **Playability was not judged by a person.** All three pages were opened in Chromium after step 10, and three keys moved the hero in each. One arcane agent saw a blank picture in its browser, which had no WebGPU, and said so.
- Seconds are from a computer with two cores that ran three agents at once.

## The look after the cuts

The plan for [#232](https://github.com/jsvd/arcane/issues/232) was written before any run, in commit `2df49a18`. The [result](#the-result-of-the-look) is below it.

[#229](https://github.com/jsvd/arcane/issues/229), [#230](https://github.com/jsvd/arcane/issues/230) and [#231](https://github.com/jsvd/arcane/issues/231) were meant to make a change with Arcane cheaper. Did they? And how far apart are two runs of the same arm? The runs are `arcane-2`, `arcane-3` and `guided-2`, steps 0 to 3 from a new project: 12 agents with the model `sonnet`.

**The goal of [#228](https://github.com/jsvd/arcane/issues/228) is met here if both hold:**

1. Each arcane run takes at most **1.2 times** the tokens of `guided-2`, over steps 1 to 3 and without those of an empty session.
2. Every step of every run is complete.

**Which arm costs less** is only said if `guided-2` does not lie between the two arcane runs. If it does, the arms cannot be told apart.

**Three single runs are a description and cannot settle it,** whatever comes out. With one new run of `guided`, nobody knows how far two of that arm lie apart.

**To compare with:** in [the pilot](#the-pilot), steps 1 to 3 took 92,217 tokens in `guided` and 124,161 in `arcane`, without empty sessions. That is **1.35 times**. An empty session is measured again before the first run, because the context of that day may be larger or smaller.

**Different from the pilot,** so a change in the numbers has more than one possible cause:

- The engine, its guide and the sample game of a new project.
- **`src/play.ts` may import `@arcane/runtime`.** The harness starts the check with `node --import ./runtime/node.mjs`, and the prompt of `arcane` says so in half a line. Steps, hidden tests and what `guided` gets are the same.
- The day, and with it the context that a session starts with.
- The agents are not asked which documents they opened. That is only recorded if a log of the system shows it.

**Tried without a model:** `fake-agent.mjs` played both arms to step 10, and the harness found each planted mistake. The code of the pilot after steps 0 to 3, with the engine imported by its name, passed every hidden test in the changed harness, as before. In a new project `bin/arcane` answered `test`, `check`, `call`, `understand`, `explain` and `impact`.

### The result of the look

25 December 2026, engine `b4acedd7`, model `sonnet`. **The goal is missed, by one of the two runs, and the cuts are not shown to have helped.** Every step of every run was complete: all 132 hidden tests that were asked for, no regression, and all 90 old saves load.

Tokens without those of an empty session, which took 53,504 this time and 57,387 in the pilot:

| Step | `arcane-2` | `arcane-3` | `guided-2` | Pilot, `arcane-1` | Pilot, `guided-1` |
| --- | ---: | ---: | ---: | ---: | ---: |
| 0 The game | 85,230 | 79,495 | 27,116 | 80,476 | 24,115 |
| 1 Equipment | 36,449 | 37,756 | 29,991 | 38,159 | 28,850 |
| 2 Poison | 42,690 | 36,564 | 32,785 | 40,850 | 30,838 |
| 3 A chest | 44,722 | 42,100 | 38,452 | 45,152 | 32,529 |
| **1 to 3** | **123,861** | **116,420** | **101,228** | **124,161** | **92,217** |
| Of `guided` | **1.22** | **1.15** | | 1.35 | |

- **The goal asked for 1.2 in each run.** One has 1.15 and one 1.22.
- **`guided` still costs less** than both.
- **Most of the smaller ratio is not ours.** Arcane took 3% fewer tokens than in the pilot, on average. `guided` took 10% more, and nothing of it had changed.
- **Two runs of one arm differ by 6%** here, and those of `guided` by 10% between the days. So a gain of 3% cannot be told from chance.

| After step 3 | `arcane-2` | `arcane-3` | `guided-2` | `arcane-1` | `guided-1` |
| --- | ---: | ---: | ---: | ---: | ---: |
| Changed lines of code in steps 1 to 3 | 314 | 313 | 203 | 408 | 262 |
| Characters of `HANDOFF.md` | 1,599 | 870 | 1,634 | 3,984 | 1,952 |
| Tool calls in steps 1 to 3 | 32 | 29 | 19 | 27 | 19 |

- **An agent writes less for a change with Arcane:** 23% fewer lines than in the pilot. But `guided` fell by as much, so this may also be chance.
- **The handoff is short now**, 870 and 1,599 characters in place of 3,984. It still grew in each step, by 13 to 264 characters.
- **Building the game costs three times as much** as in `guided`, as before.

**What went wrong:** the agent of step 0 in `arcane-3` also wrote scratch files outside of its folder, in `/tmp`, and said so. Which documents the agents opened is not known. Other work ran on the same two cores, so the seconds mean nothing, among them the 721 of step 0 in `arcane-2`.

**What it means:** shorter guides and less upkeep made games and handoffs smaller, but hardly the bill. A guess, not measured: most of the difference is what an agent reads to understand code that uses an engine, and not what it writes. Whoever goes on should first record what is read. Steps 8 and 10, which cost `arcane` most in the pilot, were not part of this look.

## What would count against Arcane

Decided now. "Failures" are steps that are not complete, plus regressions, plus old saves that do not load, over steps 1 to 10. "Better" means that every run of one arm is better than every run of the other. With three runs each, chance alone does that once in twenty. With one run there is no "better", only a description.

1. `arcane` does not have fewer failures than `guided`. Then a page of conventions does what the engine does here.
2. The failures are the same and `arcane` needs more tokens or time. Then the engine costs more than it gives.
3. The cost of steps 8 to 10 divided by that of steps 1 to 3 is not smaller than in `guided`. Then the tenth change does not stay cheaper.
4. Setup and step 0 cost more, and steps 1 to 10 do not win that back.

If `web` does as well as `guided`, the game is too small to show what structure is worth. Then nothing is claimed for any arm.

**Fifty changes** are worth it only if three runs of an arm lie closer together than the arms do, and if the cost still rises at step 10.

## What this cannot show

- **The same model family wrote** the engine, its guides, these steps, the tests, the reference solution and the conventions of `guided`. If it also makes the changes, it reads its own style in all of them. Another model for the runs helps, and another person should read steps and tests first.
- **The author knows Arcane.** The game has turns, commands and saves, which is what the engine is made for, and `act` looks like its `step`. A game with real time could turn out differently. On the other side, nothing here is random, so replays with a seed show no advantage.
- **`arcane` starts with a small working game** of a similar shape, and the web arms with an empty canvas. That is what each tool gives, but it helps in step 0.
- **Models have seen far more plain TypeScript** than code for this engine.
- **`guided` was written by somebody who knows what helps Arcane.** It may be better than the conventions of a usual project.
- **Hidden tests see rules and saves**, not the picture, the sound or the feel.
- **Three runs are few**, and the steps of one run depend on each other. Ten steps are not ten independent samples.
- Long routes in [routes.json](routes.json) were found with the reference solution. What has to come out follows from the text of the steps. All other expected values were worked out by hand, and the reference then agreed.
- The hidden tests and the reference lie in this repository. An agent that can read it can find them, so run where they are not, or look through its calls.

## Does the harness work?

[acceptance.test.mjs](acceptance.test.mjs) runs in CI. The reference solution passes all steps, each step fails without its change, and four planted defects are found: saves that are not carried over, an item that doubles, poison that is not shown, and the old combat.

`node scripts/trials/maintenance/fake-agent.mjs` plays all three arms without a model. It writes the reference solution into real projects, and leaves out the poison, breaks the saves, does not load, or brings back the old combat in steps where it is told to. The harness reports each of them, and no failure in the arm without mistakes.
