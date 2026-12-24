# A chest

There is a chest on tile (1,1). The hero can stand there. It holds two potions at the start, also in a game that was saved before this version.

- `{ "type": "store", "item": ... }` puts an item from the inventory into the chest, and `{ "type": "take", "item": ... }` takes one out. Both take a turn, and both are refused unless the hero stands on (1,1) and the item is there.
- The inventory now has room for 3 items. `take` is refused if it is full. An item on the floor stays there when the hero walks over it with a full inventory.
- A sword in hand that is stored is no longer in hand.

`look` gets `chest`: the items in it, in the order in which they came in.
