# Editable layers from one flattened picture, over two revisions

For [#105](https://github.com/jsvd/arcane/issues/105), 24 December 2026. It follows the [test of middle frames](sprite-inbetweening.md).

**Reject this splitter. Defer the models of the paper, which could not be run. Meshes from alpha are the one part worth building, and they need no splitter.** Once a character has layers, changing its garment is one drawing, no matter where the layers came from. So splitting a flattened picture can save work only once, at the start, and here the result still failed the rule that was written down before measuring.

## Decision

| Question | Answer |
| --- | --- |
| Is the second edit cheaper at acceptable quality? | **No.** With layers from the splitter and with layers drawn by hand, both edits take one drawing of the cloak. The rule asked for less |
| Is it cheaper to split the new picture again? | **No.** The build then asks a person to compare 2 of 5 corrected layers after the change of color, and 4 of 5 after the change of outline, which also needs new marks |
| Plain splitter | **Reject.** 20 strokes, 5 discs, 6 joints and 923 corrected pixels, and it still fails |
| Models of the paper | **Defer.** Nothing here says how good they are |
| Smallest useful adapter | Layers with alpha in, a mesh for each out, with a hash of its geometry. [meshes.ts](../../scripts/layers/meshes.ts) does this in about 100 lines. Poses stay on bones |
| Manual fallback | Draw the layers. [#35](https://github.com/jsvd/arcane/issues/35) and [#27](https://github.com/jsvd/arcane/issues/27) already take them |

This changes nothing in the engine. If the maintainer wants meshes from alpha in the asset build, that is a task of its own.

**Look again when** all of this holds:

1. Code and weights are published under licenses that let a game ship the results, and they run without a paid service.
2. Through the [same adapter](../../scripts/layers/adapter.mjs), on the same picture, they pass points 1 to 5 of the rule below, with fewer marks and corrected pixels than here.
3. A person who draws has timed correcting the layers and drawing them, and correcting is faster.

## The paper was not reproduced

[Bunraku](https://arxiv.org/abs/2607.27348) turns one illustration into an editable character with trained models. **None of them ran here.** We read the abstract and the project page. The full paper could not be read, so this page says nothing about how its models work. We downloaded no code, weights or data. The project page links code without a stated license, does not mention weights, and gives data only on request. The paper itself is CC BY-NC-SA 4.0.

| Step | Paper, as far as we read | Here | Kind |
| --- | --- | --- | --- |
| Which pixel belongs to which layer | A model | Areas grow from strokes and stop at outlines | **Approximation**, strokes and outline color are **manual** |
| Order of the layers | Predicted | The order in the list of marks | **Manual** |
| Soft edges between layers | Not known | Each pixel is taken apart into outline and the color behind it | **Approximation** |
| Hidden regions | Completed by a model | A hull around the visible edge and marked discs, with colors spread from the edge | **Approximation**, 5 discs and 4 of their colors are **manual** |
| Mesh | Triangles from the alpha of each layer | The same idea. Squares of 8 pixels, cut in two | **From the paper**, the squares are ours |
| Poses | Movements of vertices, predicted | Six bones placed by eye, weights by distance | **Manual**, with the [rig of the engine](../../runtime/rig/) |
| New color, same outline | Mesh and poses stay | Checked below | **From the paper** |

The project page asks for a character from the front in an A-pose with arms clear of the body. Our arm hangs down and is half under a cloak, because the issue asks for that. It is a harder case than the one the paper aims at.

## Setup

The [courier](../../scripts/layers/courier/) has 112 x 128 pixels and five layers: legs, torso, arm, cloak, head. An agent painted them from typed shapes, with the parts that other layers hide. The two revisions are a striped cloak with the same outline, and a red one that is cut short over the arm.

- **Order.** The layers came first (`5383452`), then the splitter, tuned on the [marionette](../../demos/marionette/) and a small test picture (`30fe0af`), then marks, rig and rule (`19ea64a`). The courier was measured after that. Splitter, marks and rig did not change again.
- **Hidden.** The candidate gets the flattened picture and the marks. Its manifest names no hand-drawn layer, and a [test](../../scripts/layers/workflow.test.mjs) runs its builds without them.
- **Not blind.** One agent drew the reference, set the marks and corrected the result. It placed marks and joints on an enlarged flattened picture, but knew the drawing. It made the corrections in five passes, with measurements and reference in view. **A stranger would do worse.**
- **Rule.** After corrections: (1) at rest no pixel differs from the flattened picture by more than 8 of 255, (2) in the pose no gap and no wrong layer in front, (3) under 5% wrong pixels, (4) no tracked point off by more than 2 pixels, (5) nothing broken for a person who looks. The second edit counts as cheaper only if both revisions need fewer drawings, marks and corrected pixels than with hand-drawn layers.

| Version | |
| --- | --- |
| Splitter | `plain-layers` 1, Apache-2.0 like the engine. No dependency, no model. Its constants are at the top of [split.ts](../../scripts/layers/split.ts) |
| Pictures | Apache-2.0, made for Arcane |
| Tools | Node 24.24.0, `arcane.sheet 1` |

```sh
node scripts/layers/evaluate.mjs [folder]   # tables and pictures, about 10 s
node scripts/layers/cost.mjs                # time, memory and bytes
node --test scripts/layers/*.test.*
```

## Results

Rows: drawn by hand, split, split and corrected.

![The five layers](editable-layers/layers.png)

At rest, then in the pose that reveals the arm, over dark and light. Columns: **drawn by hand**, split with hidden parts left empty, split, split and corrected.

![Aligned crops of the first version](editable-layers/crops.png)

A pixel is *wrong* if it differs by more than 32 of 255 over either background. Each wrong pixel is a *gap* (too clear), *extra* (too solid), *fringe* (within 2 pixels of the edge of a layer) or *inside*. The hand-drawn character has 5,058 visible pixels in the pose, and 5,187 with the cut cloak. *Exact joints* repeats the count with the joints of the reference, which shows the layers without the errors of the rig.

| Revision | Layers | Differ at rest | Wrong in the pose | Gaps | Extra | Fringe | Inside | Wrong layer in front | Wrong with exact joints |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| First | hidden parts left empty | 14 | 619 (12.2%) | 365 | 66 | 107 | 81 | 55 | 418 |
| | split | 41 | 600 (11.9%) | 123 | 162 | 164 | 151 | 74 | 272 |
| | split, corrected | 15 | 466 (9.2%) | 134 | 102 | 115 | 115 | 23 | **119 (2.4%)** |
| Striped | cloak painted over | 18 | 471 (9.3%) | 134 | 102 | 115 | 120 | 23 | 119 |
| | new picture split again | 41 | 604 (11.9%) | 123 | 161 | 164 | 156 | 73 | 270 |
| Cut | cloak drawn again | 280 | 678 (13.1%) | 149 | 137 | 192 | 200 | 21 | 285 |
| | split again, old marks | 48 | 1,035 (20.0%) | 165 | 396 | 266 | 208 | 440 | 766 |
| | split again, 3 new strokes | 39 | 669 (12.9%) | 147 | 154 | 202 | 166 | 246 | 297 |

**It fails points 1 to 4.** With exact joints the corrected layers pass 3 and 4, and still fail 1 and 2 with 15 pixels at rest, 15 pixels of gaps and 24 with the wrong layer in front. To the agent who looked, the corrected character reads as whole. The lower line of the sleeve is rough, and the skirt has a jagged corner.

**Most of the error comes from two joints that the cloak hides.** Shoulder and elbow were guessed 2.2 pixels off, and the hand drifts by 2.1. The other tracked points stay within 0.2. Even the hand-drawn layers have 6.2% wrong pixels when the arm is attached one pixel off. So the limit of 5% was stricter than intended. We did not move it, and the verdict does not hang on it.

**Filling matters, and a plain fill is not enough.** Without it the upper arm is missing. With it, both legs became one block, the sleeve lost its shading, and outlines of one layer stick to another as small spikes. Corrections by hand: legs 307 pixels, torso 176, arm 375, cloak 55, head 10. The five drawn layers have 7,033 visible pixels. Pixels are not minutes, and a stroke moves many.

The order of the layers is set by hand, so it cannot be wrong as a whole. The count shows single pixels that went to the wrong layer or lie outside its shape.

## The two revisions

Columns: drawn by hand, only the cloak changed, new picture split again. First at rest, then in the pose. The upper half is the striped cloak, the lower half the cut one.

![Both revisions](editable-layers/revisions.png)

In both cases the artist changes one line of the manifest:

```diff
-        { "cell": 3, "file": "fixes/cloak.png", "replaces": "42c64a67e00f" },
+        { "cell": 3, "file": "revisions/cloak-striped.png", "replaces": "42c64a67e00f" },
```

| | Striped | Cut |
| --- | --- | --- |
| Pixels of legs, torso, arm, head | same bytes | same bytes |
| Correction of the arm | same bytes | same bytes |
| Sheet, its name in the module and the record | new | new |
| Mesh and weights of the cloak | **reused** | **made again**, 63 to 68 vertices |
| Other four meshes | reused | reused |
| Poses on bones | reused | **reused**. Vertices at the same place move as before |
| Movements of single vertices, as the paper stores poses | still fit | **refused**, because they belong to another mesh |
| Pixels that differ from the artist's picture at rest | 18 | **280**. The shorter cloak uncovers parts that the splitter made up |

- **Color never touches a mesh.** An outline does when it enters or leaves a square of 8 pixels. Smaller changes keep the mesh.
- **Making a mesh is quick, so nothing is gained by keeping it.** What can be lost is work that was done on single vertices. The hash of the geometry protects that: old movements stop with an error and never land on wrong vertices.
- **Bones are the better place for poses.** They outlive a new outline.
- **A smaller garment makes old guesses visible.** Hand-drawn layers do not have this problem. After such an edit, look at every layer behind the garment.

If the artist instead repaints the flattened picture, all layers are made again. For the striped cloak legs, torso and arm came out with the same bytes, so their corrections stay, and the build asks about cloak and head. For the cut cloak it asks about legs, torso, arm and cloak. No correction is dropped or used in silence. This is the `replaces` check of the [asset build](../../templates/default/docs/assets.md).

## Cost

Intel Xeon at 2.10 GHz, 2 cores, no GPU, Node 24.24.0. Median of 15 runs, each in a new process, lowest to highest in brackets. **Other jobs kept the machine at a load of about 8**, so differences between builds are noise. An earlier run gave up to three times these values.

| | Split, ms | Drawn in layers, ms | Peak memory in MB |
| --- | ---: | ---: | ---: |
| Split the picture, once | 1,337 (999 to 2,016) | none | 105 |
| Build from nothing with cached layers | 858 (768 to 1,124) | 635 (412 to 900) | 97 |
| Nothing changed | 872 (749 to 1,104) | 690 (538 to 992) | 97 |
| Striped cloak | 756 (579 to 1,229) | 632 (552 to 693) | 97 to 98 |
| Cut cloak | 592 (471 to 683) | 594 (541 to 781) | 97 to 98 |

| Bytes: first, striped, cut | Split | Drawn in layers |
| --- | ---: | ---: |
| Sheet | 8,821, 9,173, 8,939 | 10,677, 11,052, 10,799 |
| Meshes as JSON | 17,787, 17,787, 18,017 | 18,106, 18,106, 18,336 |
| Cached layers and corrections, not shipped | 20,177 | 0 |

The drawn layers are larger because their hidden parts have shading.

**Human time was not measured**, for drawing, marking or correcting. Nobody timed it, so there is no figure.

The splitter runs only with `--generate`. The tests build with the splitter locked, from cached layers and without a network. A missing cached file stops the build.

## Limits

- One character, one style with dark outlines, one pose, two revisions, and one agent for everything. No other person has looked.
- Without outlines this splitter would have little to hold on to. A painted illustration was not tested.
- The pictures come from a [small painter](../../scripts/layers/painter.ts) in Node. A test checks that the engine gets the same vertices in the same order. **The character was not drawn in a window**, because the engine binary at hand was older than the meshes.
- The pose was looked at as a still picture, not in motion.
- The count of wrong layers in front was replaced after the first measurement. The first version could only ever give 0, which its own test showed. The verdict was the same before and after.
- The frame grew by 16 pixels at the right for the counts, because the hand left the picture.
