# API Design

Rules for designing Arcane's public APIs. These apply to the TypeScript runtime API — the surface that game developers and AI agents interact with daily.

## The Two Audiences

Every API serves two audiences simultaneously:

1. **AI agents** — consume APIs through code generation, need predictable patterns and strong types
2. **Human developers** — consume APIs through reading and writing, need discoverability and good errors

When these audiences conflict, prefer the choice that makes the API harder to misuse. Both audiences benefit from APIs that are difficult to use incorrectly.

## LLM-Friendly API Rules

### Consistent Verb Prefixes

Every public function starts with a verb that signals its behavior:

| Prefix | Behavior | Returns |
|---|---|---|
| `get` | Read, no side effects | The value |
| `query` | Read with filtering | Array of matches |
| `set` | Write a single value | New state |
| `add` | Add to a collection | New state |
| `remove` | Remove from a collection | New state |
| `is` / `has` / `can` | Boolean check | `boolean` |
| `create` | Construct a new thing | The new thing |
| `apply` | Apply a transformation | New state |
| `roll` | Randomness (uses PRNG) | `[result, newState]` |

An LLM completing code can predict what a function does from its name alone. No function named `get*` ever mutates state. No function named `set*` ever returns data. This is a hard rule.

### No Magic Strings

```typescript
// Bad — agent must guess valid strings, typos are silent failures
player.setState("attacking")
player.hasCondition("poisoned")

// Good — autocomplete and type-checking catch errors
player.setState(CharacterState.Attacking)
player.hasCondition(Condition.Poisoned)
```

Use union types or enums for any value that has a fixed set of options. String literals are acceptable only when the set is open-ended (names, descriptions, custom keys).

### No Implicit State

```typescript
// Bad — what is "current"? Global singleton? Thread-local? Last created?
const combat = getCurrentCombat()
combat.attack(target)

// Good — state is explicit, passed in, returned out
const next = attack(state, { source: player.id, target: goblin.id })

// A game's rules run through one function, for players, agents and tests alike
const { world: after, events, rejected } = step(skirmish, world, [{ type: "hit" }])
```

Every function takes its dependencies as arguments. No singletons, no globals, no ambient state. An agent can trace the data flow by reading the function signature.

### No Overloaded Signatures

```typescript
// Bad — which overload? What does a string vs object mean?
damage(target, 5)
damage(target, { amount: 5, type: 'fire' })
damage(target, "5d6")

// Good — one signature, clear object parameter
applyDamage(state, { target, amount: 5, type: DamageType.Fire })
```

One function, one signature. If a function needs to handle different cases, use separate named functions: `applyDamage`, `applyDamageRoll`, `applyDamageFormula`.

### Small API Surface

Resist adding functions. Every function added is a function that must be learned, maintained, and not confused with other functions.

- 50 well-designed functions beat 500 specialized ones
- If two functions do similar things, find the unifying abstraction
- If a function is used by one caller, it should probably be inlined
- Helper functions are private until proven useful to multiple consumers

### Types Are Documentation

```typescript
// The type signature tells the agent everything it needs to know
declare function castSpell(
  state: GameState,
  params: {
    caster: EntityId,
    spell: SpellId,
    target: EntityId | Position,
    options?: { silent?: boolean },
  }
): GameState
```

An LLM reads the type and knows: what to pass, what comes back, and what can go wrong. JSDoc comments should explain *why*, not duplicate the types.

## Error Design

Errors serve two purposes: help humans debug, help agents auto-fix.

### Error Structure

```typescript
type ArcaneError = {
  code: string          // Machine-readable: "COMBAT_TARGET_OUT_OF_RANGE"
  message: string       // Human-readable: "Cannot attack goblin_3: distance 7 exceeds weapon range 5"
  context: {            // Everything an agent needs to understand and fix
    action: string      // What was attempted
    reason: string      // Why it failed
    state?: object      // Relevant state at time of error
    suggestion?: string // What to do instead
  }
}
```

### Error Messages

Write error messages as if explaining to a colleague:

