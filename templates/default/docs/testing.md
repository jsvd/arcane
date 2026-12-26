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
arcane test                                 # all *.test.ts files
arcane test src/game.test.ts                # one file
arcane test src/game.test.ts --name reduces   # only the tests with this in their name, or in that of their describe
```

`console.log(state)` in a test prints before the result of its file.

Files run side by side, one for each processor, so the longest one decides how long you wait. Split a file that plays thousands of drawn frames, or play its rules with `step` and draw only the frames that it looks at.

## What a Pass Shows

| Check | A pass means | It does not mean |
| --- | --- | --- |
| A test with fixed inputs | These inputs give this result | Other inputs do too |
| [Random play](#random-play) | The promise held in the games of this seed | No game breaks it |
| [Every state](#every-state-of-a-small-game), with `frontier 0` | It holds in every state from this start, with the dice of this seed | It holds for other levels or seeds |
| [Recorded frame](#testing-what-is-drawn) | The game drew this sprite here | Anyone can see it, or it looks right |
| Someone played it | How it was for them | The rules are correct |

`NOT TESTED` and `UNKNOWN` are not passes, and `assertPassed` throws for both. When you report a result, copy its name, seed and limits, and name what you skipped. Show that the check can fail: break the rule once and see it fail. [More about evidence](https://github.com/jsvd/arcane/blob/main/docs/verification.md).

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

`session.recording()` returns a [recording](recordings.md#record-and-replay) of what was played. A session keeps all of it. To start one at a tick of a recording, use `createTASSession(maze, fork(maze, recording, 40, "try"))`.

## Every State of a Small Game

Can the player get stuck? For a puzzle with a few thousand states, let the engine visit all of them.

```typescript
import { assertPassed, checkReachableStates, it } from "@arcane/runtime/testing";
import { puzzle } from "./game.ts";

it("can be solved, and never gets stuck", () => {
  assertPassed(checkReachableStates(puzzle, { seed: 1, options: { level: LEVEL_1 }, goal: (state) => state.won }));
});
```

It fails if no way to the goal exists, if some state has no way there any more, or if an [invariant](simulation.md#say-what-must-always-hold) breaks. The report then lists a shortest game that shows it, such as the one that spends the only key on a chest.

| In the report | Meaning |
| --- | --- |
| `UNKNOWN: … limit` | There are more than `maxStates` states (default 10,000). Nothing was shown, so do not read it as impossible |
| `frontier 0` | Every state was visited |

- **Counters make every state new.** A turn count or a log in the state means that the search never ends. Reset one that no rule reads in a copy of the game: `defineGame({ ...puzzle, systems: [{ id: "forget", run: (s) => ({ ...s, moves: 0 }) }] })`. Or set `maxSteps: 8` to check the invariants of every game up to that length.
- **A lost game is a dead end** unless the goal accepts it: `goal: (state) => state.phase !== "playing"`.
- It plays one action per step, with the dice of one seed. In a real-time game, list the keys that can be held together in `moves`, as for `findActions`.

## Random Play

Let the engine play your game and look for broken promises. The game must be made with `defineGame`. Its invariants are declared there, next to the rules. See [simulation.md](simulation.md#say-what-must-always-hold).

```typescript
import { assertPassed, checkRandomPlay, describe, it } from "@arcane/runtime/testing";
import { game } from "./game.ts";

describe("invariants", () => {
  it("hold in 100 random games of up to 200 steps", () => {
    assertPassed(checkRandomPlay(game, { seed: 1, runs: 100, steps: 200 }));
  });
});
```

These numbers are the default. 200 steps are three seconds of a game with 60 ticks a second, so give such a game more: `steps: 2000, runs: 10` costs the same. What breaks late is found by longer games, and not by more of them.

**Start in the middle.** Random actions rarely reach the last room. With `world`, every game begins in that world:

```typescript
import { seek } from "@arcane/runtime/sim";
import { wayToTheLastRoom } from "./runs.ts";   // a recording

const lastRoom = seek(game, wayToTheLastRoom, 340);  // the world after 340 ticks of it
assertPassed(checkRandomPlay(game, { seed: 1, world: lastRoom }));
```

To begin with another level, give the [start options](simulation.md#start-options) in place of a world: `{ seed: 1, options: { level: "attic" } }`.

A failing game is shortened and printed as a list of actions. It can be [kept as a file](simulation.md#say-what-must-always-hold) that runs with your tests.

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

## Compare Two Versions

What does one more point of attack do? Let scripted players play the same seeds before and after the change. The game must be made with `defineGame`.

```typescript
import { compareCorpora, comparisonText, playCorpus, randomLegal } from "@arcane/runtime/testing";
import type { CorpusPlan, Policy } from "@arcane/runtime/testing";
import { defineGame } from "@arcane/runtime/sim";
import { game, newGame } from "./game.ts";
import type { State } from "./game.ts";

