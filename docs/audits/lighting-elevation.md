# Light between stacked floors

For [#29](https://github.com/jsvd/arcane/issues/29) and [#104](https://github.com/jsvd/arcane/issues/104), 24 December 2026. A torch hangs over a balcony and someone walks below. Which method keeps its light where it belongs?

## Decisions

| Question | Decision |
| --- | --- |
| Is the current lighting enough for stacked floors? | **No.** In the shadow under a closed balcony it leaves 23% of the light that the torch gives to the balcony itself. Global illumination with occluders leaves 22% |
| What should replace it there? (#29) | **One shadow ray for each pixel and light against the boxes of the level, as a quality setting.** The fallback without rays is one test for each floor. Games with one floor keep the current path. Nothing ships before it was timed on a physical GPU |
| Normal maps and height maps? (#29) | **Useful for stones, useless for floors.** They do not lower the stray light. Eight reads of a height map cut the error on the stones from 4.7 to 1.1 steps of 255 |
| Split Radiance Cascades? (#104) | **Reject.** It passes five of the six points of the rule below and fails the last. [It is close](#why-reject-and-how-close-it-is), and the reason is partly our scene |

**Look at the probes again when** all of this holds:

1. A game needs light that bounces between floors, and the shadow ray has shipped without it.
2. A physical GPU is there to time it. The [budget](#what-it-costs) is more than two rays for each pixel, and 6 MB.
3. The prototype beats one cascade in a rule that counts only surfaces inside the room, fixed before it is measured on **another** scene. A scene with light from far away, or one ray for every 4 pixels or fewer, is where splitting should help most.

## Three things that all look like shadow

| | Texture relief | Spatial occlusion | Line of sight |
| --- | --- | --- | --- |
| Question | Does a stone shade the joint beside it? | Does the balcony stand between the torch and this point? | Can the guard see the hero? |
| Reads | Normal and height maps of one surface | The boxes of the level | The boxes of the level, with what each lets `pass` |
| Runs in | A shader | A shader | A rule, with [`checkLine`](../spatial.md) |
| Arithmetic | Rounded, may differ between graphics cards | The same | Whole numbers, the same in every host |
| If it is wrong | A joint looks flat | A room looks too bright | **The game is wrong**, and so are replays and tests |

A shader cannot decide what is visible in the game. Its result comes too late for the tick, depends on the card and on the quality setting, and does not exist in a headless test. Dark is also not hidden: a hero in the shadow is still seen, and glass can stop one and not the other. If darkness should hide the hero, a rule must say so, with its own numbers.

The scene is a game, and `seen` in its state comes from `checkLine`. A [test](../../scripts/lighting/lighting.test.ts) plays the opening without light and with four methods, which draw every sixth tick. All 41 worlds are identical, and drawing code that writes to the state throws. No file in `runtime/` or `demos/` imports the study.

## The scene

[balcony.ts](../../scripts/lighting/balcony.ts) has a room of 5 by 5 tiles with a balcony 192 above the ground, in the view of the [two-storey ruin](../spatial.md#the-two-storey-ruin). There are three levels: a **closed** floor, an **opening** in it, and a closed floor with a **thin wall** on the ground, 4 units thick. Each plays the same 41 frames: a first one, 8 in which nothing moves, 8 in which someone walks, 16 in which the torch moves too, and 8 in which only the camera moves, one pixel at a time.

The **reference** is brute force: 16 rays to a torch with a radius of 5, and 256 rays that bounce once, for each pixel. A second one with other rays differs by 0.9 to 1.2 steps of brightness, so smaller differences mean nothing.

| Method | What it is |
| --- | --- |
| Current | A point light at the pixel of the torch. Light, radius and ambient light are fitted to the reference |
| Current with GI | The same with global illumination. The front edge of the balcony and the foot of the wall are occluders |
| Normals, relief | The current light with a normal map, and with 8 reads of a height map towards the torch |
| Floors | Distance in 3D. A pixel is dark if its line to the torch crosses the floor between them outside an opening. One test for each floor, no rays, walls are ignored |
| Shadow rays | Distance in 3D and one ray to the torch against all boxes |
| Split | The prototype: shadow rays, and the bounce from probes at two heights |

Floors, shadow rays and split include the relief. Floors and shadow rays have one ambient light for each storey, equal to the mean bounce in the first closed frame. **So the simple methods know something about the answer that a game would not know.**

"Current" is a copy in TypeScript. [check-engine.mjs](../../scripts/lighting/check-engine.mjs) compares it with a real window: point light, normal map, and GI with the occluders of the thin wall. No pixel of 800 x 600 differs by more than 1 of 255.

## The rule, written before measuring

This text is from commit `6b630dc` and has not been changed.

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

## Results

Reference, current, current with GI, floors, shadow rays, split. Rows: closed floor, opening, thin wall. This is frame 24, in which the torch passes the opening.

![Matched frames](lighting-elevation/frames.png)

Four times the difference from the reference: red is too bright, blue is too dark. Current, current with GI, floors, shadow rays, split, one cascade.

![Differences](lighting-elevation/differences.png)

The opening over time. Rows: reference, floors, shadow rays, split. Frames 0, 12, 16, 22, 27 and 32.

![Sequence](lighting-elevation/sequence.png)

Means over all frames. **Bold** breaks the rule.

| | Stray light under the balcony: closed, opening, wall | Stray light behind the wall | Light that the opening adds | Wrong brightness in shade: closed, opening, wall |
| --- | --- | ---: | ---: | --- |
| *Limit* | *1%* | *1%* | *90 to 110%* | |
| Current | **23.1%**, 24.8%, 22.8% | 0.9% | **0%** | 45.4, 45.1, 39.0 |
| Current with GI | **22.1%**, 24.2%, 21.8% | 0.9% | **0%** | 50.4, 50.6, 43.3 |
| Normals | **22.5%**, 24.3%, 22.3% | 0.9% | **0%** | 43.4, 43.2, 37.3 |
| Relief | **22.2%**, 24.0%, 22.0% | 0.9% | **0%** | 42.4, 42.2, 36.4 |
| Floors | 0.68%, 0.69%, 0.42% | **14.9%** | 104% | 15.3, 15.6, 15.9 |
| Shadow rays | 0.68%, 0.48%, 0.42% | 0.44% | **87.6%** | 15.0, 14.8, 12.6 |
| Split | 0.07%, 0.12%, 0.06% | 0.17% | 99% | 3.7, 4.1, 3.3 |
| One cascade, same rays | 0.09%, 0.15%, 0.09% | 0.18% | 98.8% | 2.9, 3.1, 2.4 |

The current light looks good behind the wall only because the wall is outside its radius.

**No simple method passes the whole rule.** Floors lets light through the wall. Shadow rays misses the opening by 2.4 points: 88% of what the opening adds is straight light, the rest bounces, and ambient light does not know about the opening. We recommend it because the straight light is right on every surface.

### Steadiness

Extra change from one frame to the next in steps of 255. The mean, then the worst frame's 99th percentile. Three levels each. *Limit: 0.5 and 2.*

| | Someone walks | The camera moves | The torch moves, mean only |
| --- | --- | --- | --- |
| Current with GI | 0 and 0 | 0.28 and **9.4** in all three | 2.9, 3.6, 2.9 |
| Floors, shadow rays | 0 and 0 | 0 and 0 | 0.6, 1.3, 0.6 and 0.6, 1.1, 0.5 |
| Split | 0.05, 0.05, 0.04 and 1.6, 1.6, 1.0 | 0.17, 0.18, 0.19 and 1.5, 1.7, 1.6 | 0.4, 0.8, 0.3 |
| One cascade | 0.05, 0.05, 0.03 and 1.8, **2.01**, 1.1 | 0.39, 0.41, 0.41 and **2.9, 3.5, 2.9** | 0.4, 0.8, 0.4 |
| One cascade with history | 0.22, 0.23, 0.19 and **2.2, 2.2**, 1.7 | 0.22, 0.25, 0.22 and 1.6, 1.6, 1.6 | 0.5, 0.9, 0.4 |

Split without history needs no warm-up: every frame starts from nothing, and a still picture does not change. With history, which keeps 80% of the sums and draws new rays, it takes 11 frames after the torch jumps until the error is within a tenth of where it ends. A still picture then flickers too, by up to 2.6 steps in 1 of 100 pixels, and by 6 with one cascade.

### Stones

Relief on the balcony with the same straight light for all: current, normals, relief, shadow rays, reference. The first three have the engine's falloff.

![Relief](lighting-elevation/relief.png)

| Reads for each pixel | Flat | Normals | 2 | 4 | 8 | 16 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Wrong brightness of the stones | 22.4 | 4.7 | 2.1 | 1.7 | 1.1 | 1.1 |
| Extra change while the torch moves | 2.3 | 1.0 | 1.0 | 0.8 | 0.8 | 0.7 |

Normals do most of the work. The heights need no new texture, since the alpha of normal maps is [ignored](../architecture.md#materials) today.

## Why reject, and how close it is

**The rule says so.** With splitting, the wrong brightness in the shade is 3.7, 4.1 and 3.3. The same rays in one cascade give 2.9, 3.1 and 2.4, with about an eighth of the memory and without the merge.

**We then looked for the cause, and it is on the outside of the room.** The tops of the outer walls look at the sky and are black. They share probes with the balcony 96 units below, because there are only two heights, and splitting carries that light further. They are 7% of the shade and no game would show them like this. They also spoil the comparison with the simple methods, whose ambient light brightens the cut sides of the scene. Counted **inside the room only**, a region chosen after seeing the results:

| Wrong brightness in shade inside the room | Closed | Opening | Wall |
| --- | ---: | ---: | ---: |
| Floors | 8.3 | 7.5 | 10.2 |
| Shadow rays | 7.8 | 6.6 | 6.2 |
| Split | 2.0 | 2.2 | 1.7 |
| One cascade | 2.6 | 2.9 | 2.0 |
| One cascade with history | 2.1 | 2.7 | 1.6 |

With this region the prototype would pass all six points, and the decision would be **defer**. We keep the rule as it was written. In practice both mean the same now: nothing is built, and the list above says when to look again.

**What we learned about the idea:**

- *Two heights are the part that matters.* If both floors share probes, 7% stray light comes through the closed floor, a hundred times as much. This is the leak that #104 asks about, and separate probes for each storey close it without any cascade.
- *Splitting buys steadiness and saves rays.* It is steadier than one cascade with any number of rays, and better in the room with one ray for each pixel or fewer. With more rays its error stays the same, because coarse probes blur, and one cascade overtakes it.

| Rays that bounce, for each pixel | 1/16 | 1/4 | 1 | 2 | 4 | 8 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Split: wrong in the room | 5.8 | 2.2 | 1.8 | 1.8 | 1.8 | 1.8 |
| One cascade | 8.9 | 4.6 | 2.3 | 2.0 | 1.7 | 1.6 |
| No probes, each pixel for itself | | | 17.3 | 15.8 | 13.8 | 11.3 |
| Split: change in 1 of 100 pixels when the camera moves | 15 | 5.7 | 1.8 | 0.9 | 0.9 | 0.5 |
| One cascade | 19 | 11 | 3.9 | 2.4 | 1.6 | 1.0 |

Closed floor, frame 24. The other levels are alike, except that one cascade overtakes in the wall level at 2 rays. They are in [results.json](lighting-elevation/results.json).

### Where it fails

The light that bounces behind the thin wall, eight times as bright. Reference, shadow rays, split with one height for both floors, split, one cascade, split whose rays have to find the torch.

![Failure cases](lighting-elevation/failure.png)

- **One height:** the ground under the closed balcony glows.
- **Rays have to find the torch.** This is how we first read the paper: light arrives only through probes. The torch is too small. Shadows lose their edges, light gets around the thin wall (1.5% behind it), and a camera move changes 1 pixel in 100 by 134 steps. A small light needs its own shadow ray.
- **Walls** have one probe for a whole storey, so they get the same light from bottom to top.

## What it costs

At 336 x 320 with 79,260 visible pixels. Rays and probes are counted, memory is calculated for the formats a GPU would use.

| | Rays for each pixel | Other work for each frame | Memory |
| --- | ---: | --- | ---: |
| Current | 0 | | 0 |
| Current with GI | 0 | 1.0 million texels read by marching, at most | 2.8 MB |
| Floors | 0 | 1 test for each pixel below a floor | A few numbers for each floor and opening |
| Relief | 0 | 8 reads for each pixel of a floor | 0 with the alpha of the normal map |
| Shadow rays | 0.83 | Each against 5 to 8 boxes | 24 bytes for each box |
| Split | 2.24 | At most 0.47 million reads to merge 1,192 probes: 780, 259, 99 and 54 | 6.2 MB |
| One cascade | 2.24 | 780 probes | 0.7 MB |

Each cascade has a quarter of the probes and four times the directions, so each costs as much as the lowest. One probe for each direction that a surface looks to adds 60% to the memory.

**Not measured: any time on a GPU.** There is no physical one here. Software Vulkan was used only to compare the copy of the engine with a window. The prototype has no shader. No figure stands for the cost of the lighting pass, of a frame, or for the median and 95th percentile that #104 asks for. The script itself takes 255 to 386 ms for each frame of the prototype, the medians of the three levels, and 481 to 670 ms at the 95th percentile, on two busy cores of an Intel Xeon at 2.10 GHz. **This says nothing about a GPU.** A test of all boxes for each ray would also not do for a large level.

Upkeep, estimated: shadow rays need a buffer of boxes and one loop in two shaders. The prototype needs a hash table on the GPU, atomic sums, four passes, and probes that games have to understand when they see blocks.

## What was built

Since [#145](https://github.com/jsvd/arcane/issues/145) the engine has [shadow rays](../architecture.md#light-in-space) and the fallback. The maintainer approved this before any timing, as long as it is off by default. `check-rays.mjs` draws the scene of this page in a window, all 41 frames of all three levels, and reads the pixels back:

| | Stray light under the balcony: closed, opening, wall | Stray light behind the wall | Light that the opening adds |
| --- | --- | ---: | ---: |
| Shadow rays, engine | 0.68%, 0.49%, 0.42% | 0.44% | 88.2% |
| Shadow rays, study | 0.68%, 0.48%, 0.42% | 0.44% | 87.6% |
| Floors, engine | 0.68%, 0.71%, 0.42% | 15.1% | 105% |
| Floors, study | 0.68%, 0.69%, 0.42% | 14.9% | 104% |

The regions, the reference and the unit are those of the study. **The light differs in two ways.** The engine has normal maps on the stones and no reads of a height map. It has one ambient light, here that of the ground, so the upper storey is not compared. With the same settings the copy in TypeScript adds 87.7% through the opening. The rest comes from rounding to 8 bits.

At most 0.02% of the visible pixels differ from that copy by more than 2 of 255. The worst ones are at the edges of shadows, where a pixel falls on one side or the other.

So what this page says about shadow rays still holds: walls stop light, the bounce under an opening is missing, and **no graphics card was timed**.

## Departures from the paper

We worked from a summary of [Split Radiance Cascades](https://arxiv.org/abs/2607.20384) (Freeman, Sannikov, Patt-Francis), not from its text. No code of theirs was found. **The paper's results are neither confirmed nor refuted here.**

| | Paper, as summarized | Prototype |
| --- | --- | --- |
| Hit at distance `t` | Light to the cascade that holds `t`, "open" to each one below, nothing above | The same |
| Merge | `I = J + open * mean(upper)` over probes that exist | The same |
| Probes | Nearest one for each visible pixel, then nearest of the next cascade | The same, in `x` and `y` |
| Height | A 3D grid | **Two heights**, one for each storey. Nothing between storeys |
| Direction of the surface | Not mentioned | A set of probes for each of the six directions. Better on the tuning layout |
| First interval | About 1.6 probe spacings | 2.5, better on the tuning layout. With 1.6 and without the row above, the error in shade is 4.4 to 5.7 instead of 3.3 to 4.1 |
| Distance between probes | Grows with the distance from the camera | The same everywhere, as the view has no perspective. 16 units, doubled for each cascade, which the summary does not say |
| Directions | 32 in the lowest cascade | The same, split evenly by height and angle. Our choice |
| Straight light | Not clear from the summary | One shadow ray for each pixel. Finding the torch by chance is a variant |
| Bounces | Not clear from the summary | One, as in the reference |
| Rays | On a graphics card, in triangles | In TypeScript, in boxes. The pattern is fixed to the screen |
| History | Blends frames | None by default. A variant keeps 80% |
| Light | Color | One channel. Memory is counted for three |

## Limits

- One room, one torch, one path, one view. The reference is ours and has one bounce, so real shade would be a little brighter.
- The camera moves by whole pixels and nothing leaves the picture. Probes that vanish at its edge were not tested.
- Movement was measured and not watched. We looked at every picture on this page. No other person has.
- The first region of the opening counted a few pixels that show another surface in the closed level. Shadow rays had 88.2% and has 87.6% now. No verdict changed.
- The study itself put nothing into the renderer. [What was built](#what-was-built) came later, with tests of its own.

**Found on the way, in the engine as it is:** GI lets light through thin occluders. In one example a wall crosses the whole picture and is 4 pixels thick. A quarter of the light remains behind it, because coarse probes on both sides are mixed. When the camera moves by a pixel, 1 pixel in 100 changes by 9 steps, because probes belong to the screen. Both numbers are from the copy.

## Run it again

```sh
node --test scripts/lighting/lighting.test.ts                              # 11 tests, a few seconds
ARCANE_BIN=target/debug/arcane node scripts/lighting/check-engine.mjs      # the copy against a window
ARCANE_BIN=target/debug/arcane node scripts/lighting/check-rays.mjs [folder]   # lightSpace() against the same references
node scripts/lighting/places.mjs                                           # ways to tell where a pixel is, for ADR-031
node scripts/lighting/fit.mjs > scripts/lighting/fitted.json               # settings of the simple methods
node scripts/lighting/evaluate.mjs [folder]                                # everything above, 10 to 15 minutes
```

Node 24.24.0, Linux x64. All numbers are in [results.json](lighting-elevation/results.json), where light is in the unit of [methods.ts](../../scripts/lighting/methods.ts). Percentages here are parts of its `unit`. The references go to a temporary folder of 65 MB. Delete it after changing the scene.
