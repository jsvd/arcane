# Games with `step`

Use this for turn-based or rule-heavy games: anything with items, statuses, cards or combat. A game is data plus rules, and one function applies them. Keys, agents and tests all call it, so they cannot disagree.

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
| `setup(rng)` | The first state. Write it above the rules, because their types come from it |
| `actions` | What a player or agent can ask for. `available` returns `true` or a reason |
| `systems` | What happens every turn or tick after the actions, such as enemies and poison |
| `reactions` | What happens because of an event, such as loot after a defeat |
| `invariants` | What must always hold. See [below](#say-what-must-always-hold) |
| `events` | What rules tell each other and the screen. Each one names its cause |

Arguments and event fields are `"int"`, `"number"`, `"string"`, `"boolean"` or a list of strings.

## Rules for rules

- **Return a new state.** `{ ...state, weapon: item }`, never `state.weapon = item`. The state is frozen, so an edit throws and names the rule.
- **Write the return type:** `run(state, args, ctx): State`. TypeScript then catches a misspelled field.
- **Keep the state plain.** Numbers, strings, booleans, arrays and plain objects. A `Map`, a function or `NaN` is refused at once, with its path.
- **Draw with `ctx.rng`** (`int`, `float`, `pick`, `shuffle`, `roll`), never `Math.random()`. The cursor is in the world, so a saved game continues with the same draws.
- **Work values out** instead of storing them. `attackOf(state)` cannot be out of date after an equip. A stored `attack` can.
- **Do not import rendering.** Rules emit events. The screen reads them.

## Order

1. Each action, in the order given. After each one, the reactions to its events, and to theirs.
2. If at least one action ran, or the game is not `turnBased`: each system, with its reactions.
3. `tick` goes up by one.

Events are handled in the order they were emitted. A reaction sees the state after the whole rule that emitted the event.

Systems, and reactions to the same event, run in the order given by `after`. Where nothing is declared, their IDs decide, so the order of the lists has no effect. Write `after: ["loot"]` whenever the order matters.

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

| You want | Do this |
| --- | --- |
| Undo | Keep the old `world` and assign it back |
| Preview | Call `step` and ignore the world it returns |
| Save | `saves.save(world)`. See [saves](saves.md) |
| Find broken rules | `assertPassed(checkRandomPlay(game, { seed: 1 }))` in a test |
| Start from another state, for a level or a test | `{ ...createWorld(game, { seed }), state }` |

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
| `state(state)` or `step({ before, actions, after, events, rejected })` | Return `true`, or the reason why it does not hold |
| `when` | Where it applies. Leave it out if that is everywhere |
| `id`, `revision` | Its name in reports. Raise `revision` when you change what it means |

**In tests:** play 100 random games. The engine also checks that refused actions change nothing and that no rule throws.

```typescript
import { assertPassed, checkRandomPlay } from "@arcane/runtime/testing";

it("keeps its promises in random games", () => {
  assertPassed(checkRandomPlay(skirmish, { seed: 1 }));
});
```

A failure prints the reason and a short list of actions that leads to it. It fails too when an invariant never applied, when an action could not be played, or when time ran out. A pass means that these games were fine. It is not a proof.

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

## Find who changes a field

In the structured example, all rules are in `rules.ts` and all registrations are in `game.ts`.

1. Search `rules.ts` for the field name. Only that file writes state. For `hp` this finds `hurt`, which all damage goes through, and the two functions that create an enemy.
2. Search `game.ts` for the function. The entry around it says when it runs: an action, a system or a reaction.
3. Change the function. Do not write the field from somewhere else.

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

## Common mistakes

| Message | Fix |
| --- | --- |
| `Action "hit" failed: it edited its input` | Return a new object |
| `Action "hit" failed: it returned nothing` | Add `return` |
| `state.hero.hp is NaN` | The named rule made a bad number |
| `more than 1000 events in one step` | Two reactions answer each other. Check `event.cause`, or use up a charge |
| `broke an invariant` | The named promise does not hold after this step. Fix the rule, or the promise if it was wrong |
| `Reaction "b" is after "a", which does not exist` | Fix the ID in `after` |
| `Type 'boolean' is not assignable to type 'string \| true'` | `available` needs a reason: `hp > 0 \|\| "It is dead"` |
| `Type 'string' is not assignable to type '"fists" \| "sword"'` | Write the return type of `run` |
| `Spread types may only be created from object types` | Move `setup` above the rules |
