# Games with `step`

Use this for games with rules worth testing: items, statuses, cards, combat, or real-time play that should be the same on every machine. A game is data plus rules, and one function applies them. Keys, agents and tests all call it, so they cannot disagree.

`arcane new my-game --structured` creates a working example. A small game that only moves and draws things does not need any of this.

## The parts

```typescript
import { createWorld, defineGame, step } from "@arcane/runtime/sim";

type State = { hero: { hp: number }; goblin: { hp: number }; weapon: "fists" | "sword" };

const attackOf = ({ weapon }: State) => (weapon === "sword" ? 4 : 1);

const skirmish = defineGame({
  id: "skirmish",
  revision: 1,
  turnBased: true,
  events: { equipped: { item: ["sword"] }, damage: { target: ["hero", "goblin"], amount: "int" } },
  setup: (): State => ({ hero: { hp: 10 }, goblin: { hp: 6 }, weapon: "fists" }),

  actions: {
    equip: {
      description: "Draw a weapon",
      args: { item: ["sword"] },
      available: (state, { item }) => state.weapon !== item || `The ${item} is already in hand`,
      run(state, { item }, ctx): State {
        ctx.emit("equipped", { item });
        return { ...state, weapon: item };
      },
    },
    attack: {
      description: "Hit the goblin",
      available: (state) => state.goblin.hp > 0 || "The goblin is already dead",
      run(state, _args, ctx): State {
        const amount = attackOf(state);
        ctx.emit("damage", { target: "goblin", amount });
        return { ...state, goblin: { hp: Math.max(0, state.goblin.hp - amount) } };
      },
    },
  },
});

let world = createWorld(skirmish, { seed: 7 });
const result = step(skirmish, world, [{ type: "attack" }]);
world = result.world;      // the next world
result.events;             // [{ type: "damage", target: "goblin", amount: 1, cause: { action: "attack", index: 0 } }]
result.rejected;           // actions that did not run, each with its reason
```

