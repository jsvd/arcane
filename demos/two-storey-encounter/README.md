# The gatehouse: one encounter on two floors

The acceptance game of [#37](https://github.com/jsvd/arcane/issues/37). It is small, it can be won and lost, and it is changed again and again. Each revision of its rules leaves its saves and recordings in [history/](history), and later revisions have to deal with them.

The gate is locked. The guard upstairs has the only key. Take the key and leave. A bat comes for you when it sees you.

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
| A, B, or a click on the enemy | Attack the guard or the bat |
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
| [failures/](failures) | A mistake that random play found, as a file that must stay fixed |
| [history/](history) | What each revision left behind. Written once by `node scripts/check-two-storey.mjs --keep` |

## Routes

| Route | How | Turns | Hero HP | Guard HP |
| --- | --- | ---: | ---: | ---: |
| `fight` | Sword, for the guard and the bat | 19 | 2 | 0 |
| `shield` | The same with the shield | 20 | 4 | 0 |
| `trick` | Lure the guard down and up again, break the floor under it, and take the key while it is dazed. The hero hits nobody, and the shield stops the one bite | 36 | 6 | 6 |
| `defeat` | Stand still beside the guard | 11 | 0 | 6 |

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

### Revision 3, save version 3: the stairs are at the north wall

**Meant:** the stairs go east along the north wall, from (0, 0) to (4, 0), instead of north along the east wall. The old stairwell has a floor again. The terrace, the cracked tile, the gate, the guard's post and all numbers are the same.

**Not meant, but accepted:** the trick takes 35 turns instead of 21. The guard now meets the hero right at the head of the stairs and never stands on the cracked tile by itself, so it has to be lured down and up again first. The fight takes as long as before.

**Also fixed:** `stepProblem` accepts a spot with the name of any surface of the same height, so an agent could walk to the first step under the name `low-wall`. A key on that step was then not picked up. Such a walk is refused now. The arrow keys, the mouse and paths never gave that name.

**The view changed too.** Behind the new stairs the old cutaway opened the floor under the hero's feet, and clicks fell through. Now the floor stays whole while the hero is upstairs, the east wall is always faded, and a faded floor can be clicked if nothing is behind it.

| From revisions 1 and 2 | Now |
| --- | --- |
| All routes | Refused at the first step of the old stairs, in turn 5, or 6 with the shield. `shield` of revision 1 already differs in turn 1 |
| Saves | Load into the new building with the floor that was broken. Whoever stood on an old step stands on the same step of the new stairs. Whoever stood where the new ones are stands on them. If the hero and the guard would meet on one step, the guard goes back to its post. From each kept save there is a way out, played in `history.test.ts` |

### Revision 4, save version 4: a bat that flies

**Meant:** a bat hangs over the south-east corner. When it sees the hero, it comes, also down through the holes in the floor. It bites for 1, flies back and rests for four turns. The shield stops its bite. One hit of any kind kills it. It is an obstacle like the others, so it can be in the way.

**Not meant, but accepted:** after the fight the bat hovers over the key, so it has to be killed first, which takes a turn. The guard walks around the bat, and waits if it cannot.

**Found on the way:** the bat flew into a hero on the stairs, whose head is level with the floor above. Random play found it. [failures/bat-over-the-step.json](failures/bat-over-the-step.json) is the shortened game.

| From | Now |
| --- | --- |
| Routes of revisions 1 and 2 | As in revision 3 |
| `fight` and `shield` of revision 3 | The bat is in the way in turn 12 and 13, when the hero goes for the key |
| `trick` of revision 3 | The bat bites in turn 27, because the hero has no shield |
| `defeat` of revision 3 | The same, turn by turn |
| Saves | Load, with the bat on its perch, or on the next tile if someone is there. From each kept save there is a way out. The save of the trick from revisions 1 and 2 has to end in a fight now: from the new stairs, and past the bat, the way to the dazed guard is one turn too long |
