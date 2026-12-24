# Playing in a Browser

`node scripts/build-browser.mjs` turns a game into static files. The game's TypeScript stays the same. It runs from a checkout of the engine, with Node 24.

```sh
node scripts/build-browser.mjs demos/two-storey-ruin/hunt-visual.ts --out dist/hunt --title "The Hunt"
```

Put the folder on any web server, under any path. Players need a browser with WebGPU and an `https` address (`localhost` works too). Otherwise the page says so.

| Option | |
| --- | --- |
| `--out <folder>` | Where to put it. An old build there is replaced. A folder with other files is refused |
| `--title <text>` | The title of the page |
| `--include <path>` | A file or folder that the game loads after its first two seconds, relative to the entry. Repeat it for more |
| `--allow <feature>` | Build although a browser cannot show this feature |
| `--debug` | Keep the agent protocol, for tests. Do not publish this: anyone can change the game with it |

## What it does

1. It plays the first 120 frames on the [headless host](architecture.md#hosts-runtimehost), without keys. This finds the modules, the images, sounds and texts that the game loads, and the features that it uses.
2. It stops if a browser cannot show one of them.
3. It removes the types from each module, with Node's own `stripTypeScriptTypes`, and points the imports to the files of the build. There is no bundler and no minifier.
4. It adds the shaders and the font of the native renderer.

The folder `build-<hash>` is named after its contents, so a browser never mixes two builds.

**It cannot see what comes later.** A feature that is first used after two seconds, or after a key, is not found. The page then says in the console what it leaves out, and a file that is missing is an error there with the `--include` that adds it.

## What works

| | In a browser | Differences to the native window |
| --- | --- | --- |
| Sprites, atlases, tilemaps, text, shapes | WebGPU, with the same WGSL | Pixels at slanted and curved edges |
| Custom shaders, blend modes, `depth` | The same | Sprites are sorted by depth, so many textures make more draw calls |
| Ambient and point lights | The same | |
| Keyboard | DOM events | The name of a key without Shift is known for US symbols and digits only |
| Mouse | DOM events | |
| Touch | All fingers. A tap is also a click, so a game for the mouse can be tapped | A window gives no clicks for touches |
| Sound | Web Audio | It starts with the first click, touch or key, as browsers demand. Short sounds before that are lost, often with that of the first key itself. Loops wait. Panning works, which the native player ignores. How loud distant sounds are was not compared |
| Saves | `localStorage`, apart for each path on a site | A browser can delete them, and holds about 5 MB for a site |
| Images | Decoded by the browser | They appear when they have arrived. Nothing waits for them |

A page knows when the game runs: the first frame leaves the [performance mark](https://developer.mozilla.org/docs/Web/API/Performance/mark) `arcane:first-frame`.

## What does not work

| Feature | What the player gets | The build says |
| --- | --- | --- |
| Rigid body physics | Nothing: the game does not start | An error. `--allow` does not help |
| `withMask()` | The masked draws, whole | `masks` |
| `createMaterial()` | The sprites without relief and glow | `materials` |
| `drawMesh()` | Nothing, so characters with bones do not show | `meshes` |
| Post-processing effects | The picture without them | `effects` |
| Render targets | Nothing where they would be shown | `render targets` |
| SDF shapes | Nothing | `sdf` |
| Global illumination, directional and spot lights | Ambient and point lights only | `gi` |
| `lightSpace()` | Its sprites as without it: evenly bright, unless the game also sets ambient light | `space light` |
| Gamepads | No input | Nothing. The console says so when one is connected |
| Text input on a phone | No keyboard opens | Nothing |
| Reverb | None, as in the native player | Nothing |
| Hot reload, inspector, MCP server | Not there | Nothing |

A kind of draw, asset or sound command that this host has never heard of is named and left out. So a new feature of the engine cannot disappear without a word.

Of the 32 visual demos, 23 build as they are. `asteroids`, `lighting-showcase`, the gatehouse and the four SDF demos need `--allow`, `encounter-visual` needs `--debug` because it compares rules with agent tools, and `physics-playground` cannot be built.

## Rules that give the same everywhere

A recording from Node or `arcane test` plays the same in a browser, tick by tick, as long as rules keep to [the numbers that are exact](simulation.md#numbers). In a browser most functions of `Math` have other last digits than in Node.

## What was checked

`node scripts/check-browser.mjs` builds games, serves them under a path and plays them. It wins the hunt by taps in the public build and compares the save with that of Node. It checks keys, fingers, the window size, an image, sound after the first key, a save over a reload and the messages. It replays 21 whole games of 4,598 ticks from Node. `--native` compares a scene with every supported draw with the native window: 577 of 480,000 pixels differ by more than 8 of 255, all at edges of glyphs and shapes.

**Tested only in** Chromium 159.0.8154.112 on Linux, without a screen and with software rendering (SwiftShader). **Not tested:** Firefox, Safari, Edge, phones, other systems, real GPUs, real touch screens and whether the sound can be heard. The software renderer needs `--enable-unsafe-webgpu` and three more flags. Without them this Chromium finds no graphics device, which is how the message for players was checked.

| Public build | Files | Size | Sent with gzip |
| --- | ---: | ---: | ---: |
| Hunt | 126 | 875 KB | 253 KB |
| Breakout | 109 | 794 KB | 225 KB |
| Sprite demo, with an image and a sound | 88 | 680 KB | 211 KB |

More than a small game needs, because comments and all modules behind the barrel files are in it.

`node scripts/check-browser.mjs --timings` gave these on 2 shared virtual cores with other work running (load 7 to 8). The first frame came 1.3 to 3.2 seconds after opening the page, with an empty cache and from the same computer. Frames were 67 to 125 ms apart (median), of which 1 to 4 ms were script. The rest is drawing 800 by 600 pixels on the CPU. **These times say nothing about real hardware.**

## How it is built

`runtime/browser/` implements the [`Host`](architecture.md#hosts-runtimehost) interface. `start.ts` waits for the GPU, makes the host, and only then loads the game. [ADR-030](technical-decisions.md#adr-030-a-typescript-host-on-webgpu-for-browsers) has the alternatives.
