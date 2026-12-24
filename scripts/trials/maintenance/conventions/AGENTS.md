
## How this game is built

The next person knows nothing about it. These rules keep a change small.

### One place for each thing

| File | Holds |
| --- | --- |
| `src/content.ts` | All numbers, items, enemies and the map, as data. No number of the game stands anywhere else |
| `src/state.ts` | The type of the state, and the state of a new game. Plain data only: no classes, functions, dates or `undefined` |
| `src/rules.ts` | Everything that changes the state. Split it by topic when it passes 300 lines |
| `src/saves.ts` | Writing and reading saves, with a version and a list of migrations |
| `src/view.ts` | Drawing. It reads the state and never changes it |
| `src/main.ts` | Keys, the loop and the live state |
| `src/play.ts` | A thin way in for other programs. No rules |

### Rules

- One function plays a turn: `step(state, command)` returns the new state, the events and whether the command was accepted. The page, the tests and `play.ts` all use it. Nothing else changes the state.
- Rules are pure. They do not read the clock, the page or `Math.random`, and do not change their arguments. If a rule needs chance, a seed is part of the state.
- A command is checked completely before it changes anything. A refused command changes nothing.
- The order in a turn is written in one place, as a list of phases with names.
- All damage goes through one function, so that armor, poison and the like have one place.
- What the screen shows follows from the state and the events. Rules do not know the screen.

### Saves

- A save holds the version of its format. A change of the state, or of what a number in it means, raises the version and adds one migration from the version before.
- A migration writes its numbers out. It does not use `content.ts`, because that will change again.
- Keep one real save of every version as text in a test, and load it with the newest code.

### Tests

- A test next to each file, for each rule, and for each refusal with its reason. Work the expected numbers out by hand.
- One test plays a whole game with a written list of commands and compares the state after every turn.
- A defect gets a test that fails before the repair.
- After random commands, check what must always hold: nobody shares a tile, no item is lost or doubled, HP stays in range.

### Every change

1. Read `HANDOFF.md`, run `npm test`.
2. Say what will change and what must not. Then change one thing.
3. Run `npm run check` and `npm test`. An expected value changes only if the task asks for it.
4. Add a line to `CHANGELOG.md`, and tell the next person in `HANDOFF.md` what is open.
