# Playing in a Browser

`arcane web` turns a game into static files. The game's TypeScript stays the same. It needs Node 24. In a checkout of the engine, `node runtime/browser/build.mjs` does the same without `arcane`.

```sh
arcane web                               # in a project: builds src/visual.ts into dist/web
node runtime/browser/build.mjs demos/two-storey-ruin/hunt-visual.ts --out dist/hunt --title "The Hunt"
```

`node scripts/build-pages.mjs` builds six demos and a page that lists them, for [GitHub Pages](publishing-guide.md#playable-demos).

Put the folder on any web server, under any path. Players need a browser with WebGPU, such as Chrome, Edge, or Safari from macOS 26 and iOS 26, and an `https` address (`localhost` works too). Otherwise the page says so.

**To play it here as a phone does**, with fingers, a notch and pictures, use [`runtime/browser/play.mjs`](../templates/default/docs/testing.md#play-the-page).

**To look at it yourself**, serve the folder, for example with `python3 -m http.server 8000 -d dist/web`, and open `http://localhost:8000`. On a computer without a graphics card, Chromium draws on the CPU with these flags, also with `--headless=new`:

```
--enable-unsafe-webgpu --enable-features=Vulkan --use-vulkan=swiftshader --use-angle=swiftshader
```

Leave none of them out. `--use-webgpu-adapter=swiftshader` in their place loses the device after the first frame. Let the tool that drives the browser wait until the game has drawn, for `performance.getEntriesByName("arcane:first-frame").length`: Chromium's own `--screenshot` comes too early.

| Option | |
| --- | --- |
| `--out <folder>` | Where to put it. An old build there is replaced. A folder with other files is refused |
| `--title <text>` | The title of the page |
| `--icon <file.png>` | A square picture for the [home screen](#on-the-home-screen) of a phone |
| `--words <file.json>` | What the page itself says, [in other languages](#in-other-languages) |
| `--include <path>` | A file or folder that the game loads after its first two seconds, relative to the entry. Repeat it for more |
| `--allow <feature>` | Build although a browser cannot show this feature |
| `--one-script` | [Few files with fixed names](#a-host-that-takes-few-files) |
| `--debug` | Keep the agent protocol, for tests, and take [start options](../templates/default/docs/testing.md#start-at-a-level) from the address, such as `?level=3`. Do not publish this: anyone can change the game with it |

## What it does

1. It plays the first 120 frames on the [headless host](architecture.md#hosts-runtimehost), without keys. This finds the modules, the images, sounds and texts that the game loads, and the features that it uses.
2. It stops if a browser cannot show one of them, or if a file is outside the project. The project is the nearest folder with a `package.json`, so `../assets/hero.png` is fine.
3. It removes the types from each module, with Node's own `stripTypeScriptTypes`, and points the imports to the files of the build. There is no bundler and no minifier.

The folder `build-<hash>` is named after its contents, so a browser never mixes two builds.

### A host that takes few files

A build has more than 100 small modules. Some hosts take only so many files, or want an update to send only what changed. For those:

```sh
arcane web --one-script                  # index.html, main.js, manifest.json and files/
```

All modules are joined in `main.js`, and every build has the same file names. The pictures and sounds in `files/` keep theirs too, so after a change of the code only `main.js` is new.

- **The game runs in the same way.** Imports keep their current value, modules that import each other work, and each runs once. A function that was imported and uses `this` gets an object there, and not `undefined`.
- **A browser may keep an old `main.js`**, if the host lets it. Without this option, the changing folder name prevents that, so use this only where you need it.
- **It is not smaller.** Nothing is left out or shortened.
- **Not with `import.meta`** in a module of the game. The build says so.

**It cannot see what comes later.** A feature that is first used after two seconds, or after a key, is not found. The page then says in the console what it leaves out, and a file that is missing is an error there with the `--include` that adds it.

## What works

| | In a browser | Differences to the native window |
| --- | --- | --- |
| Sprites, atlases, tilemaps, text, shapes | WebGPU, with the same WGSL | Pixels at slanted and curved edges |
| Custom shaders, blend modes, `depth` | The same | |
| Masks, materials, meshes, render targets | The same | |
| Post-processing effects | The same | |
| SDF shapes | The same | |
| Lights, [light for stacked floors](spatial.md#light), [mist](spatial.md#mist) and global illumination | The same | |
| Keyboard | DOM events | The name of a key without Shift is known for US symbols and digits only |
| Mouse | DOM events | |
| Touch | All fingers. A tap is also a click, so a game for the mouse can be tapped. [Buttons](#phones) for the rest | A window gives no clicks for touches, and shows no buttons |
| Gamepads | The first one, if the browser knows its layout | Sticks are not cleaned near the middle. Otherwise [the same](#gamepads) |
| Sound | Web Audio | It starts with the first click, touch or key, as browsers demand. Short sounds before that are lost, often with that of the first key itself. Loops wait. **An iPhone in silent mode plays none of it**, as for other sound from pages. Volume, sides, filter and echo are computed as in a window |
| Saves | `localStorage`, apart for each path on a site | A browser can delete them, and holds about 5 MB for a site |
| Images | Decoded by the browser | They appear when they have arrived. Nothing waits for them |

A page knows when the game runs: the first frame leaves the [performance mark](https://developer.mozilla.org/docs/Web/API/Performance/mark) `arcane:first-frame`.

### Phones

A game says which of its actions need a button. The page shows them where the screen is touched, below the picture when the phone is upright and beside it when it lies on its side. They never cover the picture. Nothing else of the game changes, because a button presses the key of its action. A frame, an agent and a recording cannot tell the two apart.

```ts
const input = createInputMap({ left: ["ArrowLeft"], right: ["ArrowRight"], jump: ["Space", "GamepadA"] });
setTouchControls(input, { directions: { left: "left", right: "right" }, buttons: { jump: "Jump" } });
setMinViewport(480, 320);   // optional
setMaxPixelRatio(1);        // optional, for games that are too slow otherwise
```

- Each button is at least 48 pixels large. Several fingers can hold several of them.
- A button is released when the finger slides off it, and when the page loses focus. On the cross for directions a finger can slide from one to the other. It holds one direction at a time, unless the game sets `diagonals`.
- `setTouchControls()` can be called again, for example for another text, or in every frame. `lit: ["jump"]` lights a button up.
- `stick: "left"` in place of `directions` shows a stick that can be pushed gently. For the game it is the stick of a gamepad. [How](../templates/default/docs/input.md#a-stick).
- `isTouchDevice()` tells the game when the page shows them, on a phone from the start.
- **The whole picture fits.** Every game gets room for at least 800 by 600 pixels of its own, the size of a new native window. On a smaller screen everything is drawn smaller, as sharp as the screen allows, and the mouse and fingers are counted in the units of the game. `setMinViewport()` changes the least size. A game that lays itself out for any size can set 0.
- **Fewer pixels.** A phone has many more pixels than the game. On an iPhone it is 1.6 along each side with the usual 800 by 600, so it draws 2.6 times as many. `setMaxPixelRatio(1)` draws as many as the game has, and the browser makes the picture larger. Light, effects and everything else cost that much less, and edges and text get softer. It can change at any time, for example with a setting for the light. Nothing changes on a screen that has no more pixels than the game, or in a native window.
- The page keeps out of the notch and the corners, and follows the address bar when it comes and goes. What is left around the picture has the color of `setBackgroundColor()`.

A game that is played with taps, or not on phones, needs none of this.

### In other languages

The page says a few things by itself, such as that the browser has no WebGPU. They are in English. `--words words.json` adds other languages, here Portuguese:

```json
{
  "pt": {
    "noScript": "Este jogo precisa de JavaScript.",
    "notSecure": "Este jogo precisa de WebGPU, que os browsers só oferecem em páginas https.",
    "noWebGPU": "Este jogo precisa de WebGPU, que este browser não tem. O Chrome e o Edge têm, e o Safari também, a partir do macOS 26 e do iOS 26.",
    "noAnswer": "O browser ainda não disse se tem uma placa gráfica, de que este jogo precisa. Pode não ter nenhuma.",
    "noDevice": "Este jogo precisa de WebGPU, e este browser não encontrou nenhuma placa gráfica para ele.",
    "deviceLost": "Perdeu-se a ligação à placa gráfica. Recarrega a página para continuar.",
    "stopped": "O jogo parou.",
    "controls": "Comandos"
  }
}
```

- **Which language:** the first one that the browser asks for and that there are words for. `pt-BR` takes `pt`, if that is all there is. Otherwise English.
- **When the player chooses in the game**, set the language of the page too, and later messages follow. After a reload the page asks the browser again, until the game has set it. A native window has no page:

  ```ts
  const page = (globalThis as { document?: { documentElement: { lang: string } } }).document;
  if (page) page.documentElement.lang = "pt";
  ```
- **`noScript`** is shown in all languages, one below the other, because only a script could choose.
- **All texts have to be there.** The build stops and names those that are missing. An entry for `en` takes the place of the English texts.
- `controls` is what a screen reader calls the buttons on the screen.
- `deviceLost` and `stopped` are followed by what the browser or the engine said about the cause, which stays in English.

### On the home screen

A player can put a game on the home screen of a phone, where it opens without the bars of the browser. Every build has a name for that from `--title`. `--icon art/icon.png` adds the picture: a square PNG of any size, from which the build makes those that phones want. A small one is enlarged in whole pixels, so pixel art stays sharp. Holes get the color of `setBackgroundColor()`.

- On an iPhone: Share, then *Add to Home Screen*. On Android the browser offers it in its menu.
- The game still comes from the server each time, so without a network it does not start.
- An iPhone is said to keep the saves of a game on the home screen apart from those in Safari.

**Checked** in Chromium, which finds nothing against installing it. **Not checked** on a phone.

### Gamepads

Names, the triggers' points of 0.75 and 0.65, and the first gamepad of several are those of the native window. The values follow the [input guide](../templates/default/docs/input.md): a stick is **negative upwards**, and triggers have an axis. The native window gives the same, according to the source of its library. Neither was tried with a real gamepad. A browser is asked once for each frame, so a press that begins and ends between two frames is not seen.

## What does not work

| Feature | What the player gets | The build says |
| --- | --- | --- |
| Gamepads whose layout the browser does not know | Its name, and no input | Nothing. The console says so when one is connected |
| Rumble | None, as in the native window | Nothing |
| Text input on a phone | No keyboard opens | Nothing |
| Reverb | None, as in the native player | Nothing |
| Hot reload, inspector, MCP server | Not there | Nothing |

A kind of draw, light, effect, asset or sound command that this host has never heard of is named and left out, and the build stops at it. `--allow` with that name builds anyway. So a new feature of the engine cannot disappear without a word.

Of the 37 demos that open a window, 36 build as they are. `demos/roguelike/encounter-visual.ts` needs `--debug`, because it compares rules with agent tools. `node scripts/check-browser.mjs --demos` compares this with the build of each.

## Rules that give the same everywhere

A recording from Node or `arcane test` plays the same in a browser, tick by tick, as long as rules keep to [the numbers that are exact](simulation.md#numbers). In a browser most functions of `Math` have other last digits than in Node.

## What was checked

`node scripts/check-browser.mjs` builds games, serves them under a path and plays them. It wins the hunt by taps in the public build and compares the save with that of Node. It taps The Museum Cat into its first room and walks a few steps. It builds a new project with nothing but its own files. It checks keys, fingers, buttons on the screen, a gamepad that a script pretends to be, the window size, an image, the edges of shapes, sound after the first key, a save over a reload and the messages, also that of a browser that never says whether it has a graphics device. It replays 29 whole games of 5,079 ticks from Node.

`node scripts/check-two-storey.mjs --browser` plays the [gatehouse](../demos/two-storey-encounter/README.md) to each of its ends, once with keys and once on a screen of 390 by 844 pixels with the buttons alone. Every turn is the same as in Node.

`--demos` builds every visual demo, plays up to 20 frames of it and looks for errors, not at the picture.

`--native` draws [one scene for each feature](../scripts/browser/scenes) in the browser and in the native window. At most 0.2% of the 480,000 pixels may differ by more than 8 of 255 in a channel. `ARCANE_PICTURES=<folder>` keeps the pictures.

| Scene | Pixels that differ | With a fault put in on purpose |
| --- | ---: | ---: |
| `basics`: sprites, depth, blend modes, text, shapes, a custom shader | 680 | |
| `masks` | 479 | 145,594, if masks limit nothing |
| `materials` | 9 | 49,273, without the normal map |
| `meshes` | 482 | 73,481, if they stay at rest |
| `targets` | 361 | 122,944, with the camera of the window |
| `effects`, all four in a row | 45 | 221,177, without the parameters of the game |
| `sdf`, with each fill | 135 | 6,609, without rotation |
| `gi`, with a box lit in space | 18 | 411,551, without its light |
| `space-light`: light for stacked floors | 0 | 28,709, if nothing stops the light |
| `mist`, with somebody who walks through it, 36 steps after it began | 36 to 70 | 20,053, if no sprite hides it |
| `shapes`: their edges, alone, in a mask and in a render target | 401 | 4,958, if the page takes one sample for each pixel |

The gatehouse is compared too, without its light and with both kinds. Only the building counts there, because the texts of its HUD have more edges than the tolerance allows. 59 of 288,000 pixels differ in each.

What differs lies at edges of glyphs, circles and turned sprites. Two drivers draw these scenes, SwiftShader and lavapipe, both on the CPU. On macOS and Windows, where [the window uses Metal and DirectX 12](audits/engine-guarantees.md#macos-and-windows), at most 412 pixels of a scene differed.

**Checks run only in** Chromium 159.0.8154.112 on Linux, without a screen and with software rendering (SwiftShader). **Tried by the maintainer** on 25 December 2026: the Gatehouse and the Museum Cat on an iPhone in the Claude app (WebKit), with fingers and sound, and [the page with all demos](https://jsvd.github.io/arcane/) in Chrome on a Mac with an M1 Max. Safari on macOS 15 has no WebGPU, and the page says so. **Not tested:** Firefox, Safari on macOS 26, Edge, Android, Windows and **real gamepads**. The software renderer needs `--enable-unsafe-webgpu` and three more flags. Without them this Chromium finds no graphics device, which is how the message for players was checked.

| Public build | Files | Size | Sent with gzip |
| --- | ---: | ---: | ---: |
| Hunt | 135 | 1020 KB | 295 KB |
| Breakout | 124 | 966 KB | 275 KB |
| Sprite demo, with an image and a sound | 97 | 808 KB | 250 KB |
| New project | 111 | 819 KB | 231 KB |

More than a small game needs, because comments, all shaders and all modules behind the barrel files are in it.

`node scripts/check-browser.mjs --timings` gave these on 2 shared virtual cores with other work running (load 4 to 5). The first frame came 0.6 to 1.5 seconds after opening the page, with an empty cache and from the same computer. Frames were 50 to 83 ms apart (median), of which 1 to 4 ms were script. The rest is drawing 800 by 600 pixels on the CPU, where light is slow: the gatehouse took 100 ms for a frame without its light, 550 ms with `floors` and 930 ms with `rays`, and global illumination takes seconds. **These times say nothing about real hardware.**

## How it is built

`runtime/browser/` implements the [`Host`](architecture.md#hosts-runtimehost) interface. `start.ts` waits for the GPU, makes the host, and only then loads the game. `plan.ts` decides the order of the draws and the masks, as the native renderer does, and `renderer.ts` sends them to the GPU. [ADR-030](technical-decisions.md#adr-030-a-typescript-host-on-webgpu-for-browsers) and [ADR-032](technical-decisions.md#adr-032-the-browser-follows-the-native-renderer) have the alternatives.

**After a change to the native renderer:** `native.ts` is a copy of its shaders and its font. Write it again with `node scripts/generate-native.mjs`. A test fails while it is old. A change of what a shader reads needs the same change in `runtime/browser/`, and `--native` shows whether both still agree.