| Part | Use it for |
| --- | --- |
| `setup(rng, options)` | The first state, for example from a [level](#start-options). Write it above the rules, because their types come from it |
| `actions` | What a player or agent can ask for. `available` returns `true` or a reason |
| `systems` | What happens every turn or tick after the actions, such as enemies and poison |
| `reactions` | What happens because of an event, such as loot after a defeat |
| `invariants` | What must always hold. See [below](#say-what-must-always-hold) |
| `events` | What rules tell each other and the screen. Each one names its cause |
| `modifiable`, `modifiers` | A value that others may change before it is used, such as damage. See [below](#add-a-feature-as-a-module) |

Arguments and event fields are `"int"`, `"number"`, `"string"`, `"boolean"` or a list of strings.

## Rules for rules

- **Return a new state.** `{ ...state, weapon: item }`, never `state.weapon = item`. The state is frozen, so an edit throws and names the rule.
- **Write the return type:** `run(state, args, ctx): State`. TypeScript then catches a misspelled field.
- **Keep the state plain.** Numbers, strings, booleans, arrays and plain objects. A `Map`, a function or `NaN` is refused at once, with its path.
- **Draw with `ctx.rng`** (`int`, `float`, `pick`, `shuffle`, `roll`), never `Math.random()`. The cursor is in the world, so a saved game continues with the same draws.
- **Work values out** instead of storing them. `attackOf(state)` cannot be out of date after an equip. A stored `attack` can.
- **Do not import rendering.** Rules emit events. The screen reads them. Reading keys, frame time, the camera, the window size or physics bodies in a rule throws.
- **Use `sin` and `cos` from `@arcane/runtime/sim`.** `Math.sin` and `Math.cos` can differ in the last digit between Node and the game window.

## Order

1. Each action, in the order given. After each one, the reactions to its events, and to theirs.
2. If at least one action ran, or the game is not `turnBased`: each system, with its reactions.
3. `tick` goes up by one.

Events are handled in the order they were emitted. A reaction sees the state after the whole rule that emitted the event.

Systems, reactions to the same event, and modifiers of the same value run in the order given by `after`. Where nothing is declared, their IDs decide, so the order of the lists has no effect. Write `after: ["loot"]` whenever the order matters.

A refused action changes nothing and spends no random draws. If a rule throws, `step` throws and you still hold the old world.

## Playing it

Keep one world and one `commit`. Give the same `commit` to the agent.

```typescript
function commit(result: StepResult<typeof skirmish>): void {
  world = result.world;
  for (const event of result.events) {
    if (event.type === "damage") shakeCamera(4, 0.15);
  }
}

app.onFrame(() => {
  if (isKeyPressed("Space")) commit(step(skirmish, world, [{ type: "attack" }]));
  draw(world.state);
});

registerAgent({ game: skirmish, world: () => world, commit });
```

An agent sees which actions are legal and why others are not, previews them, and can name the `tick` it decided for. Try it without a window:

```bash
arcane call src/visual.ts list_actions execute_action '{"name":"attack","tick":0}'
```

While `arcane dev` runs, an edit keeps this world: the game goes on at the same tick with the new rules. If you change the shape of the state, the old code goes on until you say how to read the old state, or start over with `hot_reload` and `{"state":"reset"}`:

```ts
registerAgent({
  game: skirmish, world: () => world, commit,
  saves: { version: 2, migrations: [{ version: 2, description: "add mana", up: (s: any) => ({ ...s, mana: 3 }) }] },
});
```

| You want | Do this |
| --- | --- |
| Undo | Keep the old `world` and assign it back |
| Go back to any tick, or try two ways | [`seek` and `fork`](#go-back-and-try-something-else) |
| Preview | Call `step` and ignore the world it returns |
| Save | `saves.save(world)`. See [saves](saves.md) |
| Find broken rules | `assertPassed(checkRandomPlay(game, { seed: 1 }))` in a test |
| Find dead ends in a puzzle | `checkReachableStates(game, { seed: 1, goal })`. See [testing](testing.md#every-state-of-a-small-game) |
| See what a balance change does | `compareCorpora(playCorpus(before, plan), playCorpus(after, plan))`. See [testing](testing.md#compare-two-versions) |
| Start a chosen level | [Start options](#start-options) |
| Start from any state, for a test | `{ ...createWorld(game, { seed }), state }` |

## Start options

What a new game needs to know besides the seed goes through `setup`. Options are plain data, so a recording can start the same game again.

```typescript
const maze = defineGame({
  id: "maze",
  revision: 1,
  turnBased: true,
  setup: (_rng, { level }: { level: string }): State => parseLevel(level),
  actions: { /* … */ },
});

let world = createWorld(maze, { seed: 1, options: { level: "#@ $.#" } });
```

Pass the window size this way too, because rules cannot read it.

## Real-time games

Declare `tickRate` and let a ticker turn frame time into ticks. The rules then run at 60 ticks per second at any frame rate from 12 up. Below that the game slows down. The same actions in the same ticks give the same game.

```typescript
import { createTicker, createWorld, defineGame, step } from "@arcane/runtime/sim";

const TICK_RATE = 60;
const runner = defineGame({
  id: "runner",
  revision: 1,
  tickRate: TICK_RATE,
  setup: () => ({ x: 0, y: 0, vy: 0 }),
  actions: {
    right: { description: "Run right for one tick", run: (s) => ({ ...s, x: s.x + 200 / TICK_RATE }) },
    jump: {
      description: "Jump",
      available: (s) => s.y === 0 || "Already in the air",
      run: (s) => ({ ...s, vy: 400 }),
    },
  },
  systems: [{
    id: "gravity",
    run(s) {
      const y = Math.max(0, s.y + s.vy / TICK_RATE);
      return { ...s, y, vy: y === 0 ? 0 : s.vy - 900 / TICK_RATE };
    },
  }],
});

const ticker = createTicker(runner);
let world = createWorld(runner, { seed: 1 });
let previous = world;

app.onFrame(({ dt }) => {
  if (isKeyPressed("p")) ticker.paused ? ticker.resume() : ticker.pause();
  if (isKeyPressed("Space")) ticker.queue({ type: "jump" });       // once, on the next tick
  ticker.advance(dt, (once) => {
    const held = isKeyDown("ArrowRight") ? [{ type: "right" } as const] : [];
    previous = world;
    world = step(runner, world, [...held, ...once]).world;
  });
  // Draw between the last two ticks, so motion is smooth on a fast screen.
  const x = previous.state.x + (world.state.x - previous.state.x) * ticker.fraction;
  drawHero(x, world.state.y);
});
```

- **Give key presses to `queue`.** A frame can run no tick or several. A press put into the step directly would be lost or counted twice.
- **Never pass `dt` to a rule.** One tick is always `1 / tickRate` seconds.
- After a long stall at most 5 ticks run and the rest is dropped. Change it with `createTicker(game, { maxCatchUp })`.

## Record and replay

A recorder keeps how the game started and the actions of each tick. Add it to `commit`.

```typescript
import { createRecorder, decodeRecording, encodeRecording, replay } from "@arcane/runtime/sim";

const recorder = createRecorder(skirmish, { seed: 7 });
let world = recorder.world;

function commit(result: StepResult<typeof skirmish>): void {
  world = result.world;
  recorder.record(result);
}

const json = encodeRecording(recorder.recording());   // text, for a file or a bug report
```

In a test, play it again. The same recording gives the same game in Node, in `arcane test` and in the window:

```typescript
it("replays the bug report", () => {
  const { world, divergence } = replay(skirmish, decodeRecording<typeof skirmish>(json));
  assert.equal(divergence?.message, undefined);
  assert.equal(world.state.goblin.hp, 0);
});
```

- **Raise `revision`** when a rule change makes old recordings play differently. `replay` refuses another revision instead of guessing.
- **`divergence`** names the first tick that differs and its actions. Record with `{ checkpointEvery: 1 }` to also get the field and both values.
- `replay(game, recording, { to: 40 })` stops at tick 40, to look at the world there.
- **A recorder keeps the last 36,000 ticks,** ten minutes at 60 per second. After that a recording starts from a later world, and `missing` says which ticks are gone. Use `{ keep: "all" }` for a whole run, or a smaller number. `recorder.clear()` drops everything before now.
- After an undo, call `recorder.rewind(world)`. After loading a save, start a new one: `createRecorder(game, { world })`.
- To check that your rules do not read anything outside the state, replay a recording right after making it.

## Go back and try something else

`seek` gives the world at any tick of a recording. `fork` starts a branch there. A branch is a recorder of its own, so the first run stays as it was and can go on later.

```typescript
import { createRecorder, fork, seek, step } from "@arcane/runtime/sim";
import type { Recorder, StepResult } from "@arcane/runtime/sim";

const options = { checkpointEvery: 60 };              // seek plays at most 59 ticks
let live = createRecorder(runner, { seed: 1 }, options);
const branches = new Map<string, Recorder<typeof runner>>([["main", live]]);

function commit(result: StepResult<typeof runner>): void {
  live.record(result);
  for (const event of result.events) playSoundFor(event);   // the only place that makes noise
}
// Draw live.world. Give agents world: () => live.world.

const recording = live.recording();
seek(runner, recording, 200).state;                   // look at tick 200. Nothing else happens

live = createRecorder(runner, fork(runner, recording, 200, "jump early"), options);
branches.set("jump early", live);                     // play on from tick 200

live = branches.get("main")!;                         // back, exactly as it was
branches.delete("jump early");                        // forget the branch
```

- **Seeking is silent.** It returns a world and no events, so no sound plays twice. This works because rules only emit events. A rule that calls `playSound`, `shakeCamera`, `spawnBurst`, `saves.save` or something like them throws.
- `encodeRecording(live.recording())` of a branch is complete. It holds the world where it began and `start.lineage`, the forks that led to it.
- Both throw, and change nothing, for a tick that is not in the recording or was dropped, for rules with another `revision` or another result, and while a native physics world exists.
- Give each branch its own ticker, and register the agent again after a switch if it should `rewind` to the start of that branch.

To try another rule from a tick you already played, use `compareBranches` from `@arcane/runtime/testing`. It plays both versions with the same inputs, or lets a scripted player react to each, and names the first tick and field that differ and the rule that changed it. Give `registerAgent` a `createBranchSession`, and an agent can compare rules in the running game while you take over either branch. Your run waits, and its save files cannot be written meanwhile.

## Say what must always hold

An invariant is a promise about the game. Declare it once, beside the rules. Tests then try to break it with random actions, and `checked` looks at it after every live step.

```typescript
invariants: [
  {
    id: "hp-in-range",
    revision: 1,
    description: "HP is never negative",
    state: ({ hero, goblin }) => (hero.hp >= 0 && goblin.hp >= 0) || `hero ${hero.hp}, goblin ${goblin.hp}`,
  },
  {
    id: "hits-hurt",
    revision: 1,
    description: "An attack lowers the goblin's HP",
    when: ({ events }) => events.some((event) => event.type === "damage"),
    step: ({ before, after }) => after.goblin.hp < before.goblin.hp || `the goblin still has ${after.goblin.hp} HP`,
  },
],
```

| Field | Use |
| --- | --- |
| `state(state)` or `step({ before, actions, after, events, applied, rejected })` | Return `true`, or the reason why it does not hold, alone or as `{ code, reason }` |
| `when` | Where it applies. Leave it out if that is everywhere |
| `id`, `revision` | Its name in reports. Raise `revision` when you change what it means |

**In tests:** play 100 random games. The engine also checks that refused actions change nothing and that no rule throws.

```typescript
import { assertPassed, checkRandomPlay } from "@arcane/runtime/testing";

it("keeps its promises in random games", () => {
  assertPassed(checkRandomPlay(skirmish, { seed: 1 }));
});
```

A failure prints the reason and a short list of actions that leads to it. The report has them as a [recording](#record-and-replay) too, in `results[i].counterexample`. It fails too when an invariant never applied, when an action could not be played, or when time ran out. A pass means that these games were fine. It is not a proof.

**Keep a failure.** Save it as a file, and play it in every test run. When the reason has values in it, return `{ code: "below-zero", reason }` from the invariant, so that a shorter game is recognised as the same failure.

```typescript
import { createFailure, encodeFailure } from "@arcane/runtime/testing";

const result = checkRandomPlay(skirmish, { seed: 1 }).results.find(({ verdict }) => verdict === "failed")!;
// In a test, once. The failure message is the file: put it in src/failures/goblin-hp.json.
throw new Error(encodeFailure(createFailure(skirmish, result, { module: "src/game.ts", export: "skirmish" })));
```

```typescript
import { decodeFailure, replayFailure } from "@arcane/runtime/testing";
import saved from "./failures/goblin-hp.json" with { type: "json" };

it("still has the known defect", () => {
  replayFailure(skirmish, decodeFailure(JSON.stringify(saved)));
});
```

The file says `"expect": "fails"`, so the test passes while the defect is there. After the fix it fails. Write `encodeFailure(updateFailure(skirmish, failure, "passes"))` to the file, and from then on the test fails if the defect comes back. It also says so when the revision, the invariant, an action or a saved world no longer fits.

**While developing:** use `const game = checked(skirmish)` for `step` and `registerAgent`. A step that breaks an invariant throws, and you still hold the old world. Give players the plain game, whose steps cost nothing extra.

**Numbers as arguments:** random play tries every value of a list or a boolean. For `"int"`, `"number"` and `"string"`, say what is worth trying:

```typescript
playCard: {
  description: "Play a card by its position in the hand",
  args: { card: "int" },
  choices: (state) => state.hand.map((_, card) => ({ card })),
  // …
},
```

## Describe a game

`describeGame` lists the actions, the rules in the order they run, the events, and who reads and writes each field. Give it recordings to play and the functions that the screen uses.

```typescript
import { describeGame } from "@arcane/runtime/sim";

const manifest = describeGame(skirmish, {
  runs: { win: { recording: recorder.recording(), test: "game.test.ts" } },
  views: { hud: hudText },                       // or a list: ["state.hero.hp"]
});

manifest.paths.find(({ path }) => path === "state.goblin.hp")?.writers;
// [{ by: "action:attack", basis: "observed", runs: ["win"] }]
manifest.problems;   // for example two reactions that write one field without an `after`
manifest.unknown;    // rules that never ran, and rules that could not be followed
```

- **Observed is not complete.** It covers the given runs. A writer that is missing may only need another run.
- `whole: true` on a reader means that it copied the object, so any field in it may matter.
- A new rule appears once it is registered in `defineGame`. There is no second list to keep.

## Find who changes a field

```bash
arcane explain goblin.hp --writers
arcane impact goblin.hp            # who depends on it, and which tests to run first
```

This needs `evidence`, the same runs and views as for [`describeGame`](#describe-a-game):

```typescript
registerAgent({
  game: skirmish, world: () => recorder.world, commit,
  recording: () => recorder.recording(),   // for "why did it change?" in the live game
  restore: (world) => { recorder = createRecorder(skirmish, { world }); },   // after an edit. Declare it with `let`
  evidence: () => ({ runs: { win: { recording: winningRun(), test: "game.test.ts" } } }),
});
```

Add a run for each new action or effect. What no run reaches is reported as unknown. `arcane explain` and the MCP tools `understand`, `explain` and `impact` answer the same in a running game.

The answers cover only the runs you give. To find every place, also those that no run reached, search. In the structured example, all rules are in `rules.ts` and all registrations are in `game.ts`.

1. Search `rules.ts` for the field name. Only that file writes state. For `hp` this finds `hurt`, which all damage goes through, and the two functions that create an enemy.
2. Search `game.ts` for the function. The entry around it says when it runs: an action, a system or a reaction.
3. Change the function. Do not write the field from somewhere else.

## Find out why a field changed

`explainChange` plays one tick of a recording again and names every rule that changed a field, in order.

```typescript
import { createTracer, explainChange } from "@arcane/runtime/sim";

const why = explainChange(skirmish, recorder.recording(), "state.goblin.hp", 12);
why.from; why.to;                          // the values before and after tick 12
why.writes[0].by;                          // "action:attack"
why.writes[0].causes;                      // from the action or system that began it, over events, to the writer
why.writes[0].reads;                       // what the writer looked at, such as armor, with values and lines
why.attribution;                           // "complete", "incomplete" or "unknown"
```

To ask during a live game, step it with a tracer. The results are the same as with `step`.

```typescript
const tracer = createTracer(skirmish, { fields: ["state.goblin.hp"] });
world = tracer.step(world, [{ type: "attack" }]).world;
tracer.explain("state.goblin.hp");         // its latest change. Give a tick to ask about that one
```

- **`by: null` means that no rule did it.** The world was edited between two steps, or came from a step that was not traced. `why.unknown` has the reason.
- Use plain `step` for previews. A tracer follows one game, and starts over when it gets an earlier world.
- Name the fields. Without `fields` the whole state is traced, which takes more time and memory. `[*]` is any entry of a list, as in `state.units[*].hp`.

## Add a status effect

This adds poison to the structured example. A dagger poisons, and poison takes 1 HP per turn for three turns.

**1. State.** In `rules.ts`, add the field to the enemy. TypeScript then points at the two functions that create an enemy. Give both `poison: 0`.

```typescript
enemy: { id: EnemyId; hp: number; poison: number };
```

**2. Event.** Add it to `events`. TypeScript then points at `eventText` in `render.ts`, which needs a line for it.

```typescript
poisoned: { turns: "int" },
```

**3. Rules.** Damage still goes through `hurt`, so defeat and loot work without more code.

```typescript
export function applyPoison(state: State, turns: number, ctx: Context): State {
  ctx.emit("poisoned", { turns });
  return { ...state, enemy: { ...state.enemy, poison: turns } };
}

export function sufferPoison(state: State, ctx: Context): State {
  const { enemy } = state;
  if (enemy.poison === 0) return state;
  return hurt({ ...state, enemy: { ...enemy, poison: enemy.poison - 1 } }, "enemy", 1, ctx);
}
```

**4. Registration.** In `game.ts`, say when they run. The dagger reacts only to damage caused by an action. Otherwise poison would renew itself.

```typescript
systems: [
  // enemyTurn stays as it is
  { id: "poison", after: ["enemyTurn"], run: (state, ctx) => sufferPoison(state, ctx) },
],
reactions: [
  // loot and nextRoom stay as they are
  {
    id: "venom",
    on: "damage",
    run: (state, { target, cause }, ctx) =>
      target === "enemy" && "action" in cause && state.weapon === "dagger" ? applyPoison(state, 3, ctx) : state,
  },
],
```

**5. Test.** Nothing here opens a window.

```typescript
it("poisons with a dagger until the poison runs out", () => {
  const enemy = { id: "ogre", hp: 15, poison: 0 } as const;
  const { world } = play([attack, { type: "equip", item: "sword" }], start({ weapon: "dagger", inventory: ["dagger", "sword"], enemy }));
  // The dagger deals 2, then the poison deals 1 on each of the two turns.
  assert.deepEqual(world.state.enemy, { id: "ogre", hp: 11, poison: 1 });
});
```

## Add a feature as a module

A status effect as above is part of the game. A feature that should be kept apart, switched off or shared can be a module. It has its own part of the state and its own rules. Start with the game itself. For one or two effects a module is more to read, not less.

**1. The game offers something.** A value that others may change, and events that it answers:

```typescript
events: { damage: { target: ["hero", "goblin"], amount: "int" }, heal: { amount: "int" } },
modifiable: { damage: { value: "int", about: { target: ["hero", "goblin"] } } },
// in the rule that hits
const amount = ctx.modify("damage", attackOf(state), { target: "goblin" });
// so that modules can ask for HP
reactions: [{ id: "heal", on: "heal", run: (state, { amount }): State => ({ ...state, hero: { hp: state.hero.hp + amount } }) }],
```

**2. The module.** First what it is and sees, then what it does. Rules get its own part under its ID and what `reads` lists. They return its own part.

```typescript
import { combine, defineModule } from "@arcane/runtime/sim";

const amulet = defineModule(skirmish, {
  id: "amulet",
  revision: 1,
  reads: { heroIsWeak: ({ hero }) => hero.hp < 5 },
  setup: () => ({ charges: 2 }),
}, {
  modifiers: [{
    id: "ward",
    of: "damage",
    run: ({ amulet }, amount, { target }) => target === "hero" && amulet.charges > 0 ? Math.max(0, amount - 1) : amount,
  }],
  systems: [{
    id: "glow",
    run({ amulet, heroIsWeak }, ctx) {
      if (!heroIsWeak || amulet.charges === 0) return amulet;
      ctx.emit("heal", { amount: 3 });
      return { charges: amulet.charges - 1 };
    },
  }],
});
```

**3. Put them together.** The result is an ordinary game for `step`, recorders, agents and tests. Test a module alone with `combine(skirmish, [amulet])`.

```typescript
export const game = combine(skirmish, [amulet, armor], { after: { ward: ["absorb"] } });
createWorld(game, { seed: 7 }).state.amulet.charges; // 2
```

- **Order.** The list has none. If two modules change one value, say which comes first with `after`. `describeGame(game).problems` lists pairs that lack it.
- **A module cannot change the game's state.** It changes a `modifiable` value, or emits an event that the game reacts to.
- **Rules of the game must return `{ ...state, … }`,** or the parts of modules get lost.
- **Saves.** Adding or removing a module changes the state. Raise the save version and [migrate](saves.md). Recordings fit only the same modules with the same revisions.

## Common mistakes

| Message | Fix |
| --- | --- |
| `Action "hit" failed: it edited its input` | Return a new object |
| `Action "hit" failed: it returned nothing` | Add `return` |
| `state.hero.hp is NaN` | The named rule made a bad number |
| `more than 1000 events in one step` | Two reactions answer each other. Check `event.cause`, or use up a charge |
| `broke an invariant` | The named promise does not hold after this step. Fix the rule, or the promise if it was wrong |
| `Reaction "b" is after "a", which does not exist` | Fix the ID in `after` |
| `the state has no "armor", the part of that module` | An old save needs a migration, or a rule of the game returned a state without `...state` |
| `getDeltaTime() cannot be used in a rule` | Read it outside, and pass the value in as an action or a start option |
| `Tick 12: … was refused` in a replay | The rules changed since the recording. Raise `revision` and record again |
| `Type 'boolean' is not assignable to type 'string \| true'` | `available` needs a reason: `hp > 0 \|\| "It is dead"` |
| `Type 'string' is not assignable to type '"fists" \| "sword"'` | Write the return type of `run` |
| `Spread types may only be created from object types` | Move `setup` above the rules |
