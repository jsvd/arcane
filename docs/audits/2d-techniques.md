# Techniques from recent papers for 2D games

For [#178](https://github.com/jsvd/arcane/issues/178), 25 December 2026. Work in progress.

## The rules, written before ranking

A candidate has to pass four gates.

1. **An agent can make it.** Code and text are enough. No drawing by hand, and no trained model whose weights are missing.
2. **It is only a picture**, or it computes in exact numbers. Rules, recordings and tests stay as they are when it is off.
3. **It runs in plain WebGPU.** No optional feature.
4. **Nothing seen forbids it.** No patent or license that we saw stops a game from shipping code of our own.

Then it gets 0 to 3 points for each question.

| Question | Weight | 3 | 2 | 1 | 0 |
| --- | ---: | --- | --- | --- | --- |
| Is it seen? | 3 | Within ten seconds of play, without being told | When it is switched on and off | Only side by side | No |
| Is it new here? | 2 | Nothing in the engine gives this look | Possible today, with much work for each game | A better version of what is there | Tested and rejected here |
| What does an author do? | 2 | One call | A few numbers for each thing | New content for each figure | Draws |
| Which games? | 2 | Most games with characters | One genre | One look | One game |
| What does the engine need? | 1 | A shader or a module of TypeScript | New passes | A new pipeline | Another order of drawing |

The highest sum wins. If two are equal, the one with fewer days does. The points are the judgement of one agent.

## The shortlist

**No paper was read**, only titles, addresses and some text in search results. The [full sheet](2d-techniques/candidates.md) says for each statement whether it was seen or is remembered. It also has the idea, the author's work, patents, failures and what to read. The costs that authors state were not seen for any of them.

| | Technique and source | A player notices | It needs | Points: seen, new, author, games, engine | Sum | Days |
| ---: | --- | --- | --- | --- | ---: | ---: |
| 1 | Smoke and mist that react: [Ignitement](https://unity.com/blog/real-time-fluid-simulation-fire-vfx-ignitement-breakdown), [Leapfrog Flow Maps](https://yuchen-sun-cg.github.io/projects/lfm) (2025) | Mist opens before the hero and closes behind | 10 to 20 small compute passes, one to draw | 3, 3, 2, 3, 2 | **27** | 5 to 10 |
| 2 | Flat sprites that take light: [normal maps for pixel art](https://arxiv.org/abs/2212.09692) (2022), by script and not by the network of [Light the Sprite](https://diglib.eg.org/handle/10.2312/egs20251032) (2025) | The side of a figure that faces the torch is bright | Script when a texture loads | 2, 2, 3, 3, 3 | **25** | 2 to 4 |
| 3 | Dots that stick to the world: [Surface-Stable Fractal Dithering](https://runevision.com/tech/dither3d) (2025) | A print look that does not swim | A shader that knows the brightness | 3, 2, 3, 1, 2 | **23** | 2 to 4 |
| 4 | Ground that never repeats: [hex-tiling](https://jcgt.org/published/0011/03/05/paper.pdf) (2022), [Laplacian blending](https://arxiv.org/abs/2502.13945) (2025) | No grid in grass and stone | A custom shader | 2, 2, 3, 2, 3 | **23** | 1 to 3 |
| 5 | Capes, hair, ropes: [Augmented Vertex Block Descent](https://graphics.cs.utah.edu/research/projects/avbd/) (2025) | A cape trails and falls | Script and meshes | 3, 2, 1, 2, 3 | **22** | 3 to 6 |
| 6 | Stretch and lag from speed: [Dynamic Skinning](https://arxiv.org/abs/2610.40976) (2026) | Weight in jumps and hits | Script and a rig | 2, 2, 2, 2, 3 | **21** | 2 to 4 |
| 7 | Brush strokes: [Ciallo](https://research.adobe.com/publication/ciallo-gpu-accelerated-rendering-of-vector-brush-strokes) (2024) | A hand-drawn look | A new pipeline | 2, 3, 2, 1, 1 | **19** | 6 to 12 |
| 8 | Bounced light without leaks: [Holographic Radiance Cascades](https://arxiv.org/abs/2505.02041) (2025) | Dark behind thin walls | A new GI pass | 1, 1, 3, 2, 1 | **16** | 5 to 10 |

**Gate 4 is open for the second.** The US patent [9,245,358](https://patents.google.com/patent/US9245358) is about making normal maps for 2D textures. We have no legal opinion. Someone has to look at it before this goes into the engine. The others pass as far as we saw. First and second are close: if smoke counts as something for one genre, both have 25 points. Until the patent is judged, smoke stays first in any case.
