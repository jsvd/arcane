# Light between stacked floors

For [#29](https://github.com/jsvd/arcane/issues/29) and [#104](https://github.com/jsvd/arcane/issues/104), 24 December 2026. A torch hangs over a balcony and someone walks below. Which method keeps its light where it belongs?

## Decisions

| Question | Decision |
| --- | --- |
| Is the current lighting enough for stacked floors? | **No.** In the shadow under a closed balcony it leaves 23% of the light that the torch gives to the balcony itself. Global illumination with occluders leaves 22% |
| What should replace it there? (#29) | **One shadow ray for each pixel and light against the boxes of the level, as a quality setting.** The fallback without rays is one test for each floor. Games with one floor keep the current path. Nothing ships before it was timed on a physical GPU. [The first phone](#the-first-device-an-iphone) is too slow for it on its own screen |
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

So what this page says about shadow rays still holds: walls stop light, the bounce under an opening is missing, and the page itself timed no graphics card. That [came later](#timing-a-real-graphics-chip).

## Timing a real graphics chip

**One phone was timed twice, and one Mac three times.** The [benchmark](../../scripts/lighting/benchmark/index.ts) is a page with one button. It takes about a minute, shows a table and copies a text. It sends nothing.

```sh
node runtime/browser/build.mjs scripts/lighting/benchmark/index.ts --out dist/light --title "Light benchmark"
python3 -m http.server 8000 --directory dist/light     # then open http://localhost:8000 on this computer
adb reverse tcp:8000 tcp:8000                          # and the same address on an Android phone at the cable
arcane dev scripts/lighting/benchmark/index.ts         # in a native window, about two minutes, less exact
```

Without a cable a phone needs an `https` address, as for [every build](../browser.md). Any web server will do, under any path. Let the phone cool down first, take it off the charger and keep the page in front.

**Put the copied text** into `docs/audits/lighting-elevation/devices/<device>.txt`, a row into the table below, and both into a comment on #29.

| Device, chip, browser | Pixels | Method | No light | Rays, 16 boxes, 4 lamps | Floors, the same | Rays, 256 boxes, 4 lamps | Point lights, 4 lamps | Normal maps, the same | Global illumination | Verdict |
| --- | --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| [iPhone](lighting-elevation/devices/iphone-2026-12-24.txt), Apple, iOS 18.7, the Claude app (WebKit). Version 1 | 1290 × 2355 | Slope | 0.23 | **11.8** | **9.9** | 166 | 0.66 | 0.96 | **10.1** | Light in space off, as a setting |
| The same | 1280 × 720 | Slope | 0.08 | 3.7 | 3.0 | 51.2 | 0.20 | 0.29 | **7.9** | Within the limit, except global illumination |
| [The same iPhone](lighting-elevation/devices/iphone-2026-12-25.txt), one day later. Version 2, boxes are skipped | 1290 × 2355 | Slope | 0.23 | **14.5** | **11.8** | - | 0.71 | 0.94 | **11.0** | [A level in tiles may have light](#the-second-run-on-the-same-iphone) |
| The same | 1280 × 720 | Slope | 0.09 | **4.4** | 3.5 | 59.4 | 0.20 | 0.29 | **7.7** | The same |
| [A Mac](lighting-elevation/devices/mac-2026-12-25.txt), M1 Max, macOS 15.3, the Claude app (Chrome 156). Version 2, after #200 | 1622 × 1594 | The chip's own clock | 0.04 | 3.0 | 2.3 | **41.6** | 0.12 | 0.19 | 1.1 | [Light in space with rays](#the-first-computer-a-mac) |
| The same | 1280 × 720 | The same | 0.04 | 1.1 | 0.88 | **16.4** | 0.02 | 0.05 | 1.6 | The same |
| [The same Mac, busy](lighting-elevation/devices/mac-2026-12-26.txt), one day later. Version 3 | 1622 × 1594 | The same | 0.05 | **4.1** | 3.1 | **56.8** | 0.17 | 0.28 | 1.1 | [Other work takes a part](#the-mac-while-it-does-other-things) |
| [Busier, and on battery](lighting-elevation/devices/mac-2-2026-12-26.txt) | 1622 × 1594 | The same | 0.06 | **5.2** | **4.1** | **73.8** | 0.22 | 0.37 | 1.4 | The same |

Milliseconds. **Bold** is more than a rule allows: 4, and 8 for 256 boxes on a computer.

### Which loop is the fastest

**Decided on 25 December 2026, by the second of two runs.** [#200](https://github.com/jsvd/arcane/issues/200) asked why ground that is one large sprite took 1.23 times as long since boxes are skipped. A page drew the same pictures with several versions of the loop, mixed in one run, so that heat and other apps count for all of them alike. It was taken out after the decision. To run it again, check out [`f08f1d22`](https://github.com/jsvd/arcane/blob/f08f1d227afb1318459edb1dd57408a38db8e09e/scripts/lighting/benchmark/loops.ts).

| Name | What it does |
| --- | --- |
| now | The engine until then: finds the next bit of a mask, which is copied into an array |
| before | Tests every box for every lamp, as before #170 |
| full | Counts where all bits of a word are set |
| read | Reads the bits where the corners left them, without a copy and without an index that is worked out |
| whole | The corners also say where a lamp has every box. Then a pixel counts and reads no bits |
| **both** | whole and read. **This is in the engine** |

All draw the same picture: 182 frames were compared byte for byte, and 348 again with the shader as it landed.

**The rule, from before the first run.** The fastest loop goes into the engine if rays with 16 boxes and 4 lamps take at most 1.1 times as long as "before", and if no level takes more than 1.05 times as long as "now". If two are as fast within their spread, the shorter one wins.

| Parts of "before", or of "now" for levels | now | whole | both | Allowed |
| --- | ---: | ---: | ---: | ---: |
| Rays, 16 boxes, 4 lamps | 1.239 | 1.044 | **1.043** | 1.10 |
| Rays, 16 boxes, 1 lamp | 1.268 | 1.115 | 1.109 | |
| Floors, 16 boxes, 4 lamps | 1.236 | 1.051 | 1.053 | |
| Level, 16 boxes, 4 lamps | 1 | 1.036 | **1.000** | 1.05 |
| Level, 64 boxes, 4 lamps | 1 | 1.051 | **1.034** | 1.05 |

[The second run](lighting-elevation/devices/iphone-loops-2-2026-12-25.txt) has 20 rounds in 51 s, and the chip got 3% slower. The parts are compared within each round and have a spread of 0.01 to 0.04. In milliseconds, rays took 14.3 before the change, 11.8 before #170, and 12.3 with "both".

- **Neither guess of #200 was the reason.** In [the first run](lighting-elevation/devices/iphone-loops-2026-12-25.txt) "full" and "read" alone won next to nothing. That run could not decide more, because the chip got 32% slower.
- **"whole" and "both" are as fast on ground.** "whole" is shorter, but misses the limit for a level of 64 boxes by 0.001, which is less than the spread. So by the rule it is "both", and it is a close call.
- **The rule did not say how to compare**, within rounds or by the middle values. By the middle values "both" takes 5.1 ms for the level of 64 boxes, and "now" 4.8, which is 1.06. Within rounds was what the page had said before the run.
- **A lamp costs what it did.** With one lamp there is still a tenth more than before #170.

### The first device: an iPhone

Reported by the maintainer on 24 December 2026, with version 1 and the shader of that day, in which every pixel tested every box. 4 rounds in 48 s and no warning, so the run counts. Three times the pictures took 3.02 times as long, and the same work took 1.03 times as long at the end.

By the [rules from before the result](#before-any-result), on its own screen:

- **Rays are too slow**: 11.8 ms with 16 boxes and 4 lamps, almost three times the 4 ms. **So are floors**, with 9.9 ms. The recommendation is to **start with `lightSpace()` off on such a phone and to offer it as a setting.** That is the default already.
- **Floors save 16% with the same boxes**, less than the 30% of the rule. Only the smaller number of boxes helps. The guides say so now.
- **The largest *lamps × boxes* within 4 ms is 16**, for rays (1 lamp and 16 boxes, 3.3 ms) and for floors (4 and 4, 3.6 ms). Rays with 4 and 4 take 4.1 ms and miss it. At 1280 × 720 it is 64 for both.
- **Global illumination is too slow** as well: 10.1 ms, and 7.9 ms at 1280 × 720.
- 256 boxes and 4 lamps take 166 ms. The rule about a tree of boxes asks for a computer, so it stays open.

One test of one box costs 0.053 ns for a pixel at both sizes, from the difference between 16 and 64 boxes. So the time goes with *pixels × tests*, and there are two ways to save: [fewer tests](#skipping-boxes-that-cannot-matter) and [fewer pixels](#one-light-for-each-pixel-of-the-art).

This is one phone, and it says nothing about others.

### The second run, on the same iPhone

Reported by the maintainer on 25 December 2026, with version 2 and the shader that [skips boxes](#skipping-boxes-that-cannot-matter). 3 rounds in 46 s and no warning, so the run counts. Three times the pictures took 2.95 times as long, and the same work took 1.02 times as long at the end.

What light adds to a level that is drawn tile by tile, in milliseconds:

| | 1 lamp | 4 lamps | 8 lamps |
| --- | ---: | ---: | ---: |
| 16 boxes, 1290 × 2355 | 2.1 | **3.4** | 5.4 |
| 64 boxes, 1290 × 2355 | 2.8 | 5.0 | 7.8 |
| 16 boxes, 1280 × 720 | 0.74 | 1.2 | 2.4 |
| 64 boxes, 1280 × 720 | 0.94 | 1.7 | 3.6 |

By the [rules from before this run](#before-the-second-run):

- **Rays are recommended for a level drawn tile by tile.** 16 boxes and 4 lamps cost 3.4 ms on its own screen, and 4 were allowed.
- **How many:** 16 boxes with 4 lamps, or 64 with 1. At 1280 × 720 everything in the table fits. For ground that is one sprite, on its own screen: 4 boxes and 1 lamp (1.8 ms) with either kind, or 16 boxes and 1 lamp with floors (3.8 ms). 16 boxes and 1 lamp with rays take 4.1 ms and miss it.
- **The worst case got too slow:** 14.5 ms where 13.0 were allowed, 1.23 times the first run. Floors with the same boxes went from 9.9 to 11.8. Light without boxes, which uses other shaders, changed by up to 9% between the two days, so a part of it can be the phone. [#200](https://github.com/jsvd/arcane/issues/200) looks at the loop again.

The calculation from before the run was too kind. It expected 0.3 ms for the tests and up to 2 ms for each layer of sprites, and did not say what a level costs together.

### The first computer, a Mac

Reported by the maintainer on 25 December 2026, with version 2 and the loop of #200. 20 rounds in 38 s and no warning, so the run counts. Three times the pictures took 3.00 times as long, and the same work took as long at the end as at the start. It is a MacBook Pro of 14 inches from 2021 with an M1 Max and 32 GB, which the page cannot see.

What light adds, with 4 lamps, in milliseconds:

| | 1622 × 1594 | 1280 × 720 |
| --- | ---: | ---: |
| Level in tiles, 16 boxes | 1.3 | 0.46 |
| Level in tiles, 64 boxes | 1.8 | 0.66 |
| Ground as one sprite, rays, 16 boxes | 3.0 | 1.1 |
| Ground as one sprite, rays, 64 boxes | 10.7 | 4.1 |
| Ground as one sprite, rays, 256 boxes | 41.6 | 16.4 |

By the [rules from before any result](#before-any-result):

- **Rays are recommended**, also for ground that is one large sprite: 3.0 ms, and 4 were allowed.
- **Everything in the table fits for a level in tiles**, up to 8 lamps and 64 boxes with 3.0 ms.
- **For ground as one sprite** the largest *lamps × boxes* is 64 on this screen, and 256 at 1280 × 720.
- **Floors save 23% with the same boxes**, less than the 30% of the rule. As on the phone, only the smaller number of boxes helps.
- **256 boxes and 4 lamps are too slow** in one large sprite, 41.6 ms where 8 were allowed. [#243](https://github.com/jsvd/arcane/issues/243) asks about it, and first how long a level in tiles takes with so many.
- **Global illumination is fine** here, with 1.1 ms.

A test of one box costs 0.016 ns for a pixel, where the phone needs 0.053. This is one Mac in one browser. A native window, Windows, Linux and chips of other makers were not timed.

### The Mac while it does other things

Two runs of version 3 on 26 December, for [#243](https://github.com/jsvd/arcane/issues/243). The first had other pages open. The second ran on battery, with a few other sessions at work. The page gave no warning, because the work was as slow at the end as at the start. What light adds with 4 lamps to a level in tiles, on 1622 × 1594 pixels:

| Boxes | Quiet, 25 December | Busy | Busier, on battery |
| ---: | ---: | ---: | ---: |
| 16 | 1.3 | 1.6 | 2.1 |
| 64 | 1.8 | 2.3 | 2.8 |
| **256** | not in version 2 | **4.8** | **5.6** |

- **A busy Mac takes 1.3 and 1.7 times as long**, by the middle of the 31 rows that took 0.4 ms or more on the quiet one. The spread within a run grew from below 1 to 5 and 10 percent.
- **A level with 256 boxes is above the 4 ms of the rule in both.** At 1280 × 720 it takes 2.1 and 2.4 ms.
- **On a quiet Mac it would take 3.3 to 3.9 ms.** Both runs give this range, by the rows for 16 and 64 boxes and by all rows. It is a calculation, and no quiet run has confirmed it.
- **For a game, the busy numbers count more.** Players have other things open. So plan with half of what a quiet computer allows.

### Skipping boxes that cannot matter

For [#170](https://github.com/jsvd/arcane/issues/170), after this result. A box can only shade a sprite if it reaches into the space between the box of the sprite and the lamp. The shader now works that out for each sprite, see [ADR-037](../technical-decisions.md#adr-037-the-corners-of-a-sprite-find-its-boxes). A pixel that is cut out is no longer lit either.

Tests of a box and lit pixels, for each pixel of the picture. Hidden pixels of sprites count too. Counted in the shader by `check-skips.mjs --against a70f1cd7`:

| Rays | Lit pixels, before | now | Tests, before | now | |
| --- | ---: | ---: | ---: | ---: | --- |
| Gatehouse, turns of two games, 33 pictures | 0.36 | 0.26 | 3.19 | **0.33** | 9.7 times fewer. Counted without the 1.8 times larger view of the game, in which all four numbers are about 3 times as large |
| Balcony of this study, 33 pictures | 1.06 | 0.78 | 3.73 | **1.10** | 3.4 times fewer |
| Benchmark, 16 boxes and 4 lamps | 1 | 1 | 60.5 | **60.5** | No gain. The ground is one sprite, and everything is over it |
| Benchmark, level with 16 boxes and 4 lamps | 2.90 | 1.76 | 24.6 | **1.74** | 14 times fewer |
| Benchmark, level with 64 boxes and 4 lamps | 3.60 | 2.24 | 113 | **3.18** | 36 times fewer |

**The pictures are the same.** 442 of them have the same bytes as with the shader from before, among them 300 with random boxes, lamps and figures. In a native window 351 frames are the same: all 246 of `check-rays.mjs`, and the gatehouse. Six faults put into the shader are each noticed. A GPU test compares random levels with every box tested in 64-bit numbers.

**Time, on software rendering only.** Parts of the time from before, for the light of the phone's picture at a third of its size: 0.70 for the level with 16 boxes and 4 lamps, 0.35 with 64 boxes. **The worst case got slower**: 1.3 times as long in Chromium, and 1.5 times with Mesa. Both draw on a processor, which needs long to find the next bit of a mask. A graphics chip has an instruction for that. The phone still needed [1.23 times as long](#the-second-run-on-the-same-iphone).

By the 0.053 ns of the phone, the tests of the level with 16 boxes and 4 lamps would go from 4.0 to 0.3 ms on its screen, and with 64 boxes from 18 to 0.5 ms. The rest of the light stays: up to 2 ms for each layer of sprites, with 4 lamps that reach everything. **This was a calculation.** The [result](#the-second-run-on-the-same-iphone) for the whole light is 3.4 and 5.0 ms.

### One light for each pixel of the art

Light is worked out for the middle of a pixel of the image, so all screen pixels of it get the same. On the iPhone a pixel of the gatehouse covers 2.0 × 2.0 pixels of the screen, and the game shows its world 1.8 times larger. So one image pixel of the building covers 13 pixels of the screen and one of a figure 53: **92% and 98% of the work on light is done again for nothing.**

| | Saves on that phone | Costs |
| --- | --- | --- |
| **Draw fewer pixels**: a limit in the page, one for each pixel of the game | 75% of the light, and of everything else that is drawn. 62% in a game with the usual 800 by 600 pixels | Softer edges, also of text. A number. Nothing changes where the screen has no more pixels than the game |
| **A picture of the world in the size of its art**, made larger under sharp text | 92% of the world | One more pass and a second way through both renderers. The camera has to stand on whole pixels of the art, and nothing can turn, or be drawn in another size than the rest |
| **A picture of the light for each sprite**, by the pixels of its image | 92% for the building, 98% for figures, less what is hidden and lit anyway | A place for each sprite in a large picture, chosen again in each frame. The sprites of the level above have 3.9 million image pixels, 31 MB at 8 bytes. Two passes in both renderers |

**The limit was built**, as `setMaxPixelRatio()`, because it is small and is off unless a game asks. At 1 the worst case takes 0.38 to 0.39 of the time in Chromium on software rendering, and the picture has 0.385 of the pixels. The phone agrees: 3.3 times the pixels took 3.2 times as long. In a picture of the gatehouse with the screen of an iPhone, the edges are a little softer and the shadows the same.

**The picture in the size of the art is the next step**, if a game with large pixels is still too slow with the limit. For the gatehouse it would save another two thirds of what the limit leaves. It was not tried.

### Before the second run

Written before version 2 ran on any real device. Its first 32 kinds draw the same frames as version 1, so old and new results can be compared. The new rows are a level: rooms with walls, balconies and crates that fill the picture, drawn tile by tile, with lamps that reach 8 tiles. Version 3 has the same kinds and one level more, with 256 boxes, for [#243](https://github.com/jsvd/arcane/issues/243).

| Question | Rule |
| --- | --- |
| Recommend rays for a level that is drawn tile by tile? | Where *Level, 16* with 4 lamps costs at most 4 ms on the device's own screen |
| How many boxes and lamps then? | The largest of the *Level* rows within 4 ms. For ground that is one sprite, the *Rays* rows as before |
| Did the masks make the worst case too slow? | Yes, if *Rays, 16* with 4 lamps costs more than 13.0 ms on the same phone, 1.1 times the first result. Then look at the loop again |

### Before any result

A proposal, written before any real device was timed. All times are what light adds to a frame on the device's own screen. A frame has 16.7 ms.

| Question | Rule |
| --- | --- |
| Does a run count? | At least 3 rounds and no warning, except that the page was hidden. After "became slower" let the device cool down and run it again. If it gets slower again, multiply by that |
| Recommend `"rays"`? | Where 16 boxes and 4 lamps cost **at most 4 ms**, about a quarter of a frame. The [gatehouse](../../demos/two-storey-encounter/README.md) has 14 boxes and 2 lamps |
| Recommend `"floors"` instead? | Where rays cost more, and floors with 16 boxes and 4 lamps cost at most 4 ms. If floors save less than 30% with the same boxes, say in the guide that only the smaller number of boxes helps |
| Neither? | Recommend to start with `lightSpace()` off there, and to offer it as a setting |
| How many boxes and lamps? | Name the largest *lamps × boxes* of the table that costs at most 4 ms, on the slowest device that counts |
| Search boxes with a tree? | Open an issue if 256 boxes and 4 lamps cost more than 8 ms on a computer. Below that the present limit of 256 is fine there |
| Global illumination on phones? | The same 4 ms |
| Which devices? | One phone and one computer close this point for those two. Speak of "phones" only after three with chips of different makers |

The default does not change in any case: light in space stays off until a game calls it. 4 ms is a choice and not a finding. It leaves three quarters of the frame to the rest of the game, the browser and a chip that slows down.

### How it measures

A display shows 60 or 120 frames in a second, so a frame rate says nothing about work that takes less. The page never shows what it times.

- **The renderer is that of the browser build, unchanged.** It gets a device of its own and a texture instead of the canvas. The benchmark replaces a few calls on that device, so games pay nothing.
- **Many pictures at once.** Each measurement prepares 1 to 64 copies of a picture, waits until the chip has nothing to do, starts the clock, sends all in one piece and waits for the end. Script and uploads are over by then and do not count.
- **Method 1, timestamps** of the chip at the beginning of the first pass and the end of the last. Browsers can round them to 0.1 ms, so a measurement lasts about 15 ms.
- **Method 2, the slope.** Where there are no timestamps, or where they are less than half or more than one and a half times the time that passes, it times *n* and *3n* copies with `onSubmittedWorkDone()`. Only the difference counts, so a constant delay does not. The page says which method it used and why.
- **Order.** Three seconds of warm-up, then up to 20 rounds with all 44 kinds of light in two sizes, each round in another order. A cost is the difference to the picture without light in the same round. The table shows the median and half of the distance between the quartiles.
- **It checks itself.** Three times the copies must take three times as long. It compares the last third of the rounds with the first to notice heat, times again what was interrupted by a hidden page, and leaves out what would keep the chip busy for more than 500 ms at once.

**The picture** is stone ground that covers every pixel once, as one sprite. All lamps reach all pixels, and the boxes are small plates that shade few of them, so nearly every pixel tests every box. This is the worst case for a level with so many boxes in reach. The *level* rows are the other end, with 330 to 490 sprites that cover the picture three to four times, empty corners included. What light adds there is the difference to the same level without light.

**Is it right?** `node scripts/lighting/check-benchmark.mjs` tries it in Chromium 159 with software rendering, on work whose proportions are known. Medians of 15 rounds on two shared cores. The check fails if one is off by more than a quarter. A lit pixel costs something without any lamp too, so four times the lamps cost less than four times as much.

| | Expected | Timestamps | Slope |
| --- | ---: | ---: | ---: |
| 64 boxes against 32, and 128 against 64, without the time for no box | 2 | 1.85 and 2.00 | 1.93 and 2.09 |
| 8 lamps against 2, without the time for no light | below 4 | 3.64 | 3.92 |
| Four times the pixels | 4 | 3.93 | 4.08 |
| One of 3 copies against a single one | 1 | 0.99 | 0.98 |
| One picture without light, in ms | | 5.83 | 3.66 |
| The same with a script that wastes 100 ms for it | the same | 5.45 | 3.50 |
| Slope against timestamps, in turns | 1 | | 1.03 |

- If the clock starts before the pictures are prepared, a fault put in on purpose, a picture with the wasteful script takes 106 ms instead of 5, and the check fails.
- A hidden page waits. Timestamps that stand still, or none at all, lead to the slope.
- In a native window with software Vulkan, twice the boxes took 1.78 to 1.92 times as long in three runs, and a wasteful script changed the time by 3 to 8%. It is always a little too little, and we do not know why. The browser is the better place.
- The [tests](../../scripts/lighting/benchmark/benchmark.test.ts) give the plan a chip whose times are known, one that gets slower, one that is far too slow and one whose time does not grow.

**None of these times say anything about a real chip**, and neither timestamps rounded to 0.1 ms nor heat was seen here.

**What it cannot tell**

- What a chip does in a calm game. Busy chips run at a high clock, and one that rests between frames takes longer for the same work.
- The effect of heat after ten minutes. A minute shows only its beginning.
- The cost of script. Global illumination also fills a picture of the scene in script and uploads it in each frame, which can take longer than the chip.
- Global illumination in a native window. The engine works it out once for a window, however much is drawn, so more copies do not make it longer.
- How exact timestamps are on a phone. Chips that draw in tiles can overlap passes, which is why only the first and the last count.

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
node scripts/lighting/check-skips.mjs [--against <revision>] [--broken]    # skipped boxes change no pixel, and tests for each pixel
node scripts/lighting/check-benchmark.mjs [folder]                         # does the benchmark time the right thing? 2 to 5 minutes
node scripts/lighting/places.mjs                                           # ways to tell where a pixel is, for ADR-031
node scripts/lighting/fit.mjs > scripts/lighting/fitted.json               # settings of the simple methods
node scripts/lighting/evaluate.mjs [folder]                                # everything above, 10 to 15 minutes
```

Node 24.24.0, Linux x64. All numbers are in [results.json](lighting-elevation/results.json), where light is in the unit of [methods.ts](../../scripts/lighting/methods.ts). Percentages here are parts of its `unit`. The references go to a temporary folder of 65 MB. Delete it after changing the scene.
