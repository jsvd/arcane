# Techniques from recent papers for 2D games

For [#178](https://github.com/jsvd/arcane/issues/178), 25 December 2026. What would a player notice, and can an agent make it from code and text? **Nothing here is in the engine.** The maintainer decides.

**First impressions.** The maintainer tried both demos on his iPhone on 25 December:

- **Mist:** "interesting may be worth keeping, it is very pixelated". It is smooth since then, with a button for the first look. Later that day: "Make way looks very clean and fluid in the smooth mist", and 0.10 ms to move the air and 0.16 ms to draw it on his phone. **It is in the engine now**, as [`drawMist()`](../spatial.md#mist).
- **Stretch and lag:** "weird looking, not sure if it's the demo that doesn't help convey it". A wooden puppet does not bend, so the demo is a poor one for this. **The advice below to plan an issue for it is withdrawn**, and the demo is [no longer here](../../scripts/papers/README.md#stretch-and-lag).

## Recommendation

1. **Mist that makes way for people changes a scene most.** Open the [demo](../../scripts/papers/README.md#mist-that-makes-way) on a phone, compare its three buttons and press "Time it". Plan it for the engine if "Makes way" looks clearly better than "Ignores you", which costs less than half, and if it takes at most 2 ms. That limit is a proposal, half of the one for [light](lighting-elevation.md#before-any-result).
2. **Stretch and lag from speed is the cheapest.** The [demo](../../scripts/papers/README.md#stretch-and-lag) needs no shader, only a figure with a rig. A small issue for `runtime/rig` would do. Withdrawn, see above.
3. **Flat sprites that take light wait** until someone has looked at a patent.

## The shortlist

**No paper was read**, only titles, addresses and some text in search results. The [full sheet](2d-techniques/candidates.md) says for each statement whether it was seen or is remembered. It has the author's work, needs, patents, failures, what was left out and what to read. The costs that the authors state were not seen for any of them. Points and days are the judgement of one agent.

| | Technique and source | A player notices | Points | Days |
| ---: | --- | --- | --- | ---: |
| 1 | Smoke and mist that react: [Ignitement](https://unity.com/blog/real-time-fluid-simulation-fire-vfx-ignitement-breakdown), [Leapfrog Flow Maps](https://yuchen-sun-cg.github.io/projects/lfm) (2025) | Mist opens before the hero and closes behind | **27**: 3, 3, 2, 3, 2 | 5 to 10 |
| 2 | Flat sprites that take light: [normal maps for pixel art](https://arxiv.org/abs/2212.09692) (2022), by script and not by the network of [Light the Sprite](https://diglib.eg.org/handle/10.2312/egs20251032) (2025) | The side of a figure that faces the torch is bright | **25**: 2, 2, 3, 3, 3 | 2 to 4 |
| 3 | Dots that stick to the world: [Surface-Stable Fractal Dithering](https://runevision.com/tech/dither3d) (2025) | A print look that does not swim | **23**: 3, 2, 3, 1, 2 | 2 to 4 |
| 4 | Ground that never repeats: [hex-tiling](https://jcgt.org/published/0011/03/05/paper.pdf) (2022), [Laplacian blending](https://arxiv.org/abs/2502.13945) (2025) | No grid in grass and stone | **23**: 2, 2, 3, 2, 3 | 1 to 3 |
| 5 | Capes, hair, ropes: [Augmented Vertex Block Descent](https://graphics.cs.utah.edu/research/projects/avbd/) (2025) | A cape trails and falls | **22**: 3, 2, 1, 2, 3 | 3 to 6 |
| 6 | Stretch and lag from speed: [Dynamic Skinning](https://arxiv.org/abs/2610.40976) (2026) | Weight in jumps and hits | **21**: 2, 2, 2, 2, 3 | 2 to 4 |
| 7 | Brush strokes: [Ciallo](https://research.adobe.com/publication/ciallo-gpu-accelerated-rendering-of-vector-brush-strokes) (2024) | A hand-drawn look | **19**: 2, 3, 2, 1, 1 | 6 to 12 |
| 8 | Bounced light without leaks: [Holographic Radiance Cascades](https://arxiv.org/abs/2505.02041) (2025) | Dark behind thin walls | **16**: 1, 1, 3, 2, 1 | 5 to 10 |

- **Gate 4 is open for the second.** The US patent 9,245,358 is about making normal maps for 2D textures. We have no legal opinion. Someone has to look at it before this goes into the engine.
- **First and second are close.** If smoke counts as something for one genre, both have 25.
- **Against what was measured here:** none replaces [shadow rays](lighting-elevation.md), and the mist uses them. The eighth would close the leak through thin walls that this study found, not light between floors. Networks for [middle frames](sprite-inbetweening.md) and [layers](editable-layers.md) stay deferred.

**The rules** were [written before ranking](2d-techniques/candidates.md#the-rules-in-full), in commit `3296dd2d`. Four gates: an agent can make it, without drawing and without a model whose weights are missing. It is only a picture, or exact. It runs in plain WebGPU. No patent or license that we saw forbids code of our own. Then 0 to 3 points for five questions: is it seen (counts 3 times), is it new here (2), how little an author does (2), how many games it suits (2), how little the engine needs (1). At most 30. If two are equal, fewer days win.

## The demos

The gatehouse without mist, with mist that ignores everybody, and with mist that makes way. The second row is 0.6 seconds later.

![Mist in the gatehouse](2d-techniques/mist.png)

A jump and a hit of the marionette, above as it is animated, below with stretch and lag.

![A jump and a hit](2d-techniques/lag.png)

**No real graphics chip was timed.** In software rendering the mist added 12% to the frame of the lit gatehouse on the screen of a phone. Stretch and lag double the script for the vertices of a figure, from 0.15 to 0.28 ms. The [page of the demos](../../scripts/papers/README.md) has how they work, how they differ from their sources, what was measured, commands and limits. A person has seen them move since, see the first impressions.
