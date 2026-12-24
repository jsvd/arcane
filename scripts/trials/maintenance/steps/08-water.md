# Water and mud

- (5,5), (6,4) and (6,5) are water now. Nobody can go there, hero or enemy. It works like a wall.
- (4,2) is mud. A hero who stands in mud needs two `move` commands to get out or to hit from there: the first one takes a turn and has no other effect, and the next one works. A `move` against a wall is refused as before and does not count. Any other accepted command in between starts this over. Enemies walk through mud as if it were floor.

In a game that was saved before, whoever stands in water now is moved up to the first tile above that is free.

`look` does not change. The screen shows both.
