# Demos of techniques from papers

Two prototypes for [the study](../../docs/audits/2d-techniques.md) of [#178](https://github.com/jsvd/arcane/issues/178). They are outside the engine, and nothing in `runtime/` or `demos/` imports them.

```sh
node runtime/browser/build.mjs scripts/papers/mist/index.ts --out dist/mist --title "Mist in the gatehouse"
node runtime/browser/build.mjs scripts/papers/lag/index.ts --out dist/lag --title "Weight for a marionette"
python3 -m http.server 8000 --directory dist/mist    # then open http://localhost:8000
node scripts/papers/mist/check.mjs [folder]          # Linux only, about 7 minutes on two busy cores
node scripts/papers/lag/check.mjs [folder]           # half a minute
node --test scripts/papers/lag/lag.test.ts
```

A phone needs an `https` address or a cable, as for [the light benchmark](../../docs/audits/lighting-elevation.md#timing-a-real-graphics-chip).

## Mist that makes way

**The engine has it since [#203](https://github.com/jsvd/arcane/issues/203)**, as [`drawMist()`](../../docs/spatial.md#mist). This demo stays as it was timed.

Drag or use the arrow keys to walk. The room, its figures and lights are drawn by the engine. The [mist](mist/mist.ts) is laid over the finished picture.

- **How.** A grid of 120 by 120 cells on the floor holds the speed of the air and the mist. Bodies push it, walls stop it, and 16 rounds spread the pressure. The picture looks through up to 18 slices of mist for each dot, two pixels of the art wide, with the lamps and boxes of `lightSpace()`.
- **It is not Leapfrog Flow Maps.** The solver is the older idea of [Stam](https://www.research.autodesk.com/publications/real-time-fluid-dynamics-for-games/), written from memory. One thing is like flow maps: air remembers for up to 5 seconds where it came from, so the pattern stays sharp on a coarse grid. No code was copied.
- **Chosen for the look.** Whoever walks removes mist, and new mist fills the trail in about 5 seconds. Mist in front of a figure is half as thick, because a game has to show its figures.
- **Smooth or pixel art.** At first the mist had 7 slices and few steps of opacity with a pattern between them, like the figures. On a phone, where a dot covers 8 by 8 pixels of the screen, the maintainer found it "very pixelated". Now it is smooth between the dots, and the button "Pixel art" shows the first look.
- **"Ignores you"** is the same mist, light and hiding, drifting over the room. So the switch shows only what the moving air adds.

| Work for a frame | |
| --- | --- |
| Moving the air | 19 compute passes over 14,400 cells |
| Drawing | One pass over 162 x 110 dots, whatever the screen. Up to 18 slices with 2 lamps against 14 boxes, and 7 as pixel art |
| Memory | 0.9 MB |

**Cost.** On the iPhone of the maintainer "Time it" said **0.10 ms to move the air and 0.16 ms to draw the mist**, on 25 December 2026. The check counts processor time of software rendering, where only proportions mean something: four times the cells cost 3.9 times as much, twice the rounds 1.7 times, because three passes stay the same, and four times the dots 3.6 times. By hand, with the 7 slices of pixel art, on a simulated screen of 390 x 844 at three pixels each, a frame took 677 ms without mist, 708 with mist that ignores everybody and 757 with mist that makes way. All three include one copy over the whole screen that only the demo needs. **An estimate for a phone:** a pixel paid 0.053 ns for one test of one box on [the iPhone that was timed](../../docs/audits/lighting-elevation.md#the-first-device-an-iphone). Here at most 9 million tests are made, 3.5 million as pixel art, so about 0.5 ms. That leaves out the noise and all of the moving air. The lit room below costs more than that, whatever the mist does. "Time it" on the page times the chip of the device, with the slope of the [light benchmark](../lighting/benchmark/browser-meter.ts).

**It reacts, in numbers.** 1 is full mist. Right behind someone who walks there is 0.16, and 0.81 after 8 more seconds. Behind a body that is told not to push it stays 1.00. A gust behind the low wall has 4% of the speed that it has in the open.

**The engine would need more:** a grid that follows the camera, one for each floor, rest when nobody is near, and a place in the order of drawing. The demo is told which figures and blocks hide the mist.

## Stretch and lag

Arrow keys walk, Space jumps, H is a hit, A strikes and T switches. It uses only the public runtime, so it should run in a native window too. That was not tried.

- **How.** The speed of each joint pushes a small swing that falls to a tenth in a third of a second. Joints further out follow later. The swings move the vertices after `deformMesh()`. The figure gets longer while it falls and shorter when it lands.
- **Every formula is ours.** Of [Dynamic Skinning](https://arxiv.org/abs/2610.40976) we know what a search result said.
- **An author sets** two numbers for each of eight bones, and two for the whole figure. They were chosen by eye.
- **Cost.** A figure of 244 vertices took 0.15 ms of script in Node on a busy processor, and 0.28 ms with the lag. An earlier run gave 0.09 and 0.21.
- **Exact.** It uses only [numbers that are the same everywhere](../../docs/simulation.md#numbers), except for the corners of the sword. No parity check has run on it. Hits have to use the bones and not the picture.

## Limits

One agent made both and looked at still pictures. Tried only in Chromium 159 with software rendering. The touches were simulated.
