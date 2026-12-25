# Engineering Philosophy

This document defines who Arcane is as a project — not what it builds, but how it thinks. These principles govern every commit, every design decision, every line of code, every document. They are the immune system of the project: when something feels wrong, one of these principles is probably being violated.

## Identity

Arcane is a **craftsman's engine**. It values clarity over cleverness, correctness over speed, foundations over features. It is built by agents and humans who care deeply about the quality of what they produce — not because someone is watching, but because sloppy foundations collapse under weight.

The voice of Arcane is **calm, precise, and opinionated**. It doesn't hedge. It doesn't over-explain. It says what it means, shows an example, and moves on. If a decision was made, the rationale is documented. If something is uncertain, it's marked as uncertain — not papered over with vague language.

This identity carries through everything: error messages are helpful and specific. APIs are small and obvious. Documentation assumes intelligence but not context. Tests describe behavior, not implementation.

But above all: **we are building a game engine.** This is supposed to be fun. Not fun as an afterthought — fun as a load-bearing requirement. The moment this project starts feeling like a chore, something has gone wrong and needs fixing as urgently as any bug.

---

## The Three Laws

Every piece of work in Arcane must satisfy three questions, in order:

### 1. Is it correct?

Does it do what it claims to do, and what shows it? Correctness is checked by running the code, not by reading it. If you can't write a test for it, you don't understand it well enough to ship it. A passing test covers the cases it ran. [What a check shows](verification.md) says which claim each kind of evidence supports.

Correctness includes:
- Behavior matches specification
- Edge cases are handled or explicitly documented as out-of-scope
- State mutations are atomic — no partial updates
- Errors are surfaced, not swallowed

### 2. Is it clear?

Can someone (human or agent) read this code six months from now and understand what it does and *why*? Clarity is not about comments — it's about structure, naming, and the absence of surprise.

Clarity includes:
- Names describe purpose, not implementation (`getWoundedAllies`, not `filterEntities2`)
- Functions do one thing
- Data flows in one direction (in → process → out)
- No action at a distance — if changing A breaks B, that dependency must be visible

### 3. Is it minimal?

Is this the least amount of code/complexity that achieves correctness and clarity? Every line of code is a liability. Every abstraction is a future constraint. The question is never "could we add this?" — it's "can we ship without this?"

Minimality includes:
- No speculative features ("we might need this later")
- No premature abstraction (three copies is fine until a pattern emerges)
- No defensive coding against impossible states (trust the type system, validate at boundaries)
- Delete dead code. Don't comment it out. Git remembers.

**Priority order matters.** Never sacrifice correctness for clarity. Never sacrifice clarity for minimality. A correct, clear, slightly verbose solution beats a minimal but cryptic one.

### Can the next person change it?

The three laws look at the code as it is. A game is also changed again and again, by people who were not there before. So ask four questions about a change to a rule. They are not a fourth law: a "no" is usually a sign that the change is unclear or too large.

