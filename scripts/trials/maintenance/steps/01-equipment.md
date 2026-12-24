# A sword

A sword lies at (2,6). It is picked up like the potion.

New command `{ "type": "equip", "item": "sword" }`: takes a turn. From then on the hero's attack is 2 higher. Refused if the sword is not in the inventory or is already in hand. The sword stays in the inventory.

`look` gets `hero.weapon`: `null` or `"sword"`.

A game that was saved before this version gets the sword at its place on the floor.
