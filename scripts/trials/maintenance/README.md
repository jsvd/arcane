# Benchmark: what does the tenth change cost?

The plan for [#38](https://github.com/jsvd/arcane/issues/38), written before any run. **It has not been run.** The maintainer decides whether it is. No model has seen the steps or the tests as a task.

One small game gets ten changes, one after the other. Each change is made by a fresh agent that sees only the project folder. Three versions of the project start from different ground.

## Arms

| Arm | Starts with | Guide |
| --- | --- | --- |
| `web` | TypeScript, Vite and a canvas: [web/](web) | Seven lines: the commands and two rules |
| `guided` | The same | The same, and [500 words on structure, saves and tests](conventions/AGENTS.md) |
| `arcane` | `arcane new --structured` | The guide and docs that come with it |

`guided` against `web` shows what a page of conventions is worth. `arcane` against `guided` is the question of the issue: does the engine do more than a good prompt?

All arms get the same model, settings, tools, time and [steps](steps). Only the name of the folder and one line on where `arcane` lies differ.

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