const headsOn: Policy<typeof game> = {
  id: "heads-on",
  version: 1,                                     // raise it when the policy chooses differently
  play: (rng) => (state) => state.potion && rng.int(1, 4) === 1 ? [{ type: "drink" }] : [{ type: "attack" }],
};

const plan: CorpusPlan<typeof game> = {
  seeds: Array.from({ length: 100 }, (_, i) => i + 1),
  policies: [randomLegal, headsOn],
  maxSteps: 200,
  ended: ({ hero, goblin }) => (goblin.hp <= 0 ? "won" : hero.hp <= 0 ? "lost" : null),
  measure: (states) => ({ damage: states[0].hero.hp - states.at(-1)!.hero.hp }),
};

const stronger = defineGame({ ...game, revision: 2, setup: (): State => ({ ...newGame(), attack: 6 }) });
console.log(comparisonText(compareCorpora(playCorpus(game, plan), playCorpus(stronger, plan))));
```

- **Outcomes** are `won`, `lost`, `stuck` (the policy had no move, threw, or only had moves refused), `crash` (a rule threw), `out-of-budget` (more than `maxSteps`) and `unreachable`. For the last one, add `unreachable: (state) => reason or null` to the plan.
- **Every number has its sample size and a 95% interval.** If the interval of a change includes 0, the change was not shown. Play more seeds.
- **`play` starts one game.** Keep what the policy remembers in there, draw only from `rng`, and return null when there is no move. `legalActions(game, state)` from `@arcane/runtime/sim` lists what is allowed.
- **Look at one game:** `recordGame(game, plan, "heads-on", 7).recording` is a [recording](recordings.md#record-and-replay) of seed 7. The comparison names the seed that changed most.
- **Scripts are not players.** A win rate says how a script fares. It does not say whether the game is fun or fair. Let people play it.

## How Hard Is a Level?

In a game in real time, random keys get nowhere, and a search over ticks is too large. Write a player that knows a little: a function from the state to the keys that it holds. `playCorpus` lets it play each level many times.

```typescript
// tools/measure.ts
import { corpusText, playCorpus } from "@arcane/runtime/testing";
import type { CorpusPlan, Policy } from "@arcane/runtime/testing";
import { actionsFor, game } from "../src/game.ts";

/** Runs, and jumps when a spike is near. It sees each one up to a fifth of a second late. */
const hasty: Policy<typeof game> = {
  id: "hasty",
  version: 1,
  play(rng) {
    let wait = rng.int(0, 12);                    // what it remembers, for one game
    return (state) => {
      const near = state.spikes.some((x) => x > state.x && x < state.x + 40);
      if (near && wait-- > 0) return actionsFor(["ArrowRight"], state);
      if (near) wait = rng.int(0, 12);
      return actionsFor(near ? ["ArrowRight", "Space"] : ["ArrowRight"], state);
    };
  },
};

const plan = (level: string): CorpusPlan<typeof game> => ({
  seeds: Array.from({ length: 24 }, (_, i) => i + 1),
  policies: [hasty],
  maxSteps: 120 * 60,                             // ticks, here two minutes
  start: (seed) => ({ seed, options: { level } }),
  ended: ({ phase }) => (phase === "won" ? "won" : phase === "caught" ? "lost" : null),
  measure: (states) => ({ seconds: states.length / 60 }),
});

for (const level of ["hall", "attic"]) console.log(level, corpusText(playCorpus(game, plan(level))));
```

- **`actionsFor` is yours.** It makes actions from the keys that are down. Use the same function for the real keys in your frame loop.
- **Two players say more than one:** one that knows the way and is careless, and one that knows nothing and is careful. A player that gets stuck often shows a fault in the rules.
- `measure` sees every state and no events. To count noises or catches, keep the count in the state. `report.games` has the outcome and steps of each game.
- To see what a change of the rules does to a level, give both reports to `compareCorpora`, as above.
- Several workers can share the seeds. `mergeCorpora(parts)` gives the report that one of them would have made.

## Rules in Node

`arcane test` gives a test no arguments, files or workers. For a script that needs them, such as the one above, use `tools/` and Node 24. `runtime/node.mjs` tells Node where `@arcane/runtime` is, also in the workers that the script starts:

```bash
node --import ./runtime/node.mjs tools/measure.ts
```

Tests run there too: put `--test src/game.test.ts` in place of the script. Drawing calls do nothing there that anyone can see, and [physics](#physics) throws. `arcane check` [checks the types](assets.md#pictures-from-your-own-script) of `tools/`.

## Start at a Level

To look at level 7, nobody should have to play the six before it. Ask in `src/visual.ts` for what the game starts with:

```typescript
import { startOptions } from "@arcane/runtime/game";

