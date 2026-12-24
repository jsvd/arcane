# Testing

## Test Harness

Tests use `describe`/`it`/`assert` from `@arcane/runtime/testing`. They run in both Node.js and V8.

```typescript
import { describe, it, assert } from "@arcane/runtime/testing";

describe("combat", () => {
  it("damage reduces HP", () => {
    const state = applyDamage({ hp: 100 }, 25);
    assert.equal(state.hp, 75);
  });
});
```

Run tests:
```bash
arcane test           # discovers and runs all *.test.ts files headlessly
```

## Recordings and Goal Search

For a game built with [`defineGame`](simulation.md), `createTASSession` plays tick by tick. It can go back to a named point, try things in a branch and search for the shortest way to a goal.

```typescript
import { describe, it, assert, createTASSession } from "@arcane/runtime/testing";
import { maze } from "./game.ts";

const go = (direction: "up" | "down" | "left" | "right") => [{ type: "move", direction } as const];

it("level 1 can be solved in 20 moves", () => {
  const session = createTASSession(maze, { seed: 1, options: { level: LEVEL_1 } });
  const solution = session.findActions({
    goal: (state) => state.won,
    moves: [go("up"), go("down"), go("left"), go("right")],   // each entry is what happens in one tick
    maxTicks: 20,
  });
  assert.equal(solution.status, "found");
  if (solution.status === "found") session.play(solution.ticks);
  assert.ok(session.state.won);
});
```

`"not-within-ticks"` means that no way of up to `maxTicks` exists with these moves. `"incomplete"` means that the search ran out of `maxStates` and knows nothing more, so do not read it as impossible.

`session.recording()` returns a [recording](simulation.md#record-and-replay) of what was played.

## Property-Based Testing

Verify game logic invariants across randomly generated input sequences. The engine generates random `InputFrame`s (key presses, mouse clicks), feeds them through your update function, and checks invariants hold at every frame. Failing cases are automatically shrunk.

```typescript
import { describe, it } from "@arcane/runtime/testing";
import { assertProperty, randomKeys } from "@arcane/runtime/testing";

describe("combat math", () => {
  it("HP never goes negative", () => {
    assertProperty({
      name: "hp-non-negative",
      seed: 42,
      numRuns: 50,
      framesPerRun: 100,
      initialState: { hp: 100, maxHp: 100 },
      generator: randomKeys(["Space", "a", "d"]),
      update: (state, input) => gameUpdate(state, input),
      invariant: (state) => state.hp >= 0,
    });
  });
});
```

## Visual Testing (Draw Call Capture)

Test rendering output without a GPU. Captures draw call intent as structured data.

```typescript
import { describe, it, assert } from "@arcane/runtime/testing";
import {
  enableDrawCallCapture, disableDrawCallCapture,
  getDrawCalls, clearDrawCalls, findDrawCalls,
  assertSpriteDrawn, assertTextDrawn, assertDrawCallCount,
  assertNothingDrawnAt, assertLayerHasDrawCalls, assertScreenSpaceDrawn,
  getDrawCallSummary,
} from "@arcane/runtime/testing";
import { drawSprite, drawText } from "@arcane/runtime/rendering";
import { drawBar } from "@arcane/runtime/ui";

describe("HUD rendering", () => {
  it("shows health bar when player is damaged", () => {
    enableDrawCallCapture();

    const state = { hp: 5, maxHp: 10 };
    renderHUD(state);

    assertTextDrawn("HP");
    const bars = findDrawCalls({ type: "bar" });
    assert.equal(bars.length, 1);
    if (bars[0].type === "bar") {
      assert.equal(bars[0].fillRatio, 0.5);
    }

    disableDrawCallCapture();
  });
});
```

### Capture API

```typescript
enableDrawCallCapture();           // start capturing
disableDrawCallCapture();          // stop capturing

getDrawCalls();                    // all draw calls this frame
getDrawCallSummary();              // { total: 4, sprite: 2, text: 1, bar: 1 }
clearDrawCalls();                  // reset between frames

findDrawCalls({ type: "sprite" });               // filter by type
findDrawCalls({ type: "text", screenSpace: true }); // filter by property
findDrawCalls({ x: 100, y: 200 });               // filter by position

assertSpriteDrawn({ textureId: 1 });
assertTextDrawn("HP: 10");
assertDrawCallCount("sprite", 2);
assertNothingDrawnAt(500, 500);
assertLayerHasDrawCalls(1);
assertScreenSpaceDrawn("text");
```

When a visual assertion fails, use `getDrawCallSummary()` or `getDrawCalls()` to dump the full frame for inspection.
