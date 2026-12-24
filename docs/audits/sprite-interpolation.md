# Interpolated sprite frames against hand-made ones

For [#35](https://github.com/jsvd/arcane/issues/35), 24 December 2026.

**Do not ship the frames that `interpolate` makes without looking at each one.** On this character none of the six was usable. In four of them more pixels are wrong than when the game just shows the first key longer. The other two are closer by count and have broken legs.

## Setup

The [knight](../../demos/knight/assets/knight.txt) was drawn for this test, 32 × 30 pixels with 12 colors. Three frames that lie between two others were drawn by hand. The interpolator got only the two outer frames.

| Method | What it does |
| --- | --- |
| first key | Nothing. The frame that a game shows without an in-between |
| `blend` | Mixes both keys, half and half |
| `follow` | Finds for each pixel the movement that explains both keys best, up to 6 pixels in each direction, and copies the color from the first key |

Both are plain algorithms of under 40 lines, in [generators.ts](../../runtime/assets/generators.ts). **No learned model was tested**, so this says nothing about the ones in the papers that the issue lists. A [later test](sprite-inbetweening.md) follows movement from coarse to fine on another character, with the same outcome.

## Results

`node scripts/evaluate-interpolation.mjs [out.png]` prints this table. Counts are pixels, compared with the hand-made frame. *Soft* is neither solid nor transparent. *New colors* are in neither key. Missing, extra and recolored pixels are the wrong ones.

| Case | Method | Visible by hand | Missing | Extra | Recolored | Soft | New colors | Eyes | Blade | Foot x, y |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| walk 0 to 2 | first key | 210 | 32 | 39 | 80 | 0 | 0 | 2 of 2 | 8 of 8 | +0.7, 0.0 |
| walk 0 to 2 | blend | 210 | 32 | 39 | 85 | 0 | 25 | 2 of 2 | 8 of 8 | +0.7, 0.0 |
| walk 0 to 2 | follow | 210 | 37 | 21 | 77 | 0 | 0 | 2 of 2 | 8 of 8 | 0.0, -1.0 |
| walk 2 to 0 | first key | 210 | 32 | 39 | 81 | 0 | 0 | 2 of 2 | 8 of 8 | +0.7, 0.0 |
| walk 2 to 0 | blend | 210 | 32 | 39 | 86 | 0 | 25 | 2 of 2 | 8 of 8 | +0.7, 0.0 |
| walk 2 to 0 | follow | 210 | 37 | 21 | 78 | 0 | 0 | 2 of 2 | 8 of 8 | 0.0, -1.0 |
| attack 6 to 7 | first key | 223 | 43 | 46 | 48 | 0 | 0 | 2 of 2 | 8 of 16 | 0.0, 0.0 |
| attack 6 to 7 | blend | 223 | 33 | 105 | 98 | 131 | 197 | 0 of 2 | 0 of 16 | 0.0, 0.0 |
| attack 6 to 7 | follow | 223 | 84 | 19 | 59 | 0 | 0 | 1 of 2 | 2 of 16 | -0.5, 0.0 |

**Alpha fringes.** `blend` leaves 131 half transparent pixels in the attack: two ghosts of the sword and a double outline. `follow` never makes one, because it only copies.

**Identity.** `blend` loses both eyes and all of the blade in the attack, and 197 pixels have a color that the character does not have. `follow` keeps the colors but tears the shape: one eye is left, 2 of 16 blade pixels, and the helmet is open. In the walk both keep the head, but one row too low.

**Feet.** In the walk `blend` leaves both feet where the keys have them, so the legs never pass each other. `follow` moves the lowest pixel up by one row and thins the legs to lines. In the attack it leaves only fragments of the legs, and the middle of the lowest row moves by half a pixel.

**The two walk keys have nearly the same outline**, with the near and the far leg swapped. No method that sees only these two pictures can know that the legs pass each other.

## What the build notices

| | Walk | Attack |
| --- | --- | --- |
| `blend` | Passes, and is wrong | Refused: `"alpha": "hard"` |
| `follow` | Refused: `"grounded"` | Passes, and is wrong |

So the checks are not enough, and a person has to look. The knight keeps the attack frame by `follow` as a source to show the review: a [hand-made cell](../../demos/knight/assets/fixes/swing-0.png) replaces it.

## Limits

One character, three cases and one style. An agent drew the hand-made frames, and another artist would draw others. A larger or smoother picture with smaller movements may do better. Pixel counts do not measure how an animation looks in motion, and only the agent that drew the knight has judged it.

The interpolator runs only in the build. A [test](../../scripts/build-assets.test.mjs) checks that no game code imports it.
