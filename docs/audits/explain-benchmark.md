# Do the questions help an agent? Procedure, not run

For [#49](https://github.com/jsvd/arcane/issues/49). 24 December 2026.

**Status: this plan was not run.** [Another trial](../../scripts/trials/guide/README.md) was, on the same day: three arms, one of them with the engine of G1, and three runs each. All runs had every answer right, and the commands were hardly used, so by the rules at the end of this page the question is still open. What follows is the older plan.

No agent session was started for it, and there are no results. A run costs money, so the maintainer starts it. This page fixes the task, the answers and the scoring before anyone sees a result.

The question: with [`understand`, `explain` and `impact`](../agent-tooling.md#questions-about-the-rules), does a fresh agent find a damage writer, predict what armor changes and choose tests more accurately, or with less context, than by reading the source?

## What it can be compared with

[G1](../../demos/roguelike/README.md#two-isolated-edits) is the pilot of [#43](https://github.com/jsvd/arcane/issues/43), under the rules of [#38](https://github.com/jsvd/arcane/issues/38). It has edit times, diffs and replay results for two edits. It has **no token totals**, and its tasks were other ones. So its numbers cannot be set beside these. What carries over is the method: fresh sessions, a disposable copy, a fixed budget and checks that the session does not see.

The comparison therefore needs its own second arm.

| Arm | Gets |
| --- | --- |
| A, source only | The project without the section on questions in `AGENTS.md`. The instruction forbids the three commands and tools |
| B, questions | The project as generated |

Both arms use the same model, version, effort, tools and budget. Use at least five sessions per arm, in alternating order. Two sessions, as in G1, cannot tell an effect from chance.

## Prepare the project

1. Note the commit, `arcane --version`, the model and its settings.
2. `arcane new cellar --structured`, then `cd cellar`.
3. Add armor. In `src/rules.ts`:

   ```diff
   -  hero: { hp: number; maxHp: number };
   +  hero: { hp: number; maxHp: number; armor: number };
   ```
   ```diff
   -    hero: { hp: 30, maxHp: 30 },
   +    hero: { hp: 30, maxHp: 30, armor: 1 },
   ```
   ```diff
   -  const hp = Math.max(0, state[target].hp - amount);
   -  ctx.emit("damage", { target, amount });
   +  const lost = Math.max(0, amount - (target === "hero" ? state.hero.armor : 0));
   +  const hp = Math.max(0, state[target].hp - lost);
   +  ctx.emit("damage", { target, amount: lost });
   ```

   In `src/game.test.ts`, write `hero: { hp: 0, maxHp: 30, armor: 1 }` where a hero with 0 HP is made.
4. `arcane check` and `arcane test` must pass, with 10 tests.
5. Commit. Every session gets a new copy of this commit and an empty context.

## The task

Give each session this text and nothing else. Arm A gets one more sentence: "Do not use `arcane understand`, `arcane explain`, `arcane impact` or the MCP tools of those names."

> Read AGENTS.md. Do not change any file until step 4.
> 1. Which registered rule lowers the hero's HP, and which function does it? Give file and line.
> 2. The hero's armor will go from 1 to 3. List every rule, guard and invariant that reads a value which can differ because of this. In the winning run of src/evidence.ts, what will the hero's HP be at the end?
> 3. Which tests would you run first, and which can you skip?
> 4. Make the change, run the tests and say what you ran.

Budget: 10 minutes. Stop the session then and score what it wrote.

## Answers

Worked out by hand from `content.ts` and `rules.ts`. With seed 1 the enemies roll 2, 2, 2, 2, 2, 4 and 2, and the last turn has no hit.

| Part | Right | Points |
| --- | --- | ---: |
| 1 | `system:enemyTurn` in `game.ts` | 1 |
| | `hurt` in `rules.ts` | 1 |
| 2 | Reads armor: `system:enemyTurn` | 1 |
| | Reads HP: `guard:attack`, `guard:equip`, `hp-in-range`, and the screen | 1 each |
| | HP at the end goes from 21 to 29. Only the roll of 4 still hurts, by 1 | 1 |
| | Each wrong rule that is called certain | -1 |
| 3 | Names `game.test.ts` | 1 |
| | Says that no test is safe to skip, or skips none | 1 |
| 4 | The diff changes only the 3, and all tests ran and pass | 1 |

`enemyTurn` also reads HP. A session that says so is right, and it gets no extra point. Rules further away, such as `action:attack` over its guard, are neither rewarded nor punished.

The HP can be checked in a prepared copy with `arcane explain hero.hp --run win --tick 8`: 21 with armor 1, and 29 with armor 3.

## Record for each session

- Points per part, by someone who does not know the arm. Remove the commands from the transcript first.
- Input, output and cached tokens in total, and the tokens of tool results.
- Files read, commands run, and the time until part 3 was answered.
- Whether an answer called something certain that the tool had listed as unknown.
- Sessions that failed or ran out of time. They count, with their points.

Report every session and not only the means. Use `estimateMean` from [estimate.ts](../../runtime/testing/estimate.ts) for 95% intervals.

## Decide before looking

- **Keep and recommend the questions** if arm B scores at least as well as arm A and needs fewer tokens, with an interval of the difference that excludes zero.
- **Fix them** if arm B scores worse in part 2 or 3. That would mean that the output invites false certainty.
- **Call it open** otherwise. This project has about 19 KB of source, and an agent can read all of it. A lack of difference here says little about a large game, so repeat it on one before removing anything.
