# The gatehouse: one encounter on two floors

The acceptance game of [#37](https://github.com/jsvd/arcane/issues/37). It is small, it can be won and lost, and it is changed again and again. Each revision of its rules leaves its saves and recordings in [history/](history), and later revisions have to deal with them.

The gate is locked. The guard upstairs has the only key. Take the key and leave.

## Play and check

From the repository root, with Node 24:

```sh
cargo run -- dev demos/two-storey-encounter/encounter-visual.ts    # a window
node --test demos/two-storey-encounter/*.test.ts                   # rules, window, saves and history, without a window
node scripts/check-two-storey.mjs                                  # every route through the agent, with a trace of each turn
```

| Key | |
| --- | --- |
| Arrows, or a click | Walk one step. The arrows follow the edges of the tiles |
| A, or a click on the guard | Attack |
| E, or a click on the dazed guard | Take the key |
| X | Break the cracked tile, from a tile beside it |
| G, or a click on the hero at the gate | Unlock the gate and leave |
| 1, 2 | Sword, shield |
| Space | Wait |
| Tab, S, L, R | Choose a floor, save, load, restart |

An agent has the same actions: `list_actions`, `execute_action` and the other [tools](../../docs/agent-tooling.md).

## Files

| File | Holds |
| --- | --- |
| [level.ts](level.ts) | The building as data |
| [encounter.ts](encounter.ts) | The rules and their promises |
| [saves.ts](saves.ts) | Save version, migrations and the check of a loaded state |
| [routes.ts](routes.ts) | Whole games as lists of actions |
| [evidence.ts](evidence.ts) | Runs for `arcane explain`, and one line of text for a world |
| [encounter-view.ts](encounter-view.ts), [art.ts](art.ts) | Drawing and picking. The figures are text in the code, made for this game under the license of the repository |
| [encounter-visual.ts](encounter-visual.ts) | Keys, mouse, HUD, save files and the agent |
| [history/](history) | What each revision left behind. Written once by `node scripts/check-two-storey.mjs --keep` |

## Routes

| Route | How | Turns | Hero HP | Guard HP |
| --- | --- | ---: | ---: | ---: |
| `fight` | Sword | 18 | 2 | 0 |
| `shield` | Sword and shield | 19 | 4 | 0 |
| `trick` | Break the floor under the guard, and take the key while it is dazed. No blow falls | 21 | 6 | 6 |
| `defeat` | Stand still beside the guard | 12 | 0 | 6 |

## Revisions

Recordings of an older revision are refused by `replay`. [history.test.ts](history.test.ts) plays their actions with the rules of now, and has the first line that differs, written by hand. [HANDOFF.md](HANDOFF.md) is the note of the latest change, as the [guide for taking over a game](../../templates/default/docs/taking-over.md) asks.

### Revision 1, save version 1

The hero has one thing in hand: the sword does 2, bare hands do 1, and the shield takes 1 off a hit. The stairs are at the east wall.

### Revision 2, save version 2: a slot for each thing

**Meant:** the sword goes in the hand and the shield on the arm, so taking the shield no longer puts the sword away. A fight with both costs 2 HP instead of 4. The numbers of the sword, the shield and bare hands are the same.

| From revision 1 | Now |
| --- | --- |
| `fight`, `trick`, `defeat` | The same, turn by turn |
| `shield` | Differs from turn 1: the hero wears `sword+shield`, where it had only the shield. The guard dies in turn 13 instead of 16, so the route is 3 turns shorter now |
| Saves | Load. A hero who had put the sword away still has bare hands, and that fight ends as it would have in revision 1. Taking the sword out is one action |
