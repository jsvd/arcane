# In-betweening sprites offline, against hidden drawings

For [#106](https://github.com/jsvd/arcane/issues/106), 24 December 2026. It follows the [first test](sprite-interpolation.md) of two plain algorithms.

**Adopt nothing. Reject this prototype. Defer the learned model of the paper, which could not be tested.** In none of five motions did the prototype pass a rule that was written down before measuring. It tears everything that turns. Where parts only slide it comes close, but there an artist gets closer by copying a keyframe and moving a part of it.

## Decision

| Motion | Decision | Why |
| --- | --- | --- |
| Hold | **Reject**, nothing to make | A hold is one cell shown for several frames. Between two equal keys the prototype returns the same bytes |
| Slow shift of 2 pixels | **Reject** | 174 wrong pixels. A copy of the key has 2 after everything above the ankles moves by one pixel, right and down |
| Step with one planted foot | **Defer** | 88 wrong pixels against 385 in a copy, and the planted foot is exact. But the other foot slides instead of lifting, the outline has gaps and a stray piece is left. A moved copy has 61 |
| Lift, fast swing, return | **Reject** | The hammer turns, and the result is in 4 to 7 pieces. **Here the artist must keep drawing** |
| Walk in which the legs pass | **Reject** | The two keys have nearly the same outline, so nothing shows that the legs pass. See the [knight](sprite-interpolation.md) |

**Look again when** all of this holds:

1. Trained weights are published with a license that lets a game ship the results, and they run without a paid service.
2. Through the same adapter and on the same smith they pass the rule below for the step and for at least one motion that turns.
3. A person who draws sprites has timed cleaning the results and drawing the frames, and cleaning is faster.

Layers that turn as rigid parts may solve the turning motions in another way. That belongs to [#105](https://github.com/jsvd/arcane/issues/105).

## The paper was not reproduced

[Low-Cost Deep Learning for Automated Keyframe Interpolation in Sprite Animation](https://arxiv.org/abs/2610.16423) (Alonso, Patow) trains a network of about 10 million parameters on 280 triplets from 18 games. **Its dataset is not released and this machine has no GPU, so its results are neither confirmed nor refuted here.** The paper says that code and weights are on GitHub. This was not checked and nothing was downloaded. We worked from a summary of the PDF, not from the full text.

The prototype, [gated-flow.ts](../../scripts/inbetween/gated-flow.ts), keeps the structure and replaces every learned part:

| | Paper | Prototype |
| --- | --- | --- |
| Input | Two keys as premultiplied RGBA | The same |
| Movement | A network predicts it in 3 stages, coarse to fine | Squares of 3 x 3 pixels are compared at 3 sizes, coarse to fine. It finds shifts and no rotation |
| Movement at the middle frame | Predicted | Every visible pixel of both keys is sent halfway, and the best match stays |
| Mask between both warped keys | Predicted | How well the movement from one key agrees with the way back |
| Alpha gate | `a = 0.5 (a1 + a2)`, `m' = m a + 0.5 (1 - a)` | The same, with `1 - t` for 0.5. We apply it to color and alpha. The summary does not say whether the paper does |
| Color and alpha | Warped separately | Sampled separately, with the same movement |
| Time | 0.5 only | Any |
| Output | Soft RGBA | Soft, or *hard*: whole pixels, solid or clear, in colors of the keys |
| Error measure | FLIP | Counted pixels. **The numbers cannot be compared with the paper's** |

**We trained no small model.** Six hidden frames of one character are the test, so there is nothing left to train on. More drawings by the same hand, or shifted copies of these, would teach a model what the test asks. There is also no training library on the machine.

## Setup

The [smith](../../scripts/inbetween/smith/) was drawn for this test in 56 x 44 pixels with 20 colors: five [keys](../../scripts/inbetween/smith/keys/) and six [hidden frames](../../scripts/inbetween/smith/hand/). An agent drew them from typed parts, lines and hand-placed joints. No frame was computed from another.

- **Order.** The drawings were committed first (`b79bd01`), then the prototype with its settings, chosen on the knight only (`56024cb`), then the rule (`998efc4`). The smith was measured after that, and the prototype was not tuned again. Only type annotations changed.
- **Hidden.** The manifest names no hidden frame, and a [test](../../scripts/inbetween/workflow.test.mjs) checks this. Every method gets the same two keys and the same time.
- **Rule.** In every hidden frame of a motion: under half the wrong pixels of a copied key, a planted foot without a wrong pixel, as many pieces as in the drawing, and nothing torn for a person who looks.

| Version | |
| --- | --- |
| Prototype | `gated-flow` 1, Apache-2.0 like the engine. No dependency, no model |
| Drawings | Apache-2.0, made for Arcane |
| Tools | Node 24.24.0, `pixel-text` 1 |

```sh
node scripts/inbetween/evaluate.mjs [folder]   # tables, contact sheet and playback, about 25 s
node scripts/inbetween/cost.mjs                # time, memory and bytes
node --test scripts/inbetween/*.test.*
```

## Results

Columns: first key, second key, **hidden drawing**, nearest key, crossfade, gated soft, soft without the gate, gated hard. Rows: breath, step, lift 1 and 2, swing, return.

![Contact sheet](sprite-inbetweening/contact.png)

Playback at the speed of the game: strike at 12 frames per second, breath twice at 6, step at 8. Columns: hidden drawings, nearest key, crossfade, gated soft, gated hard.

![Playback](sprite-inbetweening/playback.png)

*Wrong* pixels are missing, extra or recolored. *Overlap* is the shared part of both silhouettes. *Fringe* pixels are neither solid nor clear. *New colors* are in neither key.

| Hidden frame | Method | Wrong | Overlap | Fringe | New colors | Pieces |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| Breath | nearest key | 257 | 73% | 0 | 0 | 1 |
| | crossfade | 344 | 80% | 169 | 305 | 1 |
| | gated, soft | 258 | 80% | 123 | 253 | 1 |
| | gated, hard | 174 | 87% | 0 | 0 | 1 |
| Step | nearest key | 385 | 49% | 0 | 0 | 1 |
| | crossfade | 579 | 54% | 436 | 532 | 1 |
| | gated, soft | 474 | 57% | 289 | 447 | 1 |
| | gated, hard | **88** | 83% | 0 | 0 | 2 |
| Lift 1 | nearest key | 266 | 57% | 0 | 0 | 1 |
| | crossfade | 521 | 42% | 282 | 397 | 1 |
| | gated, soft | 587 | 45% | 264 | 458 | 4 |
| | gated, hard | 296 | 64% | 0 | 0 | 7 |
| Lift 2 | nearest key | 266 | 63% | 0 | 0 | 1 |
| | crossfade | 483 | 50% | 282 | 397 | 1 |
| | gated, soft | 569 | 45% | 281 | 462 | 5 |
| | gated, hard | 310 | 60% | 0 | 0 | 7 |
| Swing | nearest key | 512 | 38% | 0 | 0 | 1 |
| | crossfade | 721 | 39% | 490 | 595 | 1 |
| | gated, soft | 711 | 36% | 371 | 503 | 5 |
| | gated, hard | 358 | 51% | 0 | 0 | 7 |
| Return | nearest key | 438 | 45% | 0 | 0 | 1 |
| | crossfade | 617 | 46% | 418 | 519 | 1 |
| | gated, soft | 599 | 44% | 292 | 454 | 1 |
| | gated, hard | 329 | 55% | 0 | 0 | 4 |

**The planted foot drifts by 0.0 pixels with every method.** Its 18 pixels are the same in all keys, so this is easy. The soft output changes one of them in the step.

**Fewer wrong pixels do not make a usable frame.** In the swing the hard output has 358 against 512. It has also lost the hammer. The nearest key looks right and is late.

**The gate makes ghosts here.** Where a part has moved away, one warped key is solid and the other clear. The gate then pulls the mask toward the middle, and the old place stays at a quarter opacity. Without it the soft step has 79 fringe pixels instead of 289. In our reading of the formula, the gate needs movement that is right at the edges. The hard output drops these pixels.

**The breath is harsher in the count than in the picture.** The body moves by one pixel to the right and two down, so halfway lies between two columns. The drawing took the right one and the prototype the left. Its thin outline has gaps on the left and at the top.

### A copy that is moved

This was added after the first results. We copied the nearest key and moved all rows above one row by whole pixels. The row and the move are the best for the hidden frame, so this has an advantage that the prototype does not have. An artist who knows the pose has it too.

| | Breath | Step | Lift 1 | Lift 2 | Swing | Return |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Moved copy, wrong pixels | 2 | 61 | 246 | 232 | 428 | 360 |
| Gated, hard | 174 | 88 | 296 | 310 | 358 | 329 |

The smith favors both. Head, torso and hammer of the breath and the step are the same parts at another place. An artist who draws them again would leave more differences.

## Editing a key

The game uses the smith through the [asset build](../../runtime/assets/build.mjs). Every key is a source, every interval is another, and the prototype is an [adapter](../../scripts/inbetween/adapter.mjs) that runs only with `--generate`. [Tests](../../scripts/inbetween/workflow.test.mjs) check with real files:

- After an edit of the impact, the build stops and names `swing` and `recover`. Nothing else is made again. The other middle frames and both reviewed cells keep every byte.
- After an edit next to a reviewed cell, the build asks a person to compare. It neither drops the cell nor uses it in silence.
- Builds run with the interpolator locked. If a cached frame is missing, the build fails and does not make one.
- Pivots, points, collision shapes and timing are equal for drawn, made and edited frames. So are the ticks of both hits, and a recording made with the drawings replays without a difference. A hammer box that is moved to another frame is noticed.

The last point holds by design: rules read shapes from the manifest and never pixels. It also means that **shapes are never interpolated**. The artist sets them for each frame, also for a made one.

### Keep or restore the drawings

Keep the text of every drawn frame in the repository, also when a made one replaces it. To go back, let the source read the drawing and build. Sprites, shapes and timing stay as they are:

```json
"swing": { "generator": "pixel-text", "version": "1", "inputs": ["hand/swing.txt"], ... }
```

To replace a single cell, use a [reviewed fix](../../templates/default/docs/assets.md).

## Cost

Intel Xeon at 2.10 GHz, 2 cores, no GPU, Node 24.24.0. Median of 10 runs, lowest to highest in brackets. Files were in the page cache. Other work ran on the machine, so times vary by a factor of two.

| | ms | Peak memory in MB |
| --- | ---: | ---: |
| One frame in a warm process, 60 samples over all six frames | 130 (77 to 222) | |
| One frame with `--generate` in a new process | 744 (654 to 981) | 111 |
| Build when nothing changed | 380 (293 to 457) | 96 |
| Build from nothing with cached frames | 517 (292 to 575) | 96 |
| One pixel of a key edited: two `--generate` and a build | 2,939 (1,632 to 3,536) | 111 |

The sheet that the game loads has 3,125 bytes, and 2,527 with the drawings. Torn frames compress worse. The cached middle frames with their records take 5,680 bytes and are not shipped.

**Human time was not measured.** Nobody timed cleaning or drawing, so there is no figure. This can be counted: an agent changed 38 pixels to clean the [breath](../../scripts/inbetween/smith/fixes/breath-0.png) and 68 for the [step](../../scripts/inbetween/smith/fixes/step-0.png), mostly outline. The foot of the step still slides. Pixels are not minutes, since moving a part is one stroke. The turning frames were not cleaned, because they would have to be drawn again.

## Limits

- One character, six hidden frames, one style and one agent that drew, wrote the prototype and judged it. No other person has looked.
- Small pixel art with an outline of one pixel is a hard case for this method. Larger, smoother pictures were not tested.
- The agent looked at the contact sheet and at single frames of the playback, not at the motion. There is no measure of flicker.
- The prototype has a visible weakness that we left alone: rounding thins the outline. Mending it after seeing the smith would make the smith a training case.