```
// Bad
"Invalid target"
"Error in combat system"
"Assertion failed"

// Good
"Cannot attack: target 'goblin_3' is out of range (distance: 7, weapon range: 5)"
"Cannot cast fireball: 0 level-1 spell slots remaining (max: 3, used: 3)"
"Cannot remove item 'sword_1' from inventory: it is not there"
```

Every error message answers: what was attempted, why it failed, and (when possible) what to try instead.

### Fail Loudly at Boundaries, Trust Internally

- **System boundaries** (user input, config files, external data): validate strictly, return descriptive errors
- **Internal boundaries** (function-to-function): trust the types, use assertions for invariants
- **Never silently swallow errors** — if something unexpected happens, surface it

## Naming Conventions

### Functions
- `camelCase`
- Verb-first: `getCharacter`, `applyDamage`, `isAlive`
- Specific over generic: `getWoundedAllies` over `filterEntities`

### Types
- `PascalCase`
- Nouns: `Character`, `CombatState`, `SpellSlot`
- No `I` prefix for interfaces, no `T` prefix for types

### Constants and Enums
- `PascalCase` for enum names and values: `DamageType.Fire`
- `SCREAMING_SNAKE` only for true global constants: `MAX_PARTY_SIZE`

### Files
- `kebab-case.ts`
- One primary export per file, file named after the export
- Test files: `<module>.test.ts` next to the source

## Changing a Public API

Public is what games and their tools can name: the declarations in [`templates/default/types/`](../templates/default/types/), the commands and options of `arcane`, the MCP tools, and the files that games write.

**Until 1.0, a change may break it.** The old form goes when the new one arrives, without a `@deprecated` copy or a compatibility layer. Two ways to do one thing cost every reader, and agents copy whichever they find first. A break has a price in return:

1. The pull request says what was wrong with the old form, and what breaks.
2. The same pull request changes every caller: demos, both templates, guides and declarations.
3. `CHANGELOG.md` gets a line that starts with **Breaking:** and names the old form and what to use instead. If old code still compiles and now does something else, say that first. No type checker will find it.
4. The next release raises the [minor version](publishing-guide.md#1-choose-the-version).

**A new form can make code of a game needless** without breaking it. No type check finds that. If the engine now does what games had to do by hand, the pull request adds a line to [what an upgrade can delete](upgrading.md#5-delete-what-the-engine-does-now).

**Saves belong to players.** Code can be fixed by its author, and a save cannot. A game's own changes go through [migrations](save-migrations.md). If the engine can no longer read a file, it says why and leaves the file as it is.

### Exceptions

**Keeping both forms** for a while is right when a known game cannot move at once. Its issue names the game. The old form gets `@deprecated`, with its replacement and the version that removes it.

**Changing how games are written**, such as removing a module, is too much for one pull request. [#88](https://github.com/jsvd/arcane/pull/88), which removed the store, is the example:

| Step | What it needs | For the store |
|---|---|---|
| Review | An RFC with measurements, alternatives, what breaks and a condition for stopping. The maintainer decides. The decision goes into the [log](technical-decisions.md) | [RFC 1](rfcs/0001-one-step.md), [#46](https://github.com/jsvd/arcane/issues/46) and [ADR-020](technical-decisions.md#adr-020-one-step-for-every-game-rule) |
| Migrate | Port real games while the old form still works. Stop if they get worse | [#84](https://github.com/jsvd/arcane/pull/84) ported three games |
| Remove | A pull request of its own, with a table from old to new | #88, and [the table for upgrading](upgrading.md#from-the-store-and-systems-to-step) |
| Roll back | The RFC says what to undo, and until when that is cheap | [If this is wrong](rfcs/0001-one-step.md#if-this-is-wrong) |

What shipped and what was decided are two things. #88 landed on `main` on 24 December 2026 and is in no release up to 0.26.1. The maintainer accepted RFC 1 later that day, so the decision no longer waits for a review. Open is only whether separate modules may extend a game's rules, in [#122](https://github.com/jsvd/arcane/issues/122). Until that is decided, do not describe it as part of the engine.