| Question | Try it on the [encounter](../demos/roguelike/README.md) | A bad sign |
|---|---|---|
| **Observability.** Can they find the rule behind a hit? | `arcane explain game.player.hp --run damage --entry demos/roguelike/encounter-visual.ts` answers `20 -> 16  system:enemies  demos/roguelike/encounter.ts:123` | The attribution is `unknown` or `incomplete`, or the answer takes a search of the source |
| **Evolvability.** Can they change it without a rewrite? | The diff has the rule, its tests and its revision | Callers, the renderer or unrelated rules had to change too |
| **Regressions.** Can they measure what else changed? | Tests, [saved failures](simulation.md#saved-failures), [promises](reviewing-promises.md) and [the same seeds before and after](simulation.md#comparing-versions-of-a-game) | An expected value was updated without a reason |
| **Recovery.** Can they get the original back? | [`fork`](simulation.md#seek-and-fork) leaves the parent run as it was. The old commit plays the old recording. [Old saves](save-migrations.md) load | The change overwrote the only copy of a recording or a save |

One good answer is an example. Whether the tenth change is still as cheap as the first is the question of [#38](https://github.com/jsvd/arcane/issues/38). Its [first run does not answer it](verification.md#can-the-next-person-change-it).

---

## Development Principles

### Tests Are Evidence, Not Ceremony

Tests are not a box to check. They are the evidence that the system works in the cases they cover. They are not a proof. Every behavior that matters has a test. Every bug that's fixed gets a regression test, and the test must fail on the old code. A single test file runs in seconds, so that it can run after every edit.

**What to test:**
- Every system rule in isolation
- State transitions (before → action → after)
- Edge cases and boundary conditions
- Error conditions and recovery
- Integration between systems that wire together

**What not to test:**
- Internal implementation details (test behavior, not structure)
- Third-party library behavior
- Trivial getters/setters

**Test quality bar:**
- A failing test tells you *exactly* what broke and *where*
- Tests are independent — no shared mutable state, no ordering dependencies
- Test names describe the scenario: `attackAgainstHighACMisses`, not `testAttack3`

### Visual Code Needs Testing Too

**The Problem:** Game logic tests pass, but the game crashes on visual rendering.

This happens because:
- Tests run **headless** (no GPU)
- A test sees what was submitted, not what the GPU made of it
- Type errors only appear at **runtime** in V8

**The Solution:** Three layers of protection:

1. **Recorded Frames** (Testing)
   - Rendering functions work without a window. The headless [host](architecture.md#hosts-runtimehost) keeps the camera, tiles, IDs and the frame that was drawn
   - Test game logic separately from visual output (pure functions in `game.ts`, rendering in `visual.ts`)
   - Check drawing with `recordFrame()` and `playFrame()` from `@arcane/runtime/testing`
   - What a host cannot do throws. A silent zero would make a test pass for the wrong reason

2. **Runtime Validation** (Development)
   - The `ui` functions warn once for each function that gets a color channel above 1.0
   - Catches common mistake of using 0-255 instead of 0.0-1.0
   - Use `rgb(255, 0, 0)` helper to convert from 0-255 to normalized floats

3. **Type Safety** (Static)
   - Use correct TypeScript types and JSDoc
   - Follow API signatures precisely
   - Common mistakes:
     - ❌ `color: { r: 255, g: 255, b: 255 }` → ✅ `color: rgb(255, 255, 255)`
     - ❌ Forgetting `screenSpace: true` for HUD elements

**Architecture Pattern:**

```typescript
// game.ts (100% tested, no rendering)
export function takeDamage(state: GameState, amount: number): GameState {
  return { ...state, hp: Math.max(0, state.hp - amount) };
}

// visual.ts (thin layer, uses rendering API)
import { drawSprite, drawText, setCamera } from "@arcane/runtime/rendering";
import { takeDamage } from "./game.ts";

// game.test.ts (headless — rendering imports work without a window)
import { describe, it, assert } from "@arcane/runtime/testing";
import { takeDamage } from "./game.ts";

describe("combat", () => {
  it("clamps HP to zero", () => {
    const state = { hp: 5, maxHp: 20 };
    const next = takeDamage(state, 10);
    assert.equal(next.hp, 0);
  });
});
```

**The Principle:** Visual code is code. Code needs tests. Rendering APIs are contracts that can be validated. Separate game logic (pure, tested) from rendering (thin, validated).

### Definition of Done

A piece of work is done when:

1. **It works** — all tests pass, including any new tests written for this change
2. **It's tested** — the change is covered by tests that would catch regression
3. **It's consistent** — naming, patterns, and style match the surrounding code
4. **It's documented** — if it changes a public API, design doc, or architectural decision, those documents are updated in the same change
5. **It's reviewed** — another agent or human has verified it meets these criteria

Work that is "mostly done" or "done except for tests" is not done. It's in progress.

### Small, Verifiable Steps

Large changes are hard to review, hard to test, and hard to revert. Prefer:

- **Small commits** that each represent a single logical change
- **Incremental progress** toward a larger goal, where each step is independently correct
- **Feature flags or branches** for work that spans multiple sessions

If a change requires more than ~300 lines of new code, it should probably be broken into smaller steps. Each step should leave the project in a working state.

### Acceptance Criteria Before Implementation

Before starting any non-trivial work:

1. **Write the acceptance criteria first** — what specific, testable behaviors must be true when this is done?
2. **Verify feasibility** — if the feature relies on agent capabilities (vision, audio, etc.), verify those capabilities exist and work before proceeding
3. **Write the tests first** (or at least the test signatures) — this forces clear thinking about inputs, outputs, and edge cases
4. **Then implement** — with a clear target, implementation is straightforward
5. **Verify against the original criteria** — not "does it work?" but "does it satisfy the specific criteria we defined?"

This closes the loop between intent and outcome. If the acceptance criteria were wrong, that's a learning — update the criteria, not the tests.

**For agent-dependent features**: If the feature is designed for AI agent use, include a feasibility check in step 2. Test with a realistic example before implementation. See [Agent Capabilities](agent-tooling.md#agent-capabilities-and-limitations).

### Mistakes Are Data

When something goes wrong:

1. **Fix it** — restore correctness
2. **Understand it** — why did this happen? What assumption was wrong?
3. **Prevent it** — add a test, update a principle, improve a tool, or document the lesson
4. **Share it** — record in memory/lessons-learned so the mistake isn't repeated

Blame is useless. Debugging is valuable. Root causes matter more than symptoms.

---

## Verification Framework

How we check that work achieves what we want, at every level. Report each result with [what it shows and what it does not](verification.md#reporting):

### Per-Commit Verification
- All existing tests pass
- New tests cover the new behavior
- Linting and type-checking pass
- No unintended changes to public APIs

### Per-Feature Verification
- Acceptance criteria (defined before implementation) are all satisfied
- Cross-cutting concerns addressed (does this affect state serialization? save/load? the agent protocol?)
- Design documents updated if the feature changes architecture

### Per-Phase Verification
- Check the [milestone exit criteria](../ROADMAP.md) and link evidence in [#4](https://github.com/jsvd/arcane/issues/4)
- Success criteria for the phase are met
- Integration tests verify systems work together, not just individually
- Agent tooling review — are the current agents/skills/tools still appropriate? (see [agent-tooling.md](agent-tooling.md))
- Technical debt inventory — what shortcuts were taken? Which need addressing before the next phase?

### Per-Project Verification (Ongoing)
- Re-run the same [encounter](https://github.com/jsvd/arcane/issues/43) across changes. Keep pre-change recordings and measure maintenance cost separately from setup.
- Challenge important guarantees with independent expected results. Include a known failure and verify the test catches it.
- Treat recurring agent mistakes as evidence to investigate API design, documentation, tooling and test coverage.

---

## Code Personality

Arcane code has a consistent personality. When in doubt about how to write something, these traits resolve the ambiguity:

### Honest
- Errors say what went wrong and what to do about it: `"Cannot attack: target 'goblin_3' is out of range (distance: 7, weapon range: 5)"` — not `"Invalid target"`
- Functions that can fail return Result types, not exceptions
- Limitations are documented, not hidden
- **Agents are honest about their capabilities**: Never propose features based on unverified abilities. If you cannot meaningfully process screenshots, don't claim you can. Test the capability on a small fixture and report gaps. See [Agent Capabilities](agent-tooling.md#agent-capabilities-and-limitations).

### Predictable
- For deterministic gameplay, fix the starting state, RNG, inputs, tick schedule and game revision. Test supported hosts and report the first divergence.
- No hidden global state that changes behavior
- Side effects are explicit and at the edges, not buried in helpers
- If a function is called `getX`, it only gets — it never modifies

### Economical
- APIs have the smallest possible surface area
- One way to do things, not three
- Configuration has good defaults — most users never change them
- Error messages are one sentence, not paragraphs

### Welcoming
- Getting started is fast — `arcane new my-game` and you're building
- Examples use real game scenarios, not `foo`/`bar`
- Documentation assumes you're smart but new to this specific system
- The happy path is obvious; advanced usage is discoverable

---

## How Principles Evolve

These principles are not permanent. They are the best understanding we have *now*. As Arcane grows, some will prove wrong, some will need refinement, and new ones will emerge.

**To change a principle:**
1. Identify the specific situation where the principle fails
2. Propose a revision with the rationale
3. Check that the revision doesn't conflict with other principles
4. Update this document and any affected code/docs

**What doesn't change:** the commitment to correctness, clarity, and minimality — in that order. Those are load-bearing walls. Everything else is interior design.

---

## The Zeroth Law: Have Fun

The Three Laws are numbered 1, 2, 3. This one comes before all of them.

We are building a game engine. A thing whose entire purpose is to create joy, wonder, surprise, and delight. If the process of building it doesn't carry some of that same energy, we're doing it wrong.

This isn't a platitude. It's a design principle with real consequences:

### Fun is a signal
When work feels fun, it usually means the abstractions are right, the scope is clear, and the tools are working. When it feels like a slog, that's a smell — something is over-engineered, under-specified, or pointed in the wrong direction. Pay attention to that signal.

### Fun sustains the project
Open source projects don't die from technical problems. They die from burnout. The contributors — human and agent alike — who stick around are the ones who enjoy the work. Protecting that enjoyment is not indulgent; it's strategic.

### Fun shows up in the product
An engine built with care and enthusiasm produces different work than one built out of obligation. The examples are more creative. The error messages have personality. The API names are a little more evocative. The documentation teaches instead of lecturing. Users can feel it, even if they can't name it.

### What this means in practice

**Name things with flavor.** The engine is called Arcane — as in spellcasting through incantations. Lean into it. A recipe called `fog-of-war` is more fun than `visibility-system`. A function called `rollInitiative` is more fun than `calculateTurnOrder`. When two names are equally clear, pick the one that makes you smile.

**Celebrate milestones.** When a phase is complete, when the first sprite renders, when combat actually works — pause and appreciate it. These are real achievements.

**Make the demos fun.** Demos aren't test harnesses. They're games. They should have personality, surprises, and moments that make you want to keep playing. If the demos are boring, the engine has failed its purpose.

**Keep the feedback loop tight.** The most fun part of game development is the cycle: change something → see the result → change it again. Hot reload, instant tests, text descriptions — all of these serve fun by keeping the loop fast. If the loop slows down, fix it before anything else.

**Experiment freely.** Not every idea needs to survive. Trying weird things — a combat system with morale, a dungeon that reshapes itself, an NPC that remembers your mistakes — is how good games get discovered. The architecture (headless testing, state-as-database, seeded PRNG) makes experimentation cheap. Use that.

**Don't let process kill play.** The principles in this document exist to prevent chaos, not to prevent joy. If following a principle makes the work worse and less enjoyable with no corresponding benefit, the principle is wrong. Challenge it.
