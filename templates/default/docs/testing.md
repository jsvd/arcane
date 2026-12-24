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

## Random Play

Let the engine play your game and look for broken promises. The game must be made with `defineGame`. Its invariants are declared there, next to the rules. See [simulation.md](simulation.md#say-what-must-always-hold).

```typescript
import { assertPassed, checkRandomPlay, describe, it } from "@arcane/runtime/testing";
import { game } from "./game.ts";

describe("invariants", () => {
  it("hold in 100 random games of up to 50 steps", () => {
    assertPassed(checkRandomPlay(game, { seed: 1, runs: 100, steps: 50 }));
  });
});
```

A failing game is shortened and printed as a list of actions.

A game that updates from keys can be checked too. Make each key an action:

```typescript
const played = defineGame({
  id: "my-game",
  revision: 1,
  setup: () => initialState,
  actions: {
    press: {
      description: "Press a key for one frame",
      args: { key: ["Space", "ArrowLeft", "ArrowRight"] },
      run: (state, { key }) => gameUpdate(state, key),
    },
  },
  invariants: [
    { id: "hp-in-range", revision: 1, description: "HP is never negative", state: ({ hp }) => hp >= 0 || `HP is ${hp}` },
  ],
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
