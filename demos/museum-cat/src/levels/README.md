# Levels

Each file here is one room of the museum, and you can change it without knowing the rest of the code. `types.ts` lists all that a level can have. The rooms are played in the order of the list in `index.ts`.

## Places

A map is drawn with letters: `#` is wall, `.` is floor. Places are `[column, row]`, counted from 0 at the upper left corner of the map. On the screen, columns go to the lower right and rows to the lower left.

```
"########",      row 0
"#......#",      row 1: [1, 1] is the first floor tile
```

## What is in a level

| Field | What to write |
| --- | --- |
| `name`, `tip` | What the player reads: a name of at most 16 letters for the list of rooms, and a sentence of at most 90 for the start. Say what is new, not how it is done |
| `things` | Furniture. `tile: [8, 3]` puts it in the middle of a tile, `at: [8, 3.5]` puts its upper left corner there. `size` and `height` only if they are unusual |
| `vases` | An ID, and the ID of the thing it stands `on`: a stand from the floor, a case or a shelf if there are steps beside it |
| `cushion`, `door` | The bed, and where cats are put out. Whole tiles |
| `guards` | A `round` of stops, whole tiles. `look` says where a guard looks there: `north`, `east`, `south`, `west`. One stop is a post |
| `lights` | A part of the floor with a light. `on: false` makes it dark. With the ID of a `lamp`, the cat can switch it |
| `dogs` | The tile of the blanket |
| `pictures` | On the wall behind a floor tile: `north` is the wall to the upper right, `west` the one to the upper left. Through a `window` comes moonlight, with dust in it, for about two tiles into the room |

| Look | Usual height | The cat |
| --- | --- | --- |
| `stool`, `bench` | 24 | gets on it from the floor |
| `stand` | 44 | gets on it from the floor |
| `case` | 72 | needs a stool, a bench or a stand beside it |
| `shelf` | 120 | needs a case beside it. No guard sees it up there from further than one tile |
| `stone`, `plant`, `lamp` | about 100 | hides behind it |

Columns and rows together may be 25 at most, or the room does not fit into a small window. High things hide the floor behind them for two tiles up the screen, so put no vase there.

## Then

From the root of the repository:

```bash
node --test demos/museum-cat/src/levels/*.test.ts     # says what is wrong, in words
node demos/museum-cat/tools/bake.ts room-shelves      # paints the room again, about 2 minutes. `things` too, if a thing has a new size
node demos/museum-cat/tools/measure.ts shelves        # who gets through, and how long it takes
node --test demos/museum-cat/src/*.test.ts            # can it still be won?
```

If something cannot work, the message says so, such as:

```
The level "shelves" (src/levels/shelves.ts) cannot be played:
- The vase "vase" stands on "stnad", which does not exist. Did you mean "stand"? There are: stool, case, stand.
- Stop 2 of the guard "guard" is at column 5, row 4, but "bench" stands there. Free tiles beside it: [4, 3], [5, 3].
```

A new room also needs a line in `index.ts` and a way to win it in `WAYS` in `src/pilot.ts`. If you move a thing, paint the room again, or its shadow stays where it was. No test can tell.