const { level, seed } = startOptions({ level: 1, seed: 42 }); // what a player gets
let world = createWorld(game, { seed, options: { level } });
```

```
arcane dev --set level=7                                   # a window
arcane call src/visual.ts --set level=7 describe_state     # without one, and pictures too
```

- A default is a number, a text, or true or false, and the value has to be of the same kind.
- A name that no part of the game asks for is an error, so a typo does not start another level.
- In a browser build with `--debug`, write `index.html?level=7`. In the build for players it does nothing.
- An edit while `arcane dev` runs keeps the world, not the options: the game goes on in the level where it is.
- In tests all values are the defaults. Give the options to `createWorld` there.

## Testing What Is Drawn

Drawing works in tests, without a window or GPU. `recordFrame()` runs your drawing code and returns the frame it makes.

```typescript
import { describe, it, assert, recordFrame, assertTextDrawn } from "@arcane/runtime/testing";
import { renderHUD } from "./render.ts";

describe("HUD", () => {
  it("shows half a health bar at half health", () => {
    const frame = recordFrame(() => renderHUD({ hp: 5, maxHp: 10 }));

    assertTextDrawn(frame, "HP 5", { screenSpace: true });
    const [background, fill] = frame.sprites.filter((sprite) => sprite.color);
    assert.equal(fill.w, background.w / 2);
  });
});
```

`playFrame()` runs your game's `onFrame` callback once, with the input you give it:

```typescript
import { playFrame, assertTextDrawn } from "@arcane/runtime/testing";

await import("./visual.ts");                           // calls onFrame() or createGame()
playFrame({ keysPressed: ["Enter"] });                 // 1/60 s passes, unless you set dt
assertTextDrawn(playFrame({ dt: 0.5 }), "Level 1");
```

### What a frame holds

| Field | Contents |
|---|---|
| `sprites` | Position, size, layer, tint, UV and so on. Rectangles, bars and panels are sprites with a `color`. Tiles and glyphs are here too |
| `meshes` | What `drawMesh()` drew. `vertices` is where each one ended up, after deforming, mirroring and turning. The same mesh keeps its `meshId` |
| `texts` | `content`, `x`, `y`, `scale`, `layer`. Characters that the font lacks are missing |
| `shapes` | The triangles and lines that circles and other shapes are made of |
| `sdf` | SDF shapes |
| `camera`, `background`, `lighting` | As they were at the end of the frame |
| `effectParams`, `audio` | Writes and sound commands of this frame, in order |

Every sprite, mesh, text and shape says whether it is in `screenSpace` and which render `target` it went to (`null` for the window). Lists are in drawing order. These are plain arrays, so use `filter`, `length` and `find`.

```typescript
assertSpriteDrawn(frame, { textureId: hero, x: 100 });  // a sprite with these fields
assertTextDrawn(frame, "HP: 10");                       // a text that contains this
assertNothingDrawnAt(frame, 500, 500);                  // no sprite, tile or letter covers this point
```

The camera, tilemaps and lights also answer in tests: `getCamera()` returns what `setCamera()` set, within the bounds. A test does not see pixels, so check shaders and lighting in `arcane dev`.

## Play the Page

A phone gets the page of `npm run web`, which is another program than the window. This opens it in Chromium with the size, the notch and the fingers of a phone. No graphics card is needed:

```
npm run web
node runtime/browser/play.mjs dist/web '["title", {"tap":[195,500]}, {"wait":1}, {"hold":[[330,780]],"for":1,"picture":"jump"}]'
```

It writes `.arcane/page/title.png` and `jump.png`, prints what the page complains about, and ends with code 1 if there was an error. `--size sideways` turns the phone, and `desk` is a computer. The head of the file lists all steps: keys, waiting, reloading to see whether a save survives, and printing a value.

- **On a slow computer, start with `{"frames": 1}`.** It stops the clock of the page, and time only passes in the steps. Nothing is lost while it takes a picture.
- **A whole game** needs a script, such as `tools/page.ts`. Play the game in Node with [`playFrame`](#testing-what-is-drawn), give the same fingers to the page, and compare the end:

```typescript
import { openPage } from "../runtime/browser/play.mjs";

const page = await openPage("dist/web");
await page.stopClock();
for (const { touches, frames } of presses) await page.play({ touches, frames }); // fingers as { id, x, y }
const saved = await page.evaluate("Object.values(localStorage)"); // the same as the save in Node?
await page.close();
if (page.problems.length) throw new Error(page.problems.join("\n"));
```

It needs Chromium or Chrome: in a usual place, or in `CHROME_PATH`. It says nothing about the speed of a phone.

## Physics

[Rigid body physics](physics.md) runs in `arcane test`. Node does not have it, and every physics function throws there.
