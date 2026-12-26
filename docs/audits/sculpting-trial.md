# A fresh agent makes a figure and three things

For [#238](https://github.com/jsvd/arcane/issues/238), 26 December 2026. One run, so it shows that it can be done, and not how often.

An agent that had never seen the engine got a new project, the [guide for sculpting](../../templates/default/docs/sculpting.md) somewhere in it, and this task: invent a figure that walks, and three things of the same world, one of which gives light, and show them in a small scene. It should not be a cat. It worked alone, without network and without a screen. Model: Claude Sonnet 5.6.

![A night garden: a gardener with leaves on his head between a glowing flower, a straw hive and a barrow of turnips](sculpting/scene.png)

| | |
| --- | --- |
| Time | 4 minutes 23 seconds, with 21 seconds of painting |
| Tokens | 150,000, with all that it read |
| Pictures | 72 frames of the figure in eight directions, three things with normal maps, four floor tiles |
| Painted again | The figure 3 times, for its face and leaves. The things 4 times: turnips, a wheel, the door of the hive |
| Checks | `arcane check` and its own 3 tests passed |

**Judged by the agent that led the work, and not yet by the maintainer:** all pictures belong together, the figure is somebody, and the lamp lights the things on the right side. Its arms are stiff in the side view, and the floor repeats. The walk was only seen as [single pictures](sculpting/page.png).

**What the guide did not say**, and says now: in which order `moved` turns a thing, how the arrow keys fit the eight directions of a slanted view, how to draw a shadow and floor tiles, what is in front of what, and that a glow map works with painted light too. It had found all of that by itself, in the declarations or by trying.
