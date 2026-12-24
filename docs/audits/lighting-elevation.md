# Light between stacked floors

For [#29](https://github.com/jsvd/arcane/issues/29) and [#104](https://github.com/jsvd/arcane/issues/104).

## The rule, written before measuring

Written after the prototype and its settings, and before any method ran on the measured scene. The settings come from another layout, `tuning`. On that layout the same rays **without** splitting already had a smaller error (0.18 against 0.19 to 0.21 of the bounce). So point 6 may well fail, and we knew this when we wrote it.

The unit is the mean light on the balcony in the first frame with a closed floor. Brightness is in steps from 0 to 255 as the window encodes it. The budget is **3 rays for each visible pixel** at 336 x 320: one to the torch, one from the surface, and one from where that hits to the torch.

The prototype passes if all of this holds, as means over every frame:

1. **Closed floor.** Where the balcony keeps the torch out, at most 1% too much light.
2. **Opening.** The light that the opening adds to its pool is within 10% of the reference.
3. **Thin wall.** Behind the wall, at most 1% too much light.
4. **Steady.** Where the reference does not change, a frame differs from the last by at most 0.5 steps on average and 2 steps in 99 of 100 pixels, while someone walks and while the camera moves.
5. **Worth it.** Where no straight light falls, at most half the wrong brightness of the best simple method, for all three levels.
6. **Because of splitting.** Less wrong brightness there than the same rays in one cascade, for all three levels.

If one fails, the decision is **reject**. If all hold it is **defer**, because no physical GPU was available and #104 asks for one before a default can ship. Points 1 to 4 also choose the simple method for #29: the cheapest one that passes them.
