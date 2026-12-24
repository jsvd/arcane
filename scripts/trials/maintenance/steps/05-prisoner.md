# The prisoner

A prisoner stands at (5,1). Nobody can walk there.

New command `{ "type": "talk", "choice": "help" | "refuse" }`. The hero must stand right above, below, left or right of the prisoner. It takes a turn. Once the prisoner has an answer, it is refused.

- `help` costs one potion from the inventory, and is refused without one. The prisoner leaves, and the tile is free.
- `refuse`: the prisoner shouts and stays. From now on the guard notices the hero at any distance, not only within 4.

There are two endings now. On the stairs, a hero who helped has the ending `"friend"`, and every other hero `"alone"`.

`look` gets `quest`: `"open"`, `"helped"` or `"refused"`, and `ending`: `null` until the hero has won.

In a game that was saved before, the prisoner is there and has no answer yet. If somebody stands on (5,1) there, that is the hero or an enemy, move them down to (5,2).
