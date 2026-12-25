# The eight candidates in full

Belongs to [Techniques from recent papers for 2D games](../2d-techniques.md). 25 December 2026.

**No paper was read.** No page could be opened. The searches of the agent who wrote this showed titles and addresses only, also when it searched six more times for costs. The session that leads this work saw some text in its own search. So there are three kinds of statements:

- **Seen**: what a title or an address says.
- **Seen in search results**: text that the leading session saw on 25 December 2026, passed on to this page.
- *Recalled*: what the agent remembers of the work from its training. Nobody checked it tonight. Read the page before you rely on it.

Everything under "Here", "Can fail" and "Days" is our own judgement. Days are those of one person who knows the engine, for the native window and the browser, with tests and a guide. They are guesses.

## 1. Smoke, mist and fire that react to characters

- **Seen.** [Real-time fluid simulation in Ignitement](https://unity.com/blog/real-time-fluid-simulation-fire-vfx-ignitement-breakdown), a game that uses one for its fire. [Leapfrog Flow Maps](https://yuchen-sun-cg.github.io/projects/lfm) (SIGGRAPH 2025) and [One-Step Flow Maps with dynamic boundaries](https://repository.gatech.edu/entities/publication/d1cf0296-3425-438c-968e-2eaeabf3147f), both for real time. [Real-Time Fluid Dynamics for Games](https://www.research.autodesk.com/publications/real-time-fluid-dynamics-for-games/) (Stam), the older base.
- **Idea.** *Recalled:* a small grid holds the speed of the air. In each step the air carries itself and the smoke, and a few rounds of averaging keep it from piling up. Flow maps remember where each bit of air came from over several steps, so that swirls do not blur away.
- **A player notices** mist that opens before the hero and closes behind, and smoke that goes around a wall.
- **An author does** a call for a floor or a room, and a few numbers for each source. The engine knows walls and bodies already.
- **Cost by the authors:** not seen.
- **Here.** 10 to 20 small compute passes on a grid of about 100 by 100, two textures, one pass to draw. No script except the list of bodies. It has to be drawn between things, so it needs places or depth.
- **Exact?** Only a picture. Floats on the graphics chip differ between cards. A rule that asks "is there smoke?" needs a grid of its own in whole numbers.
- **License, patents.** Our code, from the description. The title of [US6266071B1](https://patents.google.com/patent/US6266071B1/en) is about a stable solver for such animations. *Recalled:* it was granted in 2001. Whether it still counts was not checked, and this is no legal opinion. The licenses of the flow map projects were not seen.
- **Can fail.** Blurs into fog at low resolution. Leaks through walls thinner than a cell. Reads as noise over a busy picture. Hides enemies.
- **Days:** 5 to 10.

## 2. Flat sprites that take light

- **Seen.** [Analysis and Compilation of Normal Map Generation Techniques for Pixel Art](https://arxiv.org/abs/2212.09692) (2022). This is the family that we mean.
- **Seen in search results**, and not what we mean: [Light the Sprite](https://diglib.eg.org/handle/10.2312/egs20251032) (Nikolov, Eurographics 2025, short paper) is a deep learning model. It makes light maps from a sprite and the direction of the light. The abstract says that [code](https://github.com/IvanNik17/light-sprite) and dataset are public.
- **Idea.** Treat the outline of a figure as the edge of something round, and add the edges between its colors. This gives a direction for each pixel, so a lamp lights the side that looks at it.
- **A player notices** that a figure turns bright on the side of a torch when walking past.
- **An author does** nothing, or sets how round a figure is.
- **Cost by the authors:** not seen.
- **Here.** TypeScript when a texture is loaded or built. [Materials](../../architecture.md#materials) already take normal maps, also in `lightSpace`. Light in steps of the palette needs a small change in the shader.
- **Exact?** The maps can be. The light is a picture.
- **Gate 1.** Passes, because a script makes the maps. The network of 2025 does not pass on what we know: nobody saw whether trained weights are there, and one light map for each direction would have to be made and stored.
- **Gate 4 is open.** *Seen in search results:* the US patent [9,245,358](https://patents.google.com/patent/US9245358), "Systems and methods for generating refined, high fidelity normal maps for 2D and 3D textures". Its text speaks of Sprite Kit, which is from Apple. [An application](https://patents.google.com/patent/US20150348285) has the same title. This page has no legal opinion. **The maintainer has to have it looked at before normal maps made from sprites go into the engine.**
- **Can fail.** Figures look like balloons. The light that is painted into a sprite fights with the lamp. At 12 pixels of width there is little to see.
- **Days:** 2 to 4, without the question of the patent.

## 3. A pattern of dots that sticks to the world

- **Seen.** [Surface-Stable Fractal Dithering](https://runevision.com/tech/dither3d) (Johansen), and a [version for the Playdate](https://aras-p.info/blog/2025/02/09/Surface-Stable-Fractal-Dither-on-Playdate/) (2025).
- **Idea.** *Recalled:* brightness becomes dots that lie on the surface and not on the screen. When the camera comes closer, new dots appear between the old ones, so their size on the screen stays about the same.
- **A player notices** a print or newspaper look that does not swim when the camera moves or zooms.
- **An author does** one call and picks colors.
- **Cost by the authors:** not seen.
- **Here.** A shader. It needs the brightness before colors are chosen, so a second target or a place in the light shader.
- **Exact?** Picture.
- **License, patents.** *Recalled:* the code is under MPL 2.0. We would write our own.
- **Can fail.** One look, which suits few games. Hard to read with small figures and text.
- **Days:** 2 to 4.

## 4. Ground that never repeats, from one small tile

- **Seen.** [Practical Real-Time Hex-Tiling](https://jcgt.org/published/0011/03/05/paper.pdf) (JCGT, 2022), [GPU-Friendly Laplacian Texture Blending](https://arxiv.org/abs/2502.13945) (2025), [by-example synthesis with local statistics exchange](https://onlinelibrary.wiley.com/doi/10.1111/cgf.70355).
- **Idea.** Cut the ground into hexagons, take a random piece of the tile for each, turned, and blend three neighbors where they meet. The newer ones blend so that contrast stays.
- **A player notices** grass, sand and stone without a visible grid.
- **An author does** one option on a tiled sprite.
- **Cost by the authors:** not seen. By construction three reads for each pixel instead of one.
- **Here.** A custom shader today. For pixel art it must choose one of the three and not blend.
- **Exact?** Picture. **License, patents.** The demo code has a license that was not seen.
- **Can fail.** Bricks and planks break apart. Turned pixel art looks wrong.
- **Days:** 1 to 3.

## 5. Capes, hair and ropes

- **Seen.** [Augmented Vertex Block Descent](https://graphics.cs.utah.edu/research/projects/avbd/) (SIGGRAPH 2025), with a [reference in 2D](https://relatedrepos.com/gh/savant117/avbd-demo2d).
- **Idea.** *Recalled:* move one point at a time to where its own forces balance, and go around a few times. Hard limits such as joints get stiffer from step to step, so nothing explodes.
- **A player notices** a cape that trails, wraps and falls.
- **An author does** a chain or a net for each figure, with fixed points in each animation.
- **Cost by the authors:** not seen.
- **Here.** TypeScript and [`drawMesh`](../../architecture.md). Simple chains need no paper at all.
- **Exact?** It can be, with the numbers of `runtime/sim`. As a picture it need not.
- **License, patents.** *Recalled:* MIT for the demo.
- **Can fail.** Stiff on figures of 20 pixels. Goes through the body.
- **Days:** 3 to 6.

## 6. Figures that stretch and lag with their speed

- **Seen.** [Dynamic Skinning](https://arxiv.org/abs/2610.40976) (with [code](https://github.com/drohmer/dynamic_skinning) in C++ and a Blender add-on), after [Velocity Skinning](https://arxiv.org/abs/2104.04934) (2021).
- **Seen in search results.** The version for a journal is from 1 March 2026. Vertices are moved by filtered speeds of the joints, with a delay along the chain of bones. Nothing is simulated, and it comes on top of ordinary skinning.
- **Idea.** Each vertex is pushed by how its bones move, and bones further out follow later. This gives squash, stretch and drag on top of an animation.
- **A player notices** weight in jumps, hits and stops.
- **An author does** a few numbers for each bone, on a figure that has [layers](../editable-layers.md) and a rig. That fits the rigs of [#27](https://github.com/jsvd/arcane/issues/27).
- **Cost by the authors:** not seen.
- **Here.** A few lines for each vertex in `runtime/rig`, in script. The filter and the delay have to remember earlier frames.
- **Exact?** It can be, if that memory is in the state. As a picture it need not. Shapes for hits must not follow it.
- **License, patents.** Not seen.
- **Can fail.** Pixel art tears when it is bent. Figures of one picture have no bones.
- **Days:** 2 to 4.

## 7. Lines like pencil, charcoal and brush

- **Seen.** [Ciallo](https://research.adobe.com/publication/ciallo-gpu-accelerated-rendering-of-vector-brush-strokes) (SIGGRAPH 2024), with a [tutorial](https://github.com/ShenCiao/brush-rendering-tutorial).
- **Idea.** *Recalled:* a stroke is a chain of points with a width. The shader works out for each pixel which stamps of the brush touch it, so the line keeps its grain at any zoom.
- **A player notices** a hand-drawn look, and lines that draw themselves.
- **An author does** strokes as points, with a brush.
- **Cost by the authors:** not seen.
- **Here.** A new pipeline with a buffer of points. Overlaps cost several times.
- **Exact?** Picture. **License, patents.** Not seen.
- **Can fail.** Needs a drawing worth stroking. An agent has to learn to draw with it.
- **Days:** 6 to 12.

## 8. Light that bounces and does not leak through thin walls

- **Seen.** [Holographic Radiance Cascades for 2D Global Illumination](https://arxiv.org/abs/2505.02041) (2025).
- **Idea.** *Recalled:* the same cascades as ours, with another arrangement of rays that keeps hard shadows sharp.
- **A player notices** little: our cascades already glow. Shadows behind thin walls get dark, which is the leak that the [lighting study](../lighting-elevation.md) found.
- **An author does** nothing.
- **Cost by the authors:** *recalled* from the abstract: under 2 ms for 512 x 512 on a laptop with an RTX 3080. Not seen tonight.
- **Here.** Replaces `radiance.wgsl` and its twin. It works in the plane, so it does not help stacked floors.
- **Exact?** Picture. **License, patents.** Not seen.
- **Also seen:** a project with this method [for WebGPU](https://github.com/donpark/rhrc-ts), by its title.
- **Can fail.** Costs more than now. Phones were not named.
- **Days:** 5 to 10.

## Looked at and left out

| | Why |
| --- | --- |
| [GPU-friendly Stroke Expansion](https://arxiv.org/abs/2405.00127) (HPG 2024), Slug, [in the public domain since 2026](https://hackaday.com/2026/03/20/slug-algorithm-for-on-gpu-rendering-of-fonts-with-bezier-curves-now-in-public-domain) by its title | Vector shapes and text. Ours are smooth already, so a player sees no difference |
| [Pixel art filtering](https://jorenjoestar.github.io/post/pixel_art_filtering) | Sprites that turn or scale without shimmer. Known for years and a few lines of shader. Worth a small issue, not a study |
| [Erosion filter](https://blog.runevision.com/2026/03/) (Johansen, 2026) | Mountains from above, which few 2D games show |
| [Position-based crowds in WebGPU](https://github.com/wayne-wu/webgpu-crowd-simulation) | Our games have tens of figures, and rules have to know where they are |
| Interactive water | The sources that we found are [older](https://media.gdcvault.com/gdc08/slides/S6509i1.pdf), and three patents on shallow water in games showed up ([1](https://image-ppubs.uspto.gov/dirsearch-public/print/downloadPdf/7921003), [2](https://image-ppubs.uspto.gov/dirsearch-public/print/downloadPdf/8041550), [3](https://image-ppubs.uspto.gov/dirsearch-public/print/downloadPdf/8204725)). Their state was not checked |
| [In-betweens](https://arxiv.org/abs/2610.16423), [directions of a sprite](https://arxiv.org/abs/2610.27253) by networks | Gate 1. The first was [tested](../sprite-inbetweening.md) |

## To read, because it could change the order

1. [Ignitement](https://unity.com/blog/real-time-fluid-simulation-fire-vfx-ignitement-breakdown): size of the grid and milliseconds. If it needs a strong card, candidate 1 loses.
2. The patent [9,245,358](https://patents.google.com/patent/US9245358), by someone who can judge it. Candidate 2 stands or falls with it.
3. [The comparison of normal maps for pixel art](https://arxiv.org/abs/2212.09692): which way works on figures of 12 pixels.
4. [Dynamic Skinning](https://arxiv.org/abs/2610.40976): whether it works in the plane and what it costs.
5. [A list of the SIGGRAPH 2026 papers](https://www.paperdigest.org/2026/07/siggraph-2026-papers-highlights/): we saw only its title, so good work from this year may be missing here.
6. [SMEAR](https://hal-iogs.archives-ouvertes.fr/hal-04576817v1) (SIGGRAPH 2024): smear frames. Whether they can be made for flat figures.

## The rules in full

From commit `3296dd2d`, before anything was ranked. A candidate has to pass four gates.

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

The highest sum wins. If two are equal, the one with fewer days does.
