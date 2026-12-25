# The gatehouse: one encounter on two floors

The acceptance game of [#37](https://github.com/jsvd/arcane/issues/37). It is small, it can be won and lost, and it is changed again and again. Each revision of its rules leaves its saves and recordings in [history/](history), and later revisions have to deal with them.

The gate is locked. The guard upstairs has the only key. Take the key and leave. A bat comes for you when it sees you.

## Play and check

From the repository root, with Node 24:

```sh
cargo run -- dev demos/two-storey-encounter/encounter-visual.ts    # a window
node --test demos/two-storey-encounter/*.test.ts                   # rules, window, saves and history, without a window
node scripts/check-two-storey.mjs                                  # every route through the agent, with a trace of each turn
node scripts/check-two-storey.mjs --window --browser               # the same in a native window and in Chromium, with captures
node runtime/browser/build.mjs demos/two-storey-encounter/encounter-visual.ts --out dist/gatehouse --title "The Gatehouse"
arcane explain key --run trick --entry demos/two-storey-encounter/encounter-visual.ts   # which rule moved the key, and why
```

`--window` needs `xvfb-run`, a Vulkan driver and a binary in `ARCANE_BIN`. `--browser` needs Chromium, in a usual place or in `CHROME_PATH`. In the window an agent plays over MCP. In Chromium the keys do, and then fingers on the buttons of a phone. Every route is saved in turn 10, restarted and loaded again. Each turn must be the same line of text as in Node. Captures and traces go to `target/two-storey`, or to `--out`.

| Key | Gamepad | |
| --- | --- | --- |
| Arrows, or a click | Cross | Walk one step. The arrows follow the edges of the tiles |
| A, B, or a click on the enemy | X, Y | Attack the guard or the bat |
| E, or a click on the dazed guard | A | Take the key |
| X | Right trigger | Break the cracked tile, from a tile beside it |
| G, or a click on the hero at the gate | B | Unlock the gate and leave |
| 1, 2 | Bumpers | Sword, shield |
| Space | Left trigger | Wait |
| Tab, S, L, R | Select, none, none, Start | Choose a floor, save, load, restart |
| T | Left stick, pressed | Light: off, with shadow rays, or with one test for each floor. It changes only the picture |
| M | Right stick, pressed | [Mist](../../docs/spatial.md#mist) on the ground floor, on or off. Also only a picture |

On a phone the page has a button for each of them, and the arrows as a cross. Tapping works like clicking.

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

**Also fixed:** `stepProblem` accepted a spot with the name of any surface of the same height, so an agent could walk to the first step under the name `low-wall`. A key on that step was then not picked up. Such a walk is refused now, since [#139](https://github.com/jsvd/arcane/issues/139) by the engine itself. The arrow keys, the mouse and paths never gave that name.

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

## What the engine lacks

Found while making and changing this game. Each entry was worked around here.

[#139](https://github.com/jsvd/arcane/issues/139) closed three more. `inReach` says who can hit whom, also at the height of a head. The key is checked by listing the guard as an exit in [level.ts](level.ts). `cutaway` keeps the floor under the hero, but `openView` still decides when the steps have to be seen.

| Missing | What it cost here |
| --- | --- |
| **Moving a level that saves contain.** The [guide](../../docs/spatial.md#data) says to keep a space that can change in the state. Then every change of the building needs a migration with a copy of the new one, and new places for everyone in it | Half of [saves.ts](saves.ts), and a test over all pairs of places. A general "nearest free place" was tried and left out: it saved 10 lines, still needed the copy, and put a hero who was half way up the stairs on the ground |
| **A lock in level data.** `compileLevel` checks the way to the key and to the gate, each from the entrance. It does not know that the one opens the other | The gate is a tile with a rule |
| **One migration for a reload and a file.** `registerAgent` migrates the state, a save file of a world needs a wrapper | A few lines in saves.ts, as in the takeover guide |
| **Drawing a space.** Boxes, order, cutaway and picking are there, but each game joins them itself. This one borrows `drawBox` from the ruin | About 100 lines, much like [ruin-view.ts](../two-storey-ruin/ruin-view.ts) |
| **Old inputs on new rules.** `replay` refuses them, which is right, and `arcane call` stops at the first refused action | `traceOf` in [evidence.ts](evidence.ts), and the comparison in history.test.ts |
| **A goal search with the actions of each state.** `findActions` needs a fixed list of moves | The routes were found with a throwaway search. It took a minute for 144,000 states |

**Only this game needs:** the guard's memory of where it saw the hero, being dazed, the bat's rest, the one key and its owner, the slots for equipment, the figures and the HUD, and the rule that the shield stops a bite.

## Limits

- **Nobody has played it by hand.** All games were played by tests, an agent over MCP and scripted keys. Whether it is fun, fair or clear is open.
- Touch was played by a script in Chromium, with the buttons alone at 390 by 844 pixels. No real phone and no real gamepad was tried.
- Native and browser pictures come from software renderers. A native capture and a browser one differ in up to 1.3% of the pixels, most of them the marks of the path to the mouse, which is in the middle of the native window.
- Random play and the routes show nothing about games that were not played. The shortest ways were searched for once per revision and are not checked again.
- The [light](../../docs/spatial.md#light) was only timed on [one phone and one Mac](../../docs/audits/lighting-elevation.md#timing-a-real-graphics-chip), with another scene. The game starts without it and without mist. T and M switch them on.
- The rules move everybody a whole tile at once. So that the mist has a trail, [ground-mist.ts](ground-mist.ts) lets the hole in it glide after them.
- No sound.
