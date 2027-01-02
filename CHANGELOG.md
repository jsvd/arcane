# Changelog

All notable changes to Arcane are documented here.

## [Unreleased]

## [0.33.0] - 2027-01-02

**Less memory and less work for each picture, above all in a browser.** Nothing has to change in a game for 0.32.0. Lines look a little smoother, so a test that compares pictures may see that. `arcane upgrade` moves a game over.

### Added

- **Give sounds back** — `unloadSound(id)` frees a sound and stops what plays of it, and `unloadSounds(set)` all sounds of a set from `loadSounds()`. Before, every sound stayed until the game ended, and a browser keeps sounds decoded: a minute of stereo takes 23 MB, however small its file is. A game with music for each region can free that of the last one. See [Audio](templates/default/docs/audio.md#giving-memory-back)

### Changed

- **Lines take much less work to draw** — a rectangle each, and no layer with four samples per pixel, as circles since 0.32.0. A stage of a real game takes 2 render passes for a picture in place of 4.7. Edges of lines are smoother, and lines thinner than a pixel no longer flicker. Lines that touch, such as the pieces of a curve, and lines among triangles are drawn as before, so that no seam shows. See [ADR-042](docs/technical-decisions.md#adr-042-lines-need-no-layer-unless-they-touch)
- **The layer of shapes takes less memory** — it is only as large as the shapes need, and gets smaller again when they no longer do. Before, one triangle took 59 MB on a phone until the game ended

## [0.32.0] - 2026-12-30

**Circles and ellipses take much less work to draw, on phones above all.** Nothing has to change in a game for 0.31.0, unless one of its tests looks at the triangles of a circle. [That is explained](docs/upgrading.md#from-031). `arcane upgrade` moves a game over.

### Changed

- **Circles and ellipses take a rectangle each**, in place of 64 triangles or more, and no picture of the screen with four samples. On an iPhone, a scene with 200 of them takes 0.9 ms in place of 2.1. Their edges are smoother, and dots smaller than a pixel no longer flicker. This holds for those that are drawn without other shapes in between: a line or polygon in the same layer keeps them as they were. See [ADR-041](docs/technical-decisions.md#adr-041-ellipses-alone-need-no-layer)
- **What a test sees of a circle** — `drawCircle()` and `drawEllipse()` are one shape of a recorded frame, with the `type` `"ellipse"`, its middle in `points` and its `radii`. Before, they were 64 or more of the type `"triangle"`

## [0.31.0] - 2026-12-30

**Large games take less work in a browser, less than half the script time for each picture in the one that was measured. Games whose rules are plain functions run the same on every screen.** In a game for 0.30.0 nothing has to change, except in two rare cases: a shader that has a function with a name of the engine, and a test that looks at the colors of drawn sprites. [Both are explained](docs/upgrading.md#from-030). `arcane upgrade` moves a game over.

| New | |
| --- | --- |
| [A ticker for plain functions](templates/default/docs/simulation.md#rules-in-plain-functions) | Rules at a fixed rate, drawn smoothly at 120 pictures a second |
| [`random_at()` in shaders](templates/default/docs/shaders.md#chance-in-a-shader) | Chance that is the same on every graphics card |
| [A shader on a frame sheet](templates/default/docs/animation.md#a-shader-for-a-large-figure) | Cracks, light or water on a large drawn figure |
| [`arcane web --words`](docs/browser.md#in-other-languages) | What the page itself says, in other languages |
| Plain colors share one texture | Colors that fade no longer fill the memory, and boxes share a draw call |

### Added

- **A shader of your own on a frame sheet** — `drawSheetFrame(hero, "walk", 0, { x, y, shaderId })`. The shader gets the color of the figure from `sheet_color(in.tex_coords)`, so it can draw cracks, light or water exactly where the figure is. Every custom shader has this function, so one of yours cannot have the same name. `flipY` turns a figure upside down around its pivot, also in `placeSheetPoint()`. See [Animation](templates/default/docs/animation.md#a-shader-for-a-large-figure)
- **A ticker for rules without `defineGame`** — `createTicker({ tickRate: 60, actions: ["jump"] })`. Before, only a game made with `defineGame` had one, and others wrote their own loop. See [Rules in plain functions](templates/default/docs/simulation.md#rules-in-plain-functions)
- **`mixPlaces()`** — where the things of a list are between two ticks, found by their `id`, for screens with more than 60 pictures a second. Who is new or went to another place does not slide. The guide says now [what belongs to a tick](templates/default/docs/simulation.md#what-belongs-to-a-tick) and what to a picture, so that a camera is not twice as quick at 120
- **`random_at(cell)` in every custom shader** — two numbers from 0 up to 1, for mist, cracks, lit windows or glitter. They are the same on every graphics card, which `fract(sin(…) * 43758.5453)` from many examples is not. A shader of yours cannot have a function with the same name. See [Shaders](templates/default/docs/shaders.md#chance-in-a-shader)
- **`arcane web --words words.json`** — what the page itself says in other languages, such as that the browser has no WebGPU or that the game stopped. The page takes the language of the browser, and follows the game if that sets the language of the page. See [In other languages](docs/browser.md#in-other-languages)

### Changed

- **`arcane frames` makes smaller sheets** — it cuts each drawing where its shape says, and not every 96 pixels. A figure of 590 frames of 1400 by 854 pixels takes 49.5 MB of texture memory in place of 62.6, with as many draws. The command also needs less memory itself, for that figure 0.8 GB in place of 5. Pack your figures again to have it. Sheets that you have still work, and `arcane frames --check` says that they are old
- **A browser takes less time for each picture** — sprites and shapes reach the graphics card without a small array for each corner. A real game with much foam and many shadows takes 5 to 6 ms of script for a picture in place of 13 to 15, on the same computer
- **What a test sees of a plain color** — a sprite of a recorded frame has as its `color` what `drawSprite()` got as `color` times its `tint`, and then a white `tint`. Before, both were apart. They have the same `textureId` now, whatever their color
- **The audio guide** says why short sounds come late as MP3 on an iPhone, and [what to do](templates/default/docs/audio.md#loading--playing-sounds)

### Fixed

- **Colors that fade no longer fill the memory** — `drawSprite({ color })`, `drawRect()`, `drawPanel()`, `drawBar()`, `drawLabel()` and screen transitions made a texture for every new color, which stayed until the game ended. All colors are one texture now, so boxes that follow each other also share a draw call: a map with many boxes takes 46 in place of 391. Only a sprite with a color and a `shaderId` still makes one for each color, because the shader reads it
- **A color above 1.0 in a browser** — it stays the brightest one, as in a window. Before, it came out dark

## [0.30.0] - 2026-12-28

**Large drawn figures with hundreds of frames fit into the memory of a phone.** Nothing has to change in a game for 0.29.0. `arcane upgrade` moves it over.

| New | |
| --- | --- |
| [`arcane frames`](templates/default/docs/animation.md#large-drawn-figures) | Packs the drawings of a figure. `drawSheetFrame()` draws them |
| [One byte for each pixel](templates/default/docs/assets.md#giving-memory-back) | For pictures of values that a shader of your own reads |
| [Data files](templates/default/docs/assets.md#data-files) | `loadText()` and `loadJson()` |
| [`arcane web --one-script`](docs/browser.md#a-host-that-takes-few-files) | A page of a few files with fixed names |

### Added

- **`arcane frames` and frame sheets** — for large drawn figures with hundreds of frames. The command cuts each frame to what is drawn, keeps what frames have in common once, and stores the numbers of 256 colors, in one byte for each pixel. 590 frames of 700 by 427 pixels take 19 MB of texture memory in place of 673. `loadFrameSheet()` and `drawSheetFrame()` play them. See [Animation](templates/default/docs/animation.md#large-drawn-figures)
- **`loadTexture(path, { format: "r8" })`** — keeps one byte for each pixel in place of four, for a picture of values that a shader of your own reads. Not for a gray PNG, whose values an iPhone changes. `preloadTextures()` takes it too. See [Giving Memory Back](templates/default/docs/assets.md#giving-memory-back)
- **`loadText()` and `loadJson()`** — read a data file of the game. Before, only `readText()` of the host could, which the declarations did not have. See [Assets](templates/default/docs/assets.md#data-files)
- **`arcane web --one-script`** — joins the 100 and more modules of a build into one `main.js` and gives every build the same file names, for hosts that take only a few files or where an update should send only what changed. The 39 games that Arcane records in Node play the same from it, tick by tick. See [Playing in a browser](docs/browser.md#a-host-that-takes-few-files)

### Fixed

- **"Access is denied" on Windows** — when several commands started at once after an install, one of them could fail while they wrote the engine into the cache. Starting it again helped

## [0.29.0] - 2026-12-27

**The engine is in the `arcane` program, and no longer copied into every game.** `arcane upgrade` moves a game over, and an old game runs on its own copy until then, with a warning. In a game that calls `preloadAssets()`, that call has to change. See [Upgrading a game](docs/upgrading.md#from-028).

| New | |
| --- | --- |
| [`arcane upgrade`](docs/upgrading.md) | One command in place of three folders to replace by hand |
| [`arcane docs` and `arcane api`](docs/agent-tooling.md#cli-tools) | The guides and functions of the version that runs |
| [`arcane web`, `assets`, `gallery` and `run`](docs/agent-tooling.md#cli-tools) | What were scripts in `runtime/` |
| [Pictures](templates/default/docs/assets.md#a-loading-screen) | Load while the game goes on, can be given back, and may be WebP |

### Breaking

- **Breaking: `preloadTextures(paths)` takes the place of `preloadAssets(paths)`** — and really loads while the game goes on. The old one only asked for the pictures, and said at once that all of them were there, also those that do not exist. The new one returns nothing to wait for: ask `getLoadingProgress()` in each frame. It counts what has arrived, and `getFailedTextures()` names what cannot be shown. `isTextureLoaded()` was false after `loadTexture()`, and is right now. In the window, 112 MB of pictures held up one frame for over 600 ms, and now none for more than 40, on a computer with two cores. `loadTexture()` still has its picture there for the next frame. See [Assets](templates/default/docs/assets.md#a-loading-screen)

### Changed

- **New projects have no `runtime/`, `types/` and `docs/`** — a project holds only what belongs to the game, and names its version of Arcane in `package.json`. The files that tsc and Node need lie once per version in the cache of the system. A project with a `runtime/` still uses that one, so it can hold a changed engine. Editors, and `tsc` without `arcane check`, do not find `@arcane/runtime` in a new project
- **`npm run web` calls `arcane web`** in new projects

### Added

- **`arcane upgrade`** — moves a game to the version of the program: the version in `package.json`, `AGENTS.md`, skills and settings. It replaces and removes only files that are as Arcane made them, and lists those that you changed. See [Upgrading a game](docs/upgrading.md)
- **`arcane web`, `arcane assets`, `arcane gallery` and `arcane run`** — what were scripts in `runtime/`: the browser build, sprite sheets, the page with everything a game has, and scripts of your own that import the game or `@arcane/runtime`. They need Node 24. See [Agent tooling](docs/agent-tooling.md#cli-tools)
- **`arcane docs` and `arcane api`** — the program prints its own guides, functions and types, so an agent reads those of the version that runs. `arcane docs saves#test-it` prints one section, `arcane docs hitstop` finds the sections that have a word, and `arcane api drawSprite SpriteOptions` prints declarations with their comments. The guide and the helpers of new projects use them. See [Agent tooling](docs/agent-tooling.md#cli-tools)
- **`unloadTexture(id)`** — frees the memory of a picture that only one level needs. Until now, every picture stayed until the game ended. Four levels with 112 MB of pictures each took 750 MB in a window, and 300 with this. Who still draws the picture sees pink, and the terminal says which one it was. See [Assets](templates/default/docs/assets.md#giving-memory-back)
- **WebP pictures in the native window** — with and without loss, and with transparent parts, as in a browser. Before, they were pink in a window and in a game made with `arcane build`. `arcane check` and `arcane build` name every JPEG, GIF, BMP and AVIF that the game asks for, because only browsers show those. See [Assets](templates/default/docs/assets.md#individual-textures)

### Fixed

- **The guide says that shapes are not lit** — `drawCircle()` and the others keep their full color in the dark, and always did. See [Lighting](templates/default/docs/rendering.md#lighting)

## [0.28.0] - 2026-12-27

**Games can be given to people who have no Arcane, and physics is a part of a game's state.** Only games with rigid bodies have to change, see [Upgrading a game](docs/upgrading.md#from-027). All others need nothing but the new engine files, unless they use F11 or Alt+Enter: these keys now switch to the whole screen, and no longer reach the game.

| New | |
| --- | --- |
| [`arcane build`](docs/desktop.md) | An app for macOS, and programs for Windows and Linux |
| [Physics](templates/default/docs/physics.md) | Bodies can be saved, recorded, taken back and tested, and work in browsers |
| [The whole screen](templates/default/docs/input.md#the-whole-screen) | With a key or from the game |

### Breaking

- **Breaking: rigid bodies live in the state of a game** — `createPhysics()` makes them, `stepPhysics(physics, dt)` returns them one tick later with their contacts, and rules can use them. So saves, recordings, `seek()`, `fork()`, hot reloads, tests in Node and browser builds work with physics for the first time. The physics in Rust, `createPhysicsWorld()`, `createBody()`, `getContacts()`, the collision registry and entities with a body are gone. 100 bodies that move cost about 1.3 times what they did, and 500 up to twice. Bodies are placed with 64 bits, so a pile falls a little differently. [What to use instead](docs/upgrading.md#from-027)

### Added

- **`arcane build`** — makes a program that plays your game, for people who have no Arcane: an app on macOS, and a folder with a program on Windows and Linux. It has a name, a version, an icon, a message and a log for when something breaks, and the licenses of all that is in it. For the system that you build on, and not signed. See [A game as a program](docs/desktop.md)
- **The whole screen** — players switch with F11 or Alt+Enter, and games with `setFullscreen()` and `isFullscreen()`, also in a browser. **F11, and Enter while Alt is held, no longer reach the game** in a window. See [Input](templates/default/docs/input.md#the-whole-screen)
- **Colors for each vertex of a mesh** — `drawMesh(mesh, { colors })` takes red, green, blue and alpha of every vertex. They blend over the triangles and multiply the tint, with materials and shaders too. And `triangles: 40` draws only the first 40, so one mesh with room for a thousand sparks draws as many as there are. See [Animation](templates/default/docs/animation.md#many-small-shapes-in-one-draw)
- **Crisp render targets** — `createRenderTarget(320, 180, { filtering: "nearest" })` keeps hard pixels when it is drawn larger, for a whole game in pixel art. They were always soft, and still are without the option
- **`uploadSound(name, samples, { rate })`** — plays numbers that a game worked out itself, without a file. See [Audio](templates/default/docs/audio.md#a-sound-without-a-file)
- **Pinball** — a new demo with flippers, bumpers and lanes. It goes five seconds back at any time, because the table is plain data
- **The physics playground** — also goes back in time, and plays in a browser. Ropes and balls come to rest

### Fixed

- **`arcane studio` on a Mac** — it could fail to open with `spawnSync tar EPIPE`, now and then

## [0.27.0] - 2026-12-26

The largest change so far. **Rules, saves and tests are written in a new way, and the old one is gone.** [Upgrading a game](docs/upgrading.md) goes through it in the order in which you meet it, with the messages that you see. [Play the demos](https://jsvd.github.io/arcane/) in a browser, first of all [The Museum Cat](demos/museum-cat/README.md).

| New | |
| --- | --- |
| [Rules in one function](docs/simulation.md) | `defineGame()` and `step()` for keys, agents, previews and tests. Fixed ticks, recordings, undo, and branches of a running game |
| [Checks for rules](docs/simulation.md#invariants) | Say what must always hold, and let random games, a search of every state or thousands of scripted games try to break it |
| [Questions about a game](docs/agent-tooling.md#questions-about-the-rules) | Which rule changed this field, and why? What does this change reach? |
| [Agents](docs/agent-tooling.md) | They see which actions are legal, play frames and look at pictures. An edit keeps the running game |
| [Stacked floors](docs/spatial.md) | Bridges, stairs, holes and roofs: drawing, clicking, paths, lines of sight and light |
| [Drawing](docs/architecture.md#materials) | Normal maps and glow, masks, depth, meshes, characters with bones, and sheets built from sources |
| [Pictures and sounds from code](templates/default/docs/assets.md) | Scripts sculpt figures and make sounds, `style.json` says how a game looks, and one page shows all of it |
| [Browser builds](docs/browser.md) | The same TypeScript as a web page, with buttons for phones. Checked in Chromium, and tried by hand on a Mac and an iPhone |

| Breaks | What to do |
| --- | --- |
| **The same code gives another result:** colors, screen space, forces, bounces, gamepad sticks | [Look at the game](docs/upgrading.md#3-look-at-the-game). No type check finds these |
| The store, mutations and `@arcane/runtime/systems` | [Use `step`](docs/upgrading.md#from-the-store-and-systems-to-step), or plain functions |
| `registerAgent()` with `getState` or `store`, `game.state()`, `name` in `createGame()` | [Name a game or probes](docs/upgrading.md#what-agents-see) |
| Save functions, **and all save files from 0.26 and earlier** | [Make a save store](docs/upgrading.md#saves) |
| Draw call capture, property tests, input recordings, `createTASSession()` | [Move the tests](docs/upgrading.md#tests) |

### Breaking: the same code gives another result

- **Breaking: a color looks the same in every call** — what a color picker shows. Shapes, lines, `tint`, text with its outline and shadow, `setBackgroundColor()`, particles, trails, SDF fills and the colors of effect presets used to come out too bright: `rgb(100, 100, 100)` showed 168. To keep the old look, wrap the colors of these calls: `tint: fromLinear(GOLD)`, from `@arcane/runtime/ui`. An SDF fill takes hex strings, so give it the numbers that `fromLinear()` returns. Leave out `drawRect()`, `drawPanel()`, `drawBar()`, `drawSprite({ color })`, textures, flashes and transitions, which were right, and all lights, which stay amounts of light. Mixtures of two colors, as in gradients and fading particles, go through other colors than before. In your own shaders `in.tint` is converted, and parameters are not: call `to_linear()` on those that are colors. `ParticlePresets` hold other numbers and look as before. See [Colors](templates/default/docs/rendering.md#colors)
- **Breaking: screen space draws on top of the world** — anything with `screenSpace: true`, including `hud.*`, now covers all world content, and lights do not reach it. Layers order items within world space and within screen space, not between them. For a fixed background behind the world, use `setBackgroundColor()` or a world sprite with `parallax: 0`
- **Breaking: forces, bounces and contacts in physics** — `applyForce()` lasts the whole `stepPhysics(dt)` call and gives the same speed at any frame rate. It acted for a quarter of each step, so divide forces that you raised by four. A body leaves a wall with the speed that its restitution says, where it kept 3 to 100% of it, so lower a restitution that makes up for this. Scenes settle slightly differently
- **Breaking: `getCamera()`** — returns the camera that is shown, held within its bounds, with the exact zoom. The `skipBounds` option of `setCamera()` is gone
- **Breaking: spot lights and global illumination** — a spot light no longer glows in GI. It lights its cone directly, and occluders do not stop it. For the old round glow use `addPointLight()` or `addEmissive()`. `setDayNightCycle()` is brighter by day, and its sun goes from left to right
- **Breaking: gamepad sticks** — in a window `getGamepadAxis("LeftStickY")` was 1 for up, so `WASD_ARROWS` went down. It is now -1, as documented. If your game turned the sign around, stop doing so. `"LeftTrigger"` and `"RightTrigger"` go from 0 to 1. They stayed at 0. Not tried with a gamepad
- **Breaking: sprites of one layer are drawn in the order of the calls** — also text, tiles and meshes, whatever their texture. They were sorted by shader, blend mode and texture, so text was always above other sprites of its layer, and an image that was loaded later above one that was loaded earlier. The same holds for sprites with the same `depth`. If something is hidden now, draw it later. Things with one texture still share a draw call if they are drawn one after the other. A layer with a fraction, such as `y / 10`, is an error. It was rounded for everything but shapes in a browser. Use `depth: y`
- **Breaking: actions of an input map** — `getActionValue()` is from 0 to 1. A stick that was pushed against `direction: -1` gave −1, so `right - left`, as the guide has it, went to the right for both. If your game added the two or took `Math.abs()`, subtract them. `isActionPressed()` is true once when a stick is pushed. It was true in every frame, so a menu flew past
- **Breaking: parameters of a shader** — `setShaderParam()`, `setShaderUniform()` and `set()` of an effect count for the sprites that are drawn after them. What was set last used to count for all sprites of the frame, also for those drawn before. So one shader can draw many sprites with different numbers. A slot above 13 throws, where it used to write slot 13
- **Breaking: paths with diagonal steps** — `findPath()` with `diagonal: true` no longer goes between two walls that touch at their corners. For that, pass `corners: "squeeze"`. And with a `cost` function, a diagonal step costs √2 times its tile. It cost the same as a straight one, so paths took needless diagonals and `result.cost` was too low. Among equally short paths it may now choose another
- **Breaking: some generated levels** — `generate()` of `@arcane/runtime/procgen` gives another level for seeds where it has to take back more than one choice in a row. It used to finish such a level only in part, throw it away and try the next seed, so this only happens with tiles that often do not fit. All other seeds give the same level as before
- **Breaking: corrections that are no longer needed** — some defects had an easy workaround, which now does harm. Remove offsets of GI emissives and occluders, sprites moved by hand after `applyToSprite()`, and images darkened for `filtering: "linear"`. Each is under *Fixed* below
- **Breaking: wrong calls throw** — physics functions before `createPhysicsWorld()`, a joint to a body that does not exist, `createBody()` with a polygon of fewer than three vertices, and tilemaps and render targets that were never created or are destroyed. Most of them were ignored, and a joint like that could end the game. Only `destroyPhysicsWorld()` may be called without a world
- **Breaking: physics throws in Node** — every physics function says that Node has no physics. It used to return 0 and stand still, so tests passed on nothing. Run such tests with `arcane test`, where bodies, joints, raycasts and contacts are now simulated
- **Breaking: `findPath()` limits** — explores the whole grid by default instead of stopping after 10,000 tiles. `findPath()` and `findHexPath()` results have a new `truncated` field. When it is true, `found: false` does not mean the route is blocked

- **Breaking: sounds at a place** — `playSoundAt()` is silent from `maxDistance` on, has its full volume up to `refDistance`, and gets evenly quieter between them. Both did nothing, and a window and a page had two other rules. `lowPassFreq` and `maxInstances` of a pool work with it too. `pan` is gone from its options, since it comes from the place. In frames of tests, it is a `play` with its `volume` and `pan` in place of a `playAt`, and `place` in place of `move`

- **Breaking: shapes have smooth edges** — circles, rings, arcs, lines, polygons and all others of `@arcane/runtime/ui`, in windows and on pages, without a change of your code. A line on whole numbers that is 1 thick now covers half of two rows of pixels, where one was chosen before: add 0.5 to get one sharp row. Pictures of discs that you made instead can go. In tests, `drawArc()` gives triangles and no lines. An arc with an opacity no longer has stripes, and thin lines have no gaps. [What it costs](docs/technical-decisions.md#adr-038-shapes-have-a-layer-with-four-samples)

### Breaking: gone or renamed

- **Breaking: the store, mutation primitives, rule system and `WorldSnapshot`** — `step` replaces them. There is no compatibility layer. Gone are `createStore()`, `transaction()`, `set()`, `update()`, `push()`, `removeWhere()`, `removeKey()`, `createObserverRegistry()`, `system()`, `rule()`, `applyRule()`, `getApplicableRules()` and `extend()`. [This table](docs/upgrading.md#from-the-store-and-systems-to-step) has the new form of each. `captureWorldSnapshot()`, `restoreWorldSnapshot()`, `applyFSMRestore()`, `serializeSnapshot()`, `deserializeSnapshot()`, `diffSnapshots()` and `emptySnapshot()` are replaced by `encodeSnapshot()` and `decodeSnapshot()` on a `World`. Animation, tween and particle state is not captured
- **Breaking: `getState`, `setState`, `store` and `actions` of `registerAgent()`, and `game.state()` and `name` of `createGame()`** — agents act through `step`, or press keys. `registerAgent({ game, world, commit })` gives them the game's own actions. A game without rules registers what it measures: `registerAgent({ name: "my-game", probes: { player: () => player } })`. `AgentConfig`, `ActionHandler` and `GameStateConfig` are gone. See [how to move a game](docs/upgrading.md#from-the-store-and-systems-to-step)
- **Breaking: saves use an explicit store** — `createSaveStore({ version, storage, prefix, migrations, validate, missingContent })` replaces `configureSaveSystem()`, `registerMigration()`, `serialize()`, `deserialize()`, `applyMigrations()`, `saveGame()`, `loadGame()`, `hasSave()`, `listSaves()` and `deleteSave()`. The store has `save()`, `load()`, `has()`, `list()`, `readRaw()` and `remove()`. See [Save migrations](docs/save-migrations.md)
- **Breaking: save format** — saves are written with the snapshot codec. Saves from 0.26 and earlier are not read: loading one gives the reason `"unknown-format"` and leaves the file alone
- **Breaking: save and load results** — `save()` returns a result to check. Failures have a `reason` and a `message` instead of `error`. `metadata.version` is the version stored in the file, also after a migration. Missing migrations and saves from a newer game version now fail instead of loading unchanged
- **Breaking: auto-save** — `createAutoSave({ store, getState, interval, options })` returns a timer with `update(dt)`. It replaces `enableAutoSave()`, `disableAutoSave()`, `updateAutoSave()`, `triggerAutoSave()` and `isAutoSaveEnabled()`
- **Breaking: save keys in tests** — storage from `createFileStorage()` refuses the same keys without a window as with one: only letters, digits, `_` and `-`
- **Breaking: draw call capture** — `enableDrawCallCapture()`, `disableDrawCallCapture()`, `getDrawCalls()`, `clearDrawCalls()`, `findDrawCalls()`, `getDrawCallSummary()`, `assertDrawCallCount()`, `assertLayerHasDrawCalls()` and `assertScreenSpaceDrawn()` are gone. Use `recordFrame()` and look at its lists
- **Breaking: assertions take a frame** — `assertSpriteDrawn(frame, filter)`, `assertTextDrawn(frame, content, filter)` and `assertNothingDrawnAt(frame, x, y)`
- **Breaking: property tests** — `checkProperty()`, `assertProperty()`, `randomKeys()`, `randomClicks()`, `randomActions()` and `combineGenerators()` are gone. Declare invariants in `defineGame()` and use `checkRandomPlay()`. A game that updates from keys can make each key an action, as in [agent-testing](demos/agent-testing/agent-testing.test.ts)
- **Breaking: recordings hold actions** — `createRecorder()`, `replay()`, `encodeRecording()` and `decodeRecording()` in `@arcane/runtime/sim` replace the input-frame versions: `startRecording()`, `stopRecording()`, `createRecording()`, `diffReplays()`, `replayWithSnapshots()`, `compareReplaySnapshots()`, `serializeRecording()`, `deserializeRecording()`, `inputSequence()` and `emptyFrame()`. Old recordings cannot be read. An assertion past the end of a replay used to pass without a word, and `defaultDt` was never applied. Both are gone
- **Breaking: `createTASSession(game, start)`** — works on a game from `defineGame` and its typed actions. `play()` replaces `stepN()` and `fastForward()`, `world` replaces `frame`, and `recording()` replaces `getRecording()` and `getInputHistory()`
- **Breaking: goal search** — `findActions({ goal, moves, maxTicks })` replaces `findInput()`. It returns an object with a `status`: `"found"` with `ticks`, `"not-within-ticks"` or `"incomplete"`. The old `null` could mean either of the last two. A search stops after 10,000 distinct states in total, where it used to drop states beyond 10,000 at each depth. Raise `maxStates` if a search reports `"incomplete"`
- **Breaking: agent action results** — `execute_action` and `simulate_action` return `status`, `tick`, `events` and `changes` instead of the whole state. Name the parts you want in `paths`. A rejected action has a `code`. `list_actions` returns `{ tick, world, actions }`. `SimulateResult` is now `ActionResult`
- **Breaking: `get_frame_stats`** — returns `{ fps, frame_ms, script_ms, draw_calls, render_passes }`. `draw_calls` was the number of sprites, without masks and shapes. It is now what the GPU gets. `script_ms` is the old `frame_time_ms`. `fps` came from script time alone, so it could claim thousands. It now comes from the time between frames
- **Breaking: `stopSound()`** — it did nothing since sounds have instances. Use `stopInstance(id)` with the ID from `playSound()`, or `stopAll()`
- **Breaking: `shaderParams` of a recorded frame and `shaderPool` of a font** — each recorded sprite with a shader has the `shaderParams` that it is drawn with. Text needs only one shader now, with any number of outlines, shadows and sizes in a frame. From the ninth on, they shared the last one
- **Breaking: `reverb` and `reverbDelay` of a sound** — use `echo` and `echoDelay`. The old ones were never heard, neither in a window nor on a page. A sound comes back once, after 150 milliseconds if you do not say it
- **Breaking: names in an input map** — `createInputMap()` refuses a key or button that does not exist, such as `"GamepadLeftTrigger"`, which is `"GamepadLT"`. It was taken for a key that nobody can press. `InputBinding` is a list of names and no longer any `string`. A key that is only known when the game runs is `{ type: "key", key }`
- **Breaking: fingers have names** — `getTouches()` gives every finger with `id`, `x`, `y` and a `phase`: `"start"`, `"hold"`, or `"end"` once after it was lifted. It replaces `getTouchCount()`, `getTouchPosition(index)` and `getTouchWorldPosition(index)`, where the second finger became number 0 when the first was lifted. Use `screenToWorld(x, y)` for the world. In `playFrame({ touches })` each finger has an `id`. A tap that ends before the next frame is no longer lost. An action bound to `{ type: "touch" }` is pressed once for each finger, and its `region`, which nothing ever read, is gone
- **Breaking: `easingLinear`** — use `linear`. `@arcane/runtime/tweening` had two equal functions of that name, and its declarations named one twice
- **Breaking: `SpriteDirection` is no longer an `enum`** — it is an object with the same values, so `SpriteDirection.N` still works. As a type, write `typeof SpriteDirection.N`

### Added: rules in one function

- **`step`** — `defineGame()`, `createWorld()` and `step()` in `@arcane/runtime/sim`. A game is data plus typed actions, ordered systems and reactions to events. One function applies them for keys, agents, previews and tests. An illegal action is refused with a reason, a throwing rule changes nothing, and rules that edit their input are caught. `setup(rng, options)` takes start options, for example for a level. Duplicate IDs, unknown names and order cycles are reported with the lines of the rules. See [Simulation](docs/simulation.md)
- **Fixed ticks** — a game with a `tickRate` and `createTicker()` runs the same at any frame rate. The ticker limits catch-up after a stall, pauses, gives a key press to exactly one tick, and says how far to draw between two ticks. See [Simulation](docs/simulation.md#fixed-ticks)
- **The same result everywhere** — `sin()` and `cos()` in `@arcane/runtime/sim` give the same in every host. `Math.sin` and `Math.cos` differ in the last digit between Node and embedded V8. Native physics, frame time, input, the camera, the window size and texture loading throw inside a rule and say what to do instead. So do sounds, particles, tweens, screen effects and saves, which every preview and replay would repeat
- **Recordings** — a run as plain data: game, revision, seed, start options and the actions of each tick. `replay()` refuses other rules and reports the first tick that differs, with its actions, the field and both values. A recorder holds the last 36,000 ticks by default. A recording that lost its beginning starts from a later world and says which ticks are `missing`. `keep: "all"` holds a full one, `clear()` drops what came before, and `first` says where a recording would start. See [Recordings](docs/simulation.md#recordings) and [how long a recorder keeps](docs/simulation.md#how-long-a-recorder-keeps)
- **`seek()` and `fork()`** — go to any tick of a recording from the nearest checkpoint, and start a branch there with its own future and a `lineage`. The parent does not change, and no sound or save happens twice. Other rules, dropped ticks and native physics are refused with the reason. In the encounter viewer, F forks and B switches. See [Seek and fork](docs/simulation.md#seek-and-fork)
- **Modifiers** — a game declares a value as `modifiable`, a rule asks with `ctx.modify("damage", 4, { target })`, and `modifiers` change it before it is used. They are pure, named and ordered. The manifest reports pairs without an order, and `explain` shows each one with the value before and after. See [Simulation](docs/simulation.md#modifiers)
- **Rule modules** — `defineModule()` writes a feature apart from a game, with its own part of the state, actions, events, rules and invariants. `combine(game, [armor, poison])` returns an ordinary game with inferred types, so recordings, seek, saves, invariants, agents and reloads work. A module reads only what it declares and writes only its own part. Names used twice are refused. See [Simulation](docs/simulation.md#modules) and [armor and poison](demos/roguelike/modules) in the encounter
- **Structured template** — `arcane new <name> --structured` (also `arcane init`) starts from a small game with inventory, equipment, combat, an agent and tests. The default template still starts without `step`
- **The Museum Cat** — [a complete game](demos/museum-cat/README.md) with five rooms, a menu, saves, 54 sounds and a waltz, for keys, gamepad and phone. Agents made all of it with the engine and its guide, pictures and sounds by code
- **The gatehouse** — [a small game on two floors](demos/two-storey-encounter/README.md) with a locked gate, one key, a guard, a bat and a floor that breaks. It can be won with and without a fight. Its rules were changed three times, and the saves and recordings of each revision are kept and played by the tests. `node scripts/check-two-storey.mjs --window --browser` plays it in a native window and in Chromium

### Added: tests and checks of rules

- **Random games are up to 200 steps long** unless told otherwise, before 50. With the same number of steps, longer games found planted defects that shorter ones never reached ([study](docs/audits/far-states.md#after-the-count))
- **Invariants** — `invariants` in `defineGame()` declare what must always hold, with an ID and a revision. `checked(game)` checks them after every live step and `checkRandomPlay(game, { seed })` in random games, where a failing game is shortened and kept as a recording. `checkExample()` checks one written-out game. The engine adds that refused actions change nothing and that every step finishes. An action with a number or text argument lists `choices` worth trying, and `legalActions()` gives every action that the rules allow in a state. An invariant can return `{ code, reason }`, and a shortened game keeps the code. `assertState()` checks a save when it is loaded, as the `validate` of a [save store](docs/save-migrations.md#limits). See [Simulation](docs/simulation.md#invariants)
- **Search of every state** — `checkReachableStates(game, { seed, goal })` visits every state a small game can get to and checks the invariants, whether the goal can be reached, and whether any state is a dead end. Counterexamples are shortest games, as recordings. A search that a limit cut short says `"unknown"` and how many states were left. See [Simulation](docs/simulation.md#every-reachable-state) and the new [key puzzle](demos/key-puzzle/key-puzzle.ts)
- **Comparing versions of a game** — `playCorpus()` lets scripted policies play many seeds and tells won, lost, stuck, unreachable, crashed and out-of-budget games apart. `compareCorpora()` pairs two versions by seed. Rates and means have sample sizes and 95% intervals. The result does not depend on the order of the seeds, and `mergeCorpora()` joins the parts of several workers. `recordGame()` gives any of the games as a recording. See [Simulation](docs/simulation.md#comparing-versions-of-a-game) and `node scripts/compare-policies.mjs`
- **Verification reports and saved failures** — results as versioned JSON and short text. A check that never applied, timed out or met something unsupported is never reported as passed, and only a proof is reported as proved. `createFailure()` writes a failed check as a small JSON file with the original and the shortened run. `replayFailure()` and `node scripts/replay-failure.mjs <file>` play it again. A file expects a known defect or a fixed one, and `--update` changes which. Changed content, stale worlds, missing actions and damaged files each have their own message. See [Saved failures](docs/simulation.md#saved-failures)
- **Recorded frames in tests** — `recordFrame(draw)` returns everything that a function draws: sprites, text, shapes, SDF, camera, lights, shader parameters and sounds. `playFrame(input)` runs the game's `onFrame` callback once with the keys, mouse and time you give it. Both work in Node and `arcane test`. See [Testing](templates/default/docs/testing.md)
- **`arcane test --name "a sword"`**, or `-t` — runs only the tests with this text in their name or in that of their `describe`
- **`arcane test` runs files side by side** — one for each processor. Results and `console.log` still come file by file, in the same order

### Added: agents and questions about a game

- **Agents play like players** — `list_actions` says whether each action can run now, with which arguments, and why not. Results, observations and pictures say which tick they belong to, and an action meant for another `tick` or `world` is rejected with the code `stale`. `observe` reads the last frame with its input, the last held keys, the game's `probes` and only the parts of the state that are named. `play_frames` runs frames with given keys and mouse, and returns every frame with its tick, changes and probes, and a picture of the last one. If over three plain values of one list changed, such as tiles in sight, `changes` has `{ path, count }` for the list. Name the list in `paths` to get each cell. `pause` and `resume` work in any game. See [Agent tooling](docs/agent-tooling.md#example-mcp-session) and [encounter-visual.ts](demos/roguelike/encounter-visual.ts)
- **Start at a level** — `arcane dev --set level=3`, for what a game asks with `startOptions({ level: 1 })` from `@arcane/runtime/game`. `arcane call`, `describe` and `inspect` take it too, and a browser build with `--debug` takes it from its address. New projects ask for a `seed`. See [the guide](templates/default/docs/testing.md#start-at-a-level)
- **Pictures of a detail** — `play_frames` and `capture_frame` take a `region`, `{ x, y, w, h }`, and a `scale` up to 8. The region replaces `regionX`, `regionY`, `regionWidth` and `regionHeight`
- **What a frame costs** — `arcane call src/visual.ts play_frames '{"steps":[{"frames":600}]}' get_frame_stats` gives the time of the script, draw calls and render passes, without a window
- **`arcane call`** — the MCP tools without a window, for scripts and CI. `--help` lists them. `play_frames` with a file name as `capture` plays keys and writes a picture of the last frame, without a display too: `arcane call src/visual.ts play_frames '{"steps":[{"keys":["d"],"frames":60}],"capture":"walk.png"}'`. `--size 390x844@2` plays on a screen of another size. That needs a graphics device or a Vulkan driver for the CPU
- **Reloads that keep the game** — after an edit, a game on `step` goes on at the same tick. The new code is tried in a second isolate first. If it has a type or syntax error, throws, hangs or cannot read the state, the running game goes on untouched and the reason is reported. `saves` in `registerAgent` takes the version, migrations and checks of save files, and `restore` puts the world in place. Saves that refused code wrote never reach the disk. `hot_reload` waits and says `reloaded`, `unchanged` or `refused`. The file watcher and agents never load the same edit twice, and a request for another `revision` is stale. See [Hot Reload](docs/testing-hot-reload.md)
- **Questions about the rules** — `arcane understand`, `arcane explain player.hp --writers` and `arcane impact event:damage`, and the MCP tools of the same names, answer from the manifest and recordings: who writes a field, why it changed in a tick and on which frames, and what a change can reach. Text or versioned JSON, with source lines, limits and path filters. What is unknown is listed, and the choice of tests is marked as approximate. Give `registerAgent` a `recording` and `evidence`. See [Agent tooling](docs/agent-tooling.md#questions-about-the-rules)
- **Game manifest** — `describeGame(game, { runs, views })` lists actions with guards, rules in the order they run, events and invariants, with source lines. Playing recordings shows which rules and views read and write each field. It reports pairs of rules whose undeclared order can matter, event cycles and paths that do not exist, and says what it does not know. `parseManifest()` checks it. Places name a file from the project folder, such as `src/modules/armor.ts:13`. Write the `test` of a run in the same way, so that `arcane test` takes it. See [Manifest](docs/simulation.md#manifest)
- **Why a field changed** — `explainChange(game, recording, "state.hero.hp", tick)` names every rule that changed a field in a tick, in order, with the values between, the events that led to it, the action or system that began it, and what the writer looked at. `createTracer(game, { fields, keep })` answers the same for a live game, within a bound. A change that no rule made is reported as unknown, never guessed. `staleRules()` tells which rules moved or changed since. Tracing is off by default. See [Simulation](docs/simulation.md#why-a-field-changed)
- **Two sets of rules from one tick** — `compareBranches()` plays both from a shared tick of a recording and reports the first tick and fields that differ, why, changed actions, refused inputs with their reason, and every invariant. Inputs are fixed, or a policy reacts to each branch. The first branch is played twice as a control. `branchManifests()` and `replayBranches()` show the same difference in another process. `createBranchSession()` and the MCP tools `compare_branches`, `resume_branch` and `discard_branches` do this in a running game. The game from before waits unchanged, its save files cannot be written, and a reload is refused until the branches are discarded. In the encounter viewer, C compares, 1 and 2 take over, X goes back. See [Simulation](docs/simulation.md#two-sets-of-rules-from-one-tick), [Agent tooling](docs/agent-tooling.md#comparing-rules-in-a-running-game) and `node scripts/compare-branches.mjs`
- **`arcane studio`, on trial** — a page that plays a turn-based game of your own. Stop it, point at something and write a note. An agent answers with a change of the code, and you try both versions from the same moment and keep one. The page belongs to you: an agent can only ask to show something. It needs Node 24, and may change or go again. See [The Shared Page](templates/default/docs/studio.md) and [RFC 3](docs/rfcs/0003-shared-page.md)

### Added: levels with height

- **Height and stacked surfaces** — `@arcane/runtime/spatial` describes levels with several floors as plain data: volumes with holes, stairs and stable IDs. `surfaceBelow()`, `occupants()`, `clearance()` and `supports()` answer exactly, without a camera, also inside rules. `spaceToPixels()` and `pickSurfaces()` connect them to isometric drawing. Flat maps are unchanged. See [Height and Stacked Surfaces](docs/spatial.md)
- **Drawing and clicking stacked floors** — `drawOrder()` gives tiles, walls, actors and props the `depth` that isometric levels with several floors need, at any camera position. `cutaway()` takes out the parts of roofs and walls that hide an actor, to be faded or left out. A last argument names who needs the floor under their feet, which then stays. `pickSpots()` finds what is drawn at a pixel, as a spot for `stepProblem()` and `findSpacePath()`. The two-storey ruin can now be played with the mouse. See [Drawing](docs/spatial.md#what-is-in-front)
- **Movement over several floors** — `findSpacePath()` finds a cheapest path over stairs, drops and openings for walkers and fliers of any size. `stepProblem()` says why a step is not possible, by the same rules, so rules and paths cannot disagree. `inReach()` says whether one actor can hit another. It sees walls, floors and heads that reach up to the next floor. A walker's spot must name a surface under its tile, not only one of the same height. Connections can be `oneWay`. See [Movement](docs/spatial.md#movement) and [other actors](docs/spatial.md#other-actors)
- **Paths over places of any kind** — `findPlacePath()` searches whatever you call a place, for example where a body that jumps can stand. You give the steps that lead away from one, and what each costs. See [Bodies that jump or move freely](templates/default/docs/grids.md#bodies-that-jump-or-move-freely)
- **Lines of sight and projectiles** — `traceSegment()` lists what a straight line goes through in a level with height, nearest first, with positions, IDs and normals. `checkLine()` says what stops sight or a projectile first, and why, as plain data for the inspector and agents. A volume with `passes: ["sight"]` stops only the projectile. The answers are exact and also work inside rules. `lineOverlay()` gives what to draw. Press V in the isometric dungeon. See [Lines](docs/spatial.md#lines-for-sight-and-projectiles)
- **Light for stacked floors** — `lightSpace({ solids, view, lights, ambient, shadows: "rays" })` gives lamps a height, and floors, walls and actors stop their light. Openings let it through. Sprites say where they are with `inSpace`. `shadows: "floors"` is a fallback that tests only floors, and the result says what was used and what did not fit. Each sprite is tested only against the lamps and boxes that matter to it, 3 to 36 times fewer in a level that is drawn tile by tile. It is off by default. On an iPhone, such a level with 16 boxes and 4 lamps takes 3.4 ms of a frame on the whole screen, and ground that is one large sprite 14.5 ms, too much for a game at 60 frames in a second. Press T in the gatehouse. See [Light](docs/spatial.md#light)
- **Mist** — `drawMist({ view, area, movers, solids })` lays mist on a floor. It opens before whoever walks, closes behind them and flows around walls. Sprites that say where they are with `inSpace` hide what is behind them, and it takes the light of `lightSpace()`. Press M in the gatehouse. See [Mist](docs/spatial.md#mist)
- **Levels as data** — `compileLevel()` makes a level from a tile legend, rooms with maps, blocks, stairs and named places. Unknown and repeated IDs, overlapping solids, stairs that nobody can follow and exits that cannot be reached are refused, each with its room, object and tile. Seeded decoration is separate: its density changes neither the layout nor the dice, and it stops when the space runs out. The two-storey ruin is written this way, and `hunt-visual.ts` shows it in a window. See [Levels as Data](docs/world-authoring.md#levels-as-data)
- **`regenerate()`** in `@arcane/runtime/procgen` — replaces a bad level within a number of attempts, with any generator, and keeps the original seed and every reason

### Added: paths

- **`distanceField()`** in `@arcane/runtime/pathfinding` — one search for everybody who wants to reach the same place. `at(x, y)` says how far a tile is, and `next(tile)` where to go, with the steps, corners and prices of `findPath()`. Several goals and a limit are possible. See [Many figures, one goal](templates/default/docs/grids.md#many-figures-one-goal)
- **`fieldOfView()`** in `@arcane/runtime/pathfinding` — what a figure sees on a flat map. Two free tiles see each other or neither does. In the generated dungeon of the roguelike demo, 9% of the pairs were one-sided. It now uses the new view, so some of its fights go differently. See [What a figure sees](templates/default/docs/grids.md#what-a-figure-sees)
- **Tower defense: towers in the way** — towers can stand on the road, also during a wave. Everybody walks around them, over the grass if that is cheaper, and a tower that would close the last way is refused with the reason. The window shows the way as it is and as it would be

### Added: drawing

Sprites that use none of this look and cost the same as before, apart from the colors above.

- **Materials** — `createMaterial({ normal, emissive })` gives sprites, atlas frames and tiles a normal map that point lights shade and pixels that glow in the dark. Flips and rotation turn the relief with the picture, and GI does not brighten emission. Press 6 in the lighting showcase. See [Materials](docs/architecture.md#materials)
- **Depth and masks** — `drawSprite({ depth: feetY })` orders sprites within a layer, whatever is drawn first. Holes, soft edges and glass show what is behind them. Any finite numbers work. `withMask(area, draw)` limits sprites, text, tiles, shapes and SDF to an area, or to the outside of it with `invert: true`. Masks can be nested, and layers keep their order. Press 7 in the lighting showcase. See [Masks and depth](docs/architecture.md#masks-and-depth)
- **Meshes and characters with bones** — `drawMesh()` draws textured triangles with everything that sprites have: layers, depth, masks, lights, materials and shaders. Triangles and UVs are uploaded once, and a moving mesh brings only its positions. `@arcane/runtime/rig` has skeletons with named sockets, meshes with weights, and clips that can be shared, sampled and blended. It works without a window and gives the same numbers in every host, so tests compare poses and rules can ask where a blade is. Wrong indices, circles of bones, missing bones and bad weights are refused with their file and place. See [Meshes](docs/architecture.md#meshes), the [guide](templates/default/docs/animation.md#characters-with-bones) and the new [marionette](demos/marionette/marionette.ts)
- **Sprite sheets from sources** — `node runtime/assets/build.mjs` builds a sheet, its normal and emissive channels and a module with pivots, attachment points and collision shapes from an `*.assets.json` file. Every source has a license and an origin. A build uses no network, makes only what depends on a changed file, and leaves the last valid build in place when something is wrong. Tools outside the engine run only on request and their result is kept. Hand-made fixes survive a new run of a generator. `atlas.draw()` puts the pivot of a frame at the position and mirrors around it, and `placeSprite()` gives its `points` and `shapes` in the world, without a window. See [Assets](templates/default/docs/assets.md#building-a-sheet-from-sources) and the new [knight](demos/knight/knight.ts)
- **Sculpted figures and things** — a script in `tools/` says of which solids a thing is made, and `sculpt()` paints every frame and direction of it into a sheet: seen from the side, from above or in the slanted view, with smooth edges or hard pixels, an outline, a normal map and a glow map. It needs Node and nothing else, and goes through the build of sheets with its checks. The Museum Cat is made with it. See [Sculpting](templates/default/docs/sculpting.md)
- **Sounds from formulas** — a script in `tools/` says what is struck, blown or rubbed, and `sounds()` writes the files and a module with their names and lengths. It prints how loud, how late and how bright each one is, on a phone too, and names what is cut off, silent, late or much louder than the rest. `loadSounds()` plays them, and versions of one sound take turns. `listen()` plays a part of the game into one file, as a player hears it. The Museum Cat is made with it. Jingles, animals, and steps in grass and on boards sounded right to a person who was not told what they were. Doors, stone and gravel did not, so the guide sends you to recordings for these. See [Making sounds](templates/default/docs/making-sounds.md)
- **`soundPath()`** in `@arcane/runtime/testing` — the file of a sound in `recordFrame(draw).audio`
- **The look of a game, said once** — `style.json` has the edges, the outline and the palette. `sculpt()` paints in it, and `node runtime/assets/gallery.mjs --check` names the pictures that do not fit. See [Assets](templates/default/docs/assets.md#say-once-how-it-looks)
- **A page with all assets** — `node runtime/assets/gallery.mjs` shows every picture, animation and sound of a game with size, loudness, source and license, and names files that are missing, have no license, or are named nowhere in the source. It says the same in words for an agent. See [Assets](templates/default/docs/assets.md#see-everything-you-have)
- **A page with all sprites** — `node runtime/assets/build.mjs --page look.png` draws every sheet of a game on one picture, for an eye that wants to check them
- **`filtering` of an atlas** — `loadAtlasFromDef(def, { filtering: "linear" })`, for smooth sprites that are drawn at another size
- **`toLinear()` and `fromLinear()`** in `@arcane/runtime/ui` — a color as amounts of light, and back. For lights and parameters of your own shaders, where `to_linear()` does the same in WGSL
- **Opacity of tilemaps** — `drawTilemap()` takes one

### Added: browsers and input

- **Browser builds** — `node runtime/browser/build.mjs <entry.ts> --out <folder>`, or `npm run web` in a new project, writes a game as static files for browsers with WebGPU, from the same TypeScript. All that a window draws is drawn with the same shaders: masks, materials, meshes, render targets, effects, SDF shapes and global illumination too. Keys, mouse, touch, gamepads, sound and saves work. Physics does not yet. Agent controls are left out unless you add `--debug`. Tested in Chromium 159 on Linux with software rendering only. See [Playing in a Browser](docs/browser.md)
- **Phones** — `setTouchControls(input, { directions, buttons })` in `@arcane/runtime/input` names actions of an input map, and the page of a browser build shows a cross and buttons for them beside the picture. They press the keys of the actions, so nothing else in a game changes. The page draws a game smaller where there is less room than 800 by 600 pixels. `setMinViewport()` changes that size. A native window is not changed. `setMaxPixelRatio(1)` draws no more pixels than the game has, 2 to 9 times fewer than the screen of a phone, with softer edges. There is no limit unless a game sets one. See [Phones](docs/browser.md#phones), the gatehouse, breakout and the platformer
- **Play the page** — `node runtime/browser/play.mjs dist/web` opens a build in Chromium with the size, notch and fingers of a phone, plays steps and takes pictures. A script can play a whole game frame by frame with `openPage()`. See [the guide](templates/default/docs/testing.md#play-the-page)
- **On the home screen** — a browser build has a manifest with the title of the game, and `--icon art/icon.png` gives it a picture, so a phone opens it without the bars of the browser. See [the guide](docs/browser.md#on-the-home-screen)
- **A stick for the thumb** — `setTouchControls(input, { stick: "left", buttons })` shows a stick in place of the cross. For the game it is the left stick of a gamepad, so `getActionValue()` says how far it is pushed. See [the guide](templates/default/docs/input.md#a-stick)
- **A button that lights up** — `setTouchControls(input, { buttons, lit: ["pickUp"] })` shows on a phone what can be done now
- **The page has the color of the game** — what is around the picture, beside the notch and behind the buttons, has the color of `setBackgroundColor()`. It was a dark blue that no game could choose
- **Smooth textures from code** — `uploadRgbaTexture(name, w, h, pixels, { filtering: "linear" })`, as for `loadTexture()`. It had only hard pixels
- **`isLeaving()`** — true in one last frame when a page is hidden or closed, or the window is closed, so a game can save and pause in it. A page in the background gets no frames, and nothing said so
- **What a page knows about the player** — `isTouchDevice()` is true on a phone from the start, and elsewhere from the first touch on. `prefersReducedMotion()` passes on the setting of the system. A native window does not know it
- **`getTypedText()`** — the text typed this frame, with Shift, the keyboard layout and key repeat applied. Use it for text entry instead of polling every letter. `InputOverride` has a matching `typedText`

### Added: sound

- **`delay` of a sound** — `playSound(note, { delay: 400 })` starts it 400 milliseconds later. The sounds of one frame keep time with each other, so a tune can be played note by note

### Changed

- **Paths are found faster** — with `diagonal: true`, `findPath()` looks at half as many tiles or fewer, because its new estimate `"octile"` knows what a diagonal step costs. On random paths over caves, rooms, trees and mazes of 64 to 256 tiles, half as many take over 2 ms. A path of nine tiles on a map of 256 × 256 takes 0.002 ms and not 0.12, because the search no longer prepares the whole map. This holds for hex maps, places and stacked floors too, whose paths stay the same step for step
- **`corners` of `findPath()`** — `"around"` keeps wide bodies away from corners, `"squeeze"` goes between two walls. See [the guide](templates/default/docs/grids.md#grid-pathfinding-a)
- **Large levels are generated without a long stop** — `generate()` copied the whole grid before every tile. 64×64 cells with 16 kinds of tiles took 6.7 seconds and 3.9 GB of memory, and now take 10 milliseconds and 91 MB for the whole process, measured in Node. The [guide](templates/default/docs/procgen.md#how-large-a-level-can-be) says which sizes are practical
- **Nine demos moved to `step`** — asteroids, character controller, gamepad platformer, hex strategy, isometric dungeon, menu flow, platformer, roguelike and tower defense. Real-time ones run on fixed ticks. They play as before, except: the dash of the gamepad platformer now moves the player, a game of menu flow now ends when its time is over and shows the best score of all games, and shots in asteroids leave one tick earlier. Demos that only draw give agents probes. Card battler, sokoban, breakout and the roguelike encounter run on it too, and P pauses breakout. `createBattlerGame()`, `buildMove()` and `stepEncounter()` are gone, and `launchBall()` takes the launch angle instead of drawing it
- **Isometric dungeon** — W, A, S and D walk. The demo no longer takes the input away for its first four seconds to run a camera test. That test held a key which the demo did not read, so it measured nothing. It is now [camera-stop.test.ts](demos/isometric-dungeon/camera-stop.test.ts)
- **The guides of a new project** — `AGENTS.md` has 3.7 KB instead of 15.9 and is all that a change of one rule needs. `HANDOFF.md` is new, a form for what the next one must know, which is corrected in place and does not grow. Building a game is in `docs/building.md`, drawing in `docs/drawing.md`, recordings and questions in `docs/recordings.md`, and the reading list for each genre at the end of `docs/game-patterns.md`. [Taking over](templates/default/docs/taking-over.md) is new: how to change a game that already works. Look, keep a baseline without a window, change one thing, explain every difference, migrate saves, hand over
- **A missing image is pink** — in a window and in a browser. Nothing was drawn before. The terminal says where the file was looked for and where paths start. Tests read no images, so nothing changes there
- **`console.log` in a new project passes the type check** — it always printed in tests. For an older project, add `"runtime/env.d.ts"` to the `include` of `tsconfig.json`
- **Saves of a game on `step` in one place** — `createWorldSaves(game, { version, migrations })` gives save slots, texts and hot reloads one list of migrations for the state alone, and checks the invariants. `registerAgent({ saves })` takes it. Games had to write each migration twice. Structured projects have it in `src/saves.ts`, with S and L as keys and a test that loads an old save. See [Saves](templates/default/docs/saves.md#a-game-on-step)
- **Questions about the rules need no played runs** — `arcane explain`, `impact` and `understand` play random games for the answer, if `registerAgent()` gets no `evidence`. `draw: (state) => …` shows them which fields reach the screen. Structured projects no longer have `src/evidence.ts`. See [Agent tooling](docs/agent-tooling.md)
- **`revision` is optional** — in `defineGame()` and in invariants. It is for games that keep recordings or failures in files. A recording that plays differently is noticed without it
- **What an upgrade can delete** — [a search and a table](docs/upgrading.md#5-delete-what-the-engine-does-now) of code that games had to write and the engine now has
- **New projects have `tools/`** — for scripts that make assets, with settings of their own. `arcane check` looks at them too, without a network as well. Then what comes from Node may be anything, and it says how to get the types. See [Pictures from your own script](templates/default/docs/assets.md#pictures-from-your-own-script)
- **`arcane check` finds images and sounds that do not exist** — it starts the game without a window, plays one frame, and compares what the game asked for with its folder. A wrong name of a sound used to show only in the terminal of the window
- **Scripts in Node can import the game** — `node --import ./runtime/node.mjs tools/measure.ts` finds `@arcane/runtime`, also in workers. See [Rules in Node](templates/default/docs/testing.md#rules-in-node)
- **New projects have `src/assets/`** in place of `assets/`, because paths start at the folder of the entry file. So `loadTexture("assets/hero.png")`, as in every example, finds the file. Old projects go on as they are
- **Requests of agents are answered before a frame** — so the frame shows what they did. They used to run between drawing and display, so a picture asked for right after an action showed the game before it

### Fixed

**Drawing**

- **No window on some graphics drivers** — every game ended at the start with `Parent device is lost` on Mesa's lavapipe and on SwiftShader, because of one shader. The built-in font showed filled boxes instead of glyphs on SwiftShader
- **Dark edges of text** — a thin dark line lay between letters and an outline of the same color, and around all text in light colors, because soft edges were mixed with black. Small light text on a dark ground looks slightly bolder now
- **Tilemaps cut off** — `drawTilemap()` drew only the tiles within 400 by 300 pixels of the camera corner, a quarter of the default window, and `drawIsoTilemap()` with a camera only the upper left quarter. Both now fill the window at any size, zoom and camera bounds
- **Tilemaps** — tiles and sprites on the same layer keep the order in which they were drawn. Tiles used to come first. Animated tiles also move in a plain `drawTilemap()`. `drawLayeredTilemap()` uses the `opacity` of the layer and `setLayerOpacity()`
- **Render targets** — sprites, text, tilemaps, shapes and SDF drawn between `beginRenderTarget()` and `endRenderTarget()` go into the target. They used to land in the window. `(0, 0)` is its top-left corner, as documented. Several targets of different sizes in one frame each keep their own scale
- **Dark HUDs** — scene lighting and global illumination no longer affect screen-space text, bars, panels, sprites and shapes. HUD text was nearly black in dark scenes. Post-processing still applies to the whole frame. Sprite shadows, `drawNineSlice()` and `drawTypewriter()` follow `screenSpace` and `withScreenSpace()`, and screen-space sprites and text are several times cheaper to submit
- **Tiled sprites** — `drawSprite({ tileW, tileH })` repeats the texture, also with a material or a custom shader, for render targets and in the browser. Only the first tile was drawn, and its last pixels were stretched over the rest
- **`drawPolygon()` fills shapes with dents** — an L, a star or a jagged rock came out with a wrong triangle across the dent, depending on the corner that the list began with. Edges must not cross
- **Scene nodes** — `applyToSprite()` drew sprites beside their rotated node, unless `originX` and `originY` were 0. If you moved sprites by hand to make up for it, stop doing so. Below a node with one negative scale, children and sprites turn the other way, as a mirror does. What hung from a rotated child ended up in the wrong place
- **Smooth images were too bright** — `loadTexture(path, { filtering: "linear" })` took the sRGB colors of the image for linear light, so a gray of 188 came out as 223. If you darkened an image to make up for this, use the original. Loading one image with `"nearest"` and with `"linear"` gives two textures. The second call used to return the first
- **Images that a GPU cannot hold** — a texture with a side of 0 or above 8192 pixels, or with the wrong number of bytes, is reported and left out. It used to end the game
- **`blendMode` with a `shaderId`** — did nothing. If you gave both to a sprite, it now looks different
- **Atlases from a loaded texture** — `createAtlasBuilder()` ignored its `textureId` and drew from an image that does not exist
- **Trails** — a trail without a texture was colored twice, so `rgb(100, 100, 100)` came out as 64
- **`spawnBurst()`** — emits exactly `count` particles. It used to lose some, or all when `duration` was shorter than a frame. Without a `textureId` it draws white particles. In tests it now has gravity and records its sprites

**Light**

- **Directional and spot lights** — `addDirectionalLight()` did nothing, and `addSpotLight()` was a small round glow, only with global illumination. Both now light sprites, text and custom shaders that call `light_at()`, and shade normal maps, in the window and in the browser. See [Lighting](templates/default/docs/rendering.md#lighting)
- **More than 8 lights** — a frame takes 16, spot and directional lights included. `addPointLight()` dropped the ninth without a word. The console now says once that there are too many. `clearLights()` also removes directional and spot lights
- **Global illumination** — light now travels as far as `cascadeCount` allows and stops at occluders on the way. Every compute pass used to run with the settings of cascade 0, and merging lost the distant light. Scenes with GI look brighter and cost more GPU time, mostly in the last cascade. A fractional `interval` leaves no gap, and `setGIQuality()` takes full effect while the game runs
- **GI position** — light and shadows from global illumination appear where the camera shows their sources, at any camera position and zoom. They used to land half a viewport too far right and down. Remove any offset you added to emissives or occluders to compensate

**Physics**

- **Fast bodies and thin walls** — from about 1,500 units per second, bodies could pass through a wall 2 units wide. They moved before anything looked for contacts, and a body that exactly touched a wall had no contact. Now contacts limit the speed first, and a box that comes flat at a wall no longer spins through it. [What is tested](https://github.com/jsvd/arcane/blob/v0.27.0/templates/default/docs/physics.md#solver-architecture)
- **Repeatable physics** — the same world stepped the same way now gives the same result, bit for bit, on one platform. Contacts used to be solved in a random order, so two identical worlds differed from the first step
- **Bodies that hung in the air** — bodies asleep on something, or hanging from a joint, stayed where they were when it was removed, moved away, or let them through after `setCollisionLayers()`. They now wake and fall. A body slower than 8 pixels per second for half a second stopped, also while falling, so with the default gravity of 9.81 anything dropped from rest hung in the air. The limit now shrinks with weak gravity, and without gravity only a body that hardly moves sleeps. What stands on a slow platform stays awake while it moves. Bodies that a joint holds together fall asleep together
- **Contacts that were not reported** — `getContacts()` left out a body that hit something and bounced off between two frames. It now covers every sub-step of `stepPhysics()`
- **Bodies and joints that were destroyed** — a second `destroyBody()` with the same ID freed the ID again, and the next two bodies shared it. It now does nothing. A joint stayed when one of its bodies was destroyed, and tied the other to the next body with that ID. It now goes with either body
- **A ball could disappear** — a circle whose center was exactly on the right or top edge of a polygon got the position `NaN`

**Sound and input**

- **Full sound pools** — a pool counted sounds that had long ended, so `policy: "reject"` silenced a sound for good after `maxInstances` plays. Each ended sound now makes room, and a rejected `playSound()` returns 0. It used to return an ID, as if the sound played. In tests, say which ended with `playFrame({ soundsEnded: [id] })`
- **`pan` in a window** — did nothing. It now sounds as in a browser, so a sound with one channel in the middle is 3 dB quieter than before. `lowPassFreq` mixed the two sides of a stereo file
- **Positions of finished sounds** — `updateSpatialAudio()` sent the position of every sound ever played with `playSoundAt()`, on every frame. It now sends the latest 256 and all loops. `stopAll()` forgets them
- **Keys** — `isKeyDown("a")` was false while Shift was held, and pressing A, then Shift, then releasing A left `"a"` down for good. Letters now keep their name, and a key that types another symbol with Shift answers to both, such as `"="` and `"+"`. `" "` now works as a name for Space. Keys and mouse buttons no longer stay down when the window loses focus
- **Text input in the UI showcase** — typed every letter twice, once in each case
- **Direction turning** — `rotateDirection()` and `oppositeDirection()` added to the enum value, which is not in compass order, so turning north by two steps gave west. Negative steps could also return a value outside the enum

**Saves and paths**

- **Damaged and overwritten saves** — file storage wrote over the save in place, so a crash or a full disk could destroy it. It now writes a temporary file and renames it over the save. Saving no longer replaces a save that cannot be loaded. A missing file read as an existing empty save, and failed writes were ignored. A save that could not be read, or was not UTF-8, looked empty to the host. It is now reported as `"storage-failed"`
- **Lost RNG in saves** — a save turned an RNG handle into `{}` and `NaN` into `null` and reported success. RNG handles now continue from their cursor, and a value that cannot be saved is refused with its path
- **Paths in save keys** — loading and deleting took keys such as `../x` and reached files outside the save folder. Every file operation now refuses such keys, and a save store reports the new reason `"invalid-key"`
- **Diagonal paths** — `findPath()` with `diagonal: true` and no `heuristic` could return a path longer than the shortest one

**`arcane dev`, `test` and agents**

- **Installing** — `cargo install arcane-engine` did not compile any more, for 0.26.1 either, since one of its dependencies has a newer version. It works again. With `--locked` it uses the versions that were tested
- **`arcane init` replaced files** — a `README.md`, `CLAUDE.md`, `.gitignore` or anything else that was in the folder and in the template was lost. Your files now stay as they are, and it lists them
- **A project of another version** — `arcane` says when the `runtime/` of a project is from another version than itself. An old project only got `Unsupported file type`, and `arcane test` said `Failed to load` without a reason. Both now give the cause, and `registerAgent()` names what it needs. `arcane new` in the folder of a game copied the `runtime/` of that game. It takes its own
- **Endless loops** — a frame that hangs is stopped after 2 seconds and the game pauses. The watchdog only set a flag that nobody could read, so the window froze for good
- **Hot reload** — on Linux, reading a `.ts` file counted as a change. Each reload reads the files, so one read reset the game about once a second until exit. The camera, lighting, global illumination, custom shaders and effects start over. They used to keep the values of the old code. Sounds went on playing with the old code, and solid textures, fonts, render targets and sound data of every revision stayed in memory
- **Frames that throw** — `arcane dev` said only `Script execution failed`. It now gives the error and its place. A frame that throws every time printed it and wrote a file to `.arcane/snapshots/` on every frame. Both now happen once per error, and one revision of the code saves at most 10 files. A frame that throws no longer leaves its sprites for the next one
- **Type checks** — `arcane test` checks types once for each project, and no longer once for each test file. It prints error paths from the project folder, and the name of a single test file that it was given. `arcane dev`, `test` and `check` passed settings that TypeScript 7 rejects and TypeScript 5 failed on engine code. Files without a `tsconfig.json` are now checked with the engine's own settings, strict mode included, and relative paths work
- **Type declarations** — `shakeCamera`, `flashScreen`, `drawScreenFlash`, `drawCircle`, `drawLine`, `rgb`, `Color` and others that `@arcane/runtime/rendering` passes on, `SdfVec2` and `InputOverride` worked when the game ran, but the type check refused them. The declarations in `types/` name the types they take from other modules. TypeScript used to read them as `any`. `runtime/env.d.ts` declared `setTimeout`, `clearTimeout` and `crypto.getRandomValues`, which do not exist in `arcane dev` and `arcane test`
- **`@arcane/runtime/testing` in projects** — it only gave `describe`, `it` and `assert`. Importing anything else, such as `createTASSession` or `assertSpriteDrawn`, failed to load
- **Wrong answers without a window** — `getCamera()`, `screenToWorld()`, `getTile()` and text sizes now give the same answer in tests as in a window. They used to return zeros or other defaults, and every texture had ID 0
- **Agents** — `simulate_action` over MCP always answered `Unknown action`. A thrown error is reported with its message instead of `Agent eval failed` alone. Error bodies and error snapshots are valid JSON. Quotes, braces and newlines in names, arguments, paths and request ids are no longer cut off or cause syntax errors. `--inspector` no longer writes its port to `.arcane/mcp-port`
- **Commands in a pipe** — `arcane test | head` and every other command that prints crashed when the reader closed the pipe. They now end quietly

**macOS and Windows**

Both were [tried](docs/audits/engine-guarantees.md#macos-and-windows) for the first time, on GitHub's computers.

- **Projects on Windows** — every import from `@arcane/runtime` failed there, so no command could run a project. The same happened on every system in a folder with `#` in its name. 0.26.1 still has this
- **Type checks on Windows** — `tsc` was never found, so `arcane check`, `test` and `dev` skipped them with a warning
- **Names of new projects** — `arcane new games/hunt` wrote the whole path as the name into `package.json`, the MCP settings and the title. With the backslashes of Windows those files were not JSON. The project is now called `hunt`
- **Asset catalog: getting a pack** — every download failed with `Downloaded file is not a valid ZIP`, because kenney.nl refuses programs. The catalog now opens the page of the pack in your browser, and you drop the zip file that you download there onto it. Packs that you already have stay
- **Asset catalog on Windows** — packs were kept in `\tmp`, could not be extracted, and pictures in subfolders were not found
- **Gray texels of normal maps on Apple's chips** — `rgb(128, 128, 128)` stands for no direction and counts as flat. The chip does not get exactly zero for it, so such texels leaned to a side
- **Line ends in new projects** — a `.gitattributes` keeps Git for Windows from changing them, because `runtime/assets/build.mjs` compares bytes

**Demos**

- **Coins out of reach** — the platformer could not be won, because the platform with the fourth coin was out of reach, and with it the coins at the top and on the left ledge. It hangs 40 lower now. In the gamepad platformer no coin could be reached: a jump was 74 high and the first platform hangs 100 up. The jump is as strong as in the platformer now, and the last platform hangs 100 nearer

### Security

- **Debug servers were open to the network** — the MCP server, which is on by default, and the HTTP inspector accepted requests from other machines and from any web page. They could run game actions, run tests and reload. Both now listen on 127.0.0.1 only and refuse requests with a foreign `Host` or `Origin`. The catalog browser had the same hole for web pages. There is no option to expose them
- **Catalog files** — `arcane catalog` served any file that the user could read, for paths with `..` or an absolute path in `/sprite/` and `/audio/`. `/pack-files/` listed images elsewhere. All three now stay inside the folder of the pack, also for encoded paths and symbolic links

### For people who change the engine

- **How APIs change** — until 1.0 a change may break an API, with a **Breaking** line here that names the replacement. The old promise of a deprecation phase was not kept by any recent change. See [API design](docs/api-design.md#changing-a-public-api)
- **One host interface** — all engine code reaches Rust through `runtime/host/`. See [Architecture](docs/architecture.md#hosts-runtimehost). 40 internal Rust operations are gone: camera, tilemap, font and per-shape calls that a frame now carries as data, and physics snapshots, which no game could call and whose format lost joints, sleep and rotation. So is the Rust particle simulation, which only `spawnBurst()` used. The burst now runs in TypeScript, the same way in a window and in tests
- **Checks** — `node scripts/verify.mjs` runs the checks of CI, says what was skipped, and fails if one of them does. `node scripts/check-parity.mjs` plays whole games in Node and in embedded V8 and compares every tick. CI compares the invariants, the inputs, limits, assumptions and results of the required checks with a reviewed copy. Anything removed, narrowed or stale is a warning on the pull request, and a required check that times out fails. See [Reviewing promises](docs/reviewing-promises.md) and [What a check shows](docs/verification.md), which says which evidence supports which claim
- **Checks on macOS and Windows** — `node scripts/verify.mjs` works there too, and a workflow runs it on both when Rust code changes. `smoke-demos.sh` is `smoke-demos.mjs` now
- **Guides** — `scripts/check-guides.mjs` type-checks their examples and compares links, modules, commands and options with the engine. About 170 lines did not fit it and are corrected, most of them for SDF shapes, which take points as `{ x, y }` and a glow with `spread`. Others were gamepads, the mouse in UI widgets, hex tilemaps, polygon bodies, particle gravity, scene transitions and a camera whose origin is the center. [Coordinates](templates/default/docs/coordinates.md#where-a-world-point-lands) says where a world point lands on screen, and `node scripts/check-camera-window.mjs` checks it in the pixels of a window. Guides that promised more than was tested are corrected too. Among them: fast bodies in rigid body physics can pass through thin walls
- **Releases** — `scripts/bump-version.sh` works on Linux and also updates the declarations. `node scripts/check-version.mjs` compares the version in both crates, their dependency, `Cargo.lock`, the runtime and the declarations, and before a release looks for the notes and the tag. `node scripts/build-pages.mjs` builds a page with playable demos
- **Headless check** — `cargo check --no-default-features` checked a build with the renderer, because the CLI turns it on. The guides now use `cargo check -p arcane-core --no-default-features`
- **Two pilots, optional** — a money transfer written as data runs in a game, and `node scripts/prove-transfer.mjs` proves its promises with Z3 for any balances and any number of accounts. Deleted guards give counterexamples that play through `step`. See [the pilot](docs/audits/verified-transfer.md). Kani shows that a ball against any triangle never gives `NaN`, up to 10¹⁸. See [the pilot](docs/audits/rust-model-checking.md). The recommendation for both is not to build on them yet

## [0.26.1] - 2026-03-03

### Fixed
- **Direction export crash** — `Direction` was a type-only alias re-exported as a value, causing V8 module loader to fail on scaffolded projects importing from `@arcane/runtime/input`

### Changed
- **Asset catalog preview** — sprites 32px or smaller now render at 192px preview (was 96px), making small pixel art easier to inspect

## [0.26.0] - 2026-03-03

### Added
- **Live debug session** — `createDebugSession()` with per-frame probes, scripted input injection, measurement windows, and analysis helpers (`detectJumps`, `maxDrift`, `isStable`) for programmatic runtime debugging
- **Debug script builder** — fluent DSL (`debugScript().holdKey("d", 60).release().measure("post-stop", 180, "camera").build()`) for composing input injection sequences with wait, measure, log, and completion callbacks
- **Input override layer** — `setInputOverride()` / `clearInputOverride()` intercept keyboard, mouse, and button queries to return synthetic values; enables headless input injection without Rust changes
- **Action map override support** — default input poller routes through the override layer so `isActionDown()` respects injected input automatically

### Changed
- **Isometric dungeon camera test** — rewritten from 150-line ad-hoc state machine to ~30 lines using the debug session API

### Fixed
- **Camera smooth follow convergence** — added 120 units/sec minimum approach speed to prevent sluggish final-pixel convergence from exponential smoothing decay
- **Camera sub-pixel jitter** — internal `_smoothCamX/_smoothCamY` tracking avoids `getCamera()` rounding feedback loop that caused delayed 1px jumps at rounding boundaries
- **Camera snap threshold** — bumped from 0.1 to 0.5 for sub-pixel mode to prevent 188-frame settle times

## [0.25.2] - 2026-03-02

### Added
- **`/ci-check` skill** — automated GitHub Actions CI status checking, error diagnosis, and fix suggestions; identifies common patterns (type conflicts, test mismatches, stale declarations) and recommends remediation

### Changed
- **Template scaffolding** — updated to recommend `/start`, `/check`, `/sprite`, `/sound` skills in agent environments (Claude Code, Cursor, etc.) instead of raw `arcane dev` commands
- **Agent environment terminology** — use inclusive language across documentation to acknowledge multiple AI-native development tools (Claude Code, Cursor, etc.) support the same skill format
- **MCP troubleshooting** — updated template guides to reference `/start` and `/check` skills for error resolution instead of manual terminal commands

## [0.25.1] - 2026-03-01

### Added
- **Camera rounding control** — `setCamera(x, y, zoom, { disableRounding: true })` option to eliminate micro-adjustment artifacts in smooth camera follow, critical for jitter-free isometric games
- **Direction mapping helper** — `mapScreenDirectionToSprite(moveX, moveY, options)` with `'screen-aligned'` (WASD follows keyboard) and `'grid-aligned'` (isometric tile directions) modes; includes `Direction` enum and utilities (`directionName`, `oppositeDirection`, `rotateDirection`)
- **Isometric game development guide** — comprehensive `docs/isometric-games.md` covering coordinate systems, camera patterns, depth sorting, tile sizing, complete working example, common pitfalls, and performance tips

### Fixed
- **MCP capture_frame file size** — auto-downscaling algorithm ensures PNG output never exceeds 10MB; scales from 0.1x to 1.0x with stderr logging of actual reduction; prevents 20MB limit errors in Claude sessions
- **capture_frame region support** — HTTP and MCP parameter parsing for optional rectangular region (regionX, regionY, regionWidth, regionHeight) to isolate specific areas of the game

## [0.25.0] - 2026-03-01

### Added
- **Multi-cell sprite selection** — catalog sheet viewer now supports click-and-drag to select rectangular regions of contiguous grid cells for non-square sprites; stores correct pixel width/height, shows combined preview, auto-replaces overlapping selections
- **~30 new asset packs** — expanded catalog.json with additional Kenney packs (platformer, shooter, puzzle, UI, nature, vehicles, and more)

### Fixed
- `arcane test` type checking no longer requires `@types/node` to be installed; ambient `runtime/env.d.ts` provides type declarations for shared globals (`console`, `crypto`, `setTimeout`, `node:test`, `node:assert`)

### Removed
- Stale `packages/` directory (deprecated npm packages)
- Stale `mcp/` directory (superseded by built-in `arcane catalog`)
- Root-level convenience scripts (consolidated into `scripts/`)

## [0.24.0] - 2026-03-01

### Added
- **TAS bot session** — `createTASSession()` wraps a pure update function with frame stepping, named checkpoints (save/load), isolated branching, and BFS goal search (`findInput()`) for deterministic gameplay exploration
- **Input sequence builder** — `inputSequence()` fluent DSL for constructing frame-by-frame input: `.hold()`, `.press()`, `.combo()`, `.wait()`, `.click()`, `.repeat()`, `.append()`
- **Recording serialization** — `serializeRecording()` / `deserializeRecording()` for persisting replay recordings as JSON

### Fixed
- Asset skill files now use built-in `arcane catalog` instead of external tool references
- README doc links use absolute GitHub URLs for correct rendering on crates.io and npm

## [0.23.1] - 2026-02-28

### Added
- **`ctx.vpW` / `ctx.vpH`** — shorthand viewport dimensions on the frame context; eliminates the `getViewportSize()` call at the top of every `onFrame` callback

### Fixed
- **Demo regressions** — `isometric-dungeon` crash (`getViewportSize` import removed by cleanup agent), `hex-strategy` camera clipped to top-left (coordinate system migration), mouse clicks broken in `juice-showcase` / `hex-strategy` / `isometric-dungeon` / `menu-flow` (`isKeyPressed("MouseLeft")` → `isMouseButtonPressed(0)`)
- **`shader-showcase`** — `setBackgroundColor` called with three positional args instead of `{r,g,b}` object; `drawText` called with options object as first arg instead of `(text, x, y, options)` positional form; `color` field renamed to `tint` with `Color` object instead of array
- **Stale declarations** — `rendering.d.ts` regenerated after `stopSound` JSDoc/signature update from legacy code cleanup
- **Legacy code removal** — removed ~250 lines: `op_draw_sprite` fallback, `op_play_sound` / `op_stop_sound` legacy ops, `legacy_sinks` HashMap and `PlaySound`/`StopSound` audio commands
- **Template** — removed stale `autoCamera: false` from scaffolded `visual.ts` (option removed in 0.23.0 coordinate system change)

### Changed
- All demos updated to use `ctx.vpW` / `ctx.vpH` instead of `getViewportSize()` inside frame callbacks

## [0.23.0] - 2026-02-28

### Added
- **`spawnBurst(x, y, opts)`** — self-destructing particle burst with automatic Rust emitter lifecycle management; emits `count` particles over `duration` seconds then cleans up when all particles die. Replaces ~70 lines of manual emitter bookkeeping.
- **`getManagedBurstCount()`** — returns number of active managed bursts (for testing/debugging)
- **`trackTarget(getTarget, opts)`** — declarative camera tracking; set once, runs automatically each frame via `createGame()`. Accepts `zoom` as number or getter function. Replaces per-frame `followTargetSmooth()` boilerplate.
- **`stopTracking()` / `isTracking()`** — control and query declarative camera tracking state
- **`withScreenSpace(fn)`** — push/pop screen-space context so all draw calls inside default to `screenSpace: true`. Explicit `screenSpace` on individual calls always wins. Wired into `drawSprite`, `drawText`, all 4 UI primitives, and all 10 shape functions.
- **`isScreenSpaceActive()`** — query whether a `withScreenSpace` context is active
- **`drawBody(bodyId, opts)`** — draws a sprite centered on a physics body's position/rotation; simplifies the common `getBodyState()` + `drawSprite()` pattern
- **Auto-clamp delta time** — 250ms hard cap in Rust; optional `maxDeltaTime` in `GameConfig` for per-game tighter caps

### Changed (BREAKING)
- **Coordinate system now top-left origin** — `(0, 0)` is the top-left corner of the screen, matching web canvas, Unity 2D, and Godot conventions. Camera position represents the viewport's top-left corner in world space. `autoCamera` option removed from `createGame()`. All screen↔world math simplified. All demos and documentation updated.
- **`sdfOffset` / `sdfRepeat` now take Vec2** — `sdfOffset(shape, x, y)` → `sdfOffset(shape, {x, y})`; `sdfRepeat(shape, x, y)` → `sdfRepeat(shape, {x, y})` for consistency with the rest of the SDF API

### Fixed
- **Physics bounce** — restitution combining changed from `min()` to `max()` so the bouncier surface wins (matching Box2D/Rapier). Fixed speculative contact bias cancelling out bounce impulse.
- **Glow shader** — moved spread→intensity conversion from WGSL to TypeScript layer; shader uses clean `exp(-d * intensity)` formula

### Removed
- **Legacy physics solver** — removed single-contact solver (~250 lines); manifold solver (TGS Soft) is now the only path

## [0.22.0] - 2026-02-28

### Added
- **Texture filtering modes** — `loadTexture()` accepts optional `filtering` parameter: `"nearest"` (default, pixel-perfect) for pixel art and UI, `"linear"` (smooth, blended) for gradients and photos
- **Asset catalog expansion** — 23 additional Kenney asset packs added to `arcane catalog` browser

### Changed
- **Unified sprite API** — `drawColorSprite()`, `drawParallaxSprite()`, and `drawTiledSprite()` merged into `drawSprite()`. Use `color:` for solid-color sprites, `parallax:` for depth scrolling, and `tileW:`/`tileH:` for repeating textures. The old functions and their types (`ColorSpriteOptions`, `ParallaxSpriteOptions`) have been removed.
- **Catalog view unification** — `arcane catalog` now supports both sprite sheets and individual sprite galleries in a single unified interface

### Fixed
- **Asset path resolution** — paths now resolve relative to the entry script's directory instead of current working directory; demos can have their own `assets/` directories and work regardless of where the command is run from

## [0.21.0] - 2026-02-27

### Added
- **`drawBurst(x, y, options)`** — one-shot particle burst convenience function; creates emitter, spawns particles, draws, and cleans up automatically
- **`drawContinuous(id, x, y, dt, options)`** — persistent particle stream with automatic emitter management; useful for jetpacks, torches, trails
- **`stopContinuous(id)`** — cleanup for continuous particle effects
- **`drawTiledSprite(opts)`** — repeating texture primitive for backgrounds, floors, walls; extends UV coordinates to tile seamlessly
- **`arcane screenshot <output.png>` command** — capture current frame via MCP `capture_frame` tool; requires active `arcane dev` session
- **Unified "arcane" import namespace** — `import { drawSprite, createStore } from "arcane"` works instead of individual `@arcane/runtime/*` paths
- **KeyName normalization** — `isKeyDown()` and `isKeyPressed()` accept multiple formats: `"a"`, `"KeyA"`, `"Digit1"`, `"ArrowUp"`, `"F1"`

### Changed
- **Vec2 API unified** — all SDF functions now use `{x, y}` objects instead of `[x, y]` tuples for consistency and discoverability
- **SDF glow semantics** — `glow(color, spread)` replaces `intensity` parameter; higher spread = bigger glow (intuitive)
- **Asset path resolution** — always relative to current working directory instead of entry file parent; eliminates `../assets` confusion
- **Import map** — `"arcane"` alias added alongside `@arcane/runtime` and `@arcane-engine/runtime`

### Fixed
- **SDF glow compilation** — missed `intensity` → `spread` property access in WGSL generation
- **Test suite** — `arcane-simple.test.ts` now skips in Node (V8-only); all 2160 Node tests pass

## [0.20.0] - 2026-02-27

### Added
- **`arcane catalog` command** — visual browser UI for browsing, previewing, and selecting CC0 game assets from Kenney.nl packs; persistent shopping cart via localStorage lets you pick sprites from multiple packs in one session; sheet file selector dropdown defaults to tilemap files instead of Preview.png; outputs JSON selection for `/sprite` skill code generation
- **`capture_frame` MCP tool** — captures the current rendered frame as a PNG for visual debugging
- **`/release` auto-version** — release skill auto-determines minor vs patch bump when no version argument is given

### Changed
- **`/sprite` skill** — updated for multi-pack cart output; supports both single-object and array JSON formats; documents gallery vs sheet sprite types

## [0.19.2] - 2026-02-27

### Added
- **`/start` skill** — scaffolded projects include a `/start` skill that detects a running `arcane dev` instance via MCP port file or launches one automatically

### Changed
- **Scaffold Input pattern** — template `game.ts` now ships with an `Input` type and `tick()` accepts `input: Input = {}` by default, so adding input fields doesn't break existing call sites
- **Scaffold iteration cycle** — AGENTS.md step 3 now references `/start` instead of manual `arcane dev` instructions

## [0.19.1] - 2026-02-27

### Added
- **`@arcane-api` agent** — conversational API expert agent in scaffolded projects (`.claude/agents/arcane-api.md`); answers "how do I...?" questions, recommends patterns, warns about gotchas

### Changed
- **Scaffold AGENTS.md** — trimmed redundant Quick Start section, coordinates table, and file table for a leaner agent guide

### Fixed
- **`generate-declarations.sh`** — portable `sed -i` usage (works on both macOS and Linux)
- **Release skill** — corrected `--body` → `--notes` flag for `gh release create`

## [0.19.0] - 2026-02-27

### Changed
- **API renames** — 6 functions renamed for clarity: `createEmitter` → `spawnEmitter`, `getAllParticles` → `getAliveParticles`, `removeBody` → `destroyBody`, `stopTween` → `cancelTween`, `simulate` → `simulateAction`, `addFrameEvent` → `onFrameEvent`
- **Scaffold template** — `config.ts` now ships with live `ZOOM` and `BG_COLOR` exports instead of being entirely commented out; `visual.ts` imports from config
- **Declaration filtering** — generated `.d.ts` files now exclude internal `_`-prefixed helpers and test reset functions; ~37 lines removed across 6 modules

### Removed
- **`arcane add` command** — recipe installation CLI removed; LLM agents generate equivalent code from `types/*.d.ts` API declarations
- **Recipe system** — `recipes/` directory (5 recipes, 29 files) removed from repository and scaffold bundle
- **`docs/recipe-guide.md`** — recipe authoring guide removed
- **`bfrpg-crawler` demo** — removed; its features (turn-based combat, equipment, multi-floor dungeon) are covered by the roguelike and wfc-dungeon demos
- **~15 internal helpers** hidden from public API via `_` prefix (e.g., `consumeHitstopFrame`, `clearPlaceholderCache`, `getNineSliceSpriteCount`)

## [0.18.0] - 2026-02-26

### Changed
- **SDF function names** — all 28 SDF shape/composition/transform/modifier functions now use `sdf` prefix at the definition site (`circle` → `sdfCircle`, `union` → `sdfUnion`, `offset` → `sdfOffset`, etc.). This fixes the generated `.d.ts` declarations which previously exported wrong names due to barrel export alias mismatch.
- **Effect preset names** — all 8 shader effect factories now use `Effect` suffix (`outline` → `outlineEffect`, `flash` → `flashEffect`, `glow` → `glowEffect`, etc.)
- **Barrel export cleanup** — `runtime/rendering/index.ts` no longer uses `as` aliases; source names match public API names directly
- **Template docs trimmed** — topic guides in `templates/default/docs/` reduced in size, AGENTS.md slimmed from 567 to 281 lines

### Fixed
- **`juice.ts` runtime bug** — `impact()` sound playback called `op_play_sound_ex()` with wrong argument signature; replaced with public `playSound()` API
- **`audio.ts` JSDoc** — removed wrong "Returns 0 in headless mode" from `playMusic()`; fixed `stopSound()` param description
- **`text.ts` JSDoc** — replaced `rgb()` calls in examples with inline `Color` objects (no extra import needed)
- **Generated `.d.ts` accuracy** — declarations now export correct function names matching the public API
- **`docs/sdf-shapes.md`** — updated ~150 function references to use new names

### Removed
- **`types/cheatsheet.txt`** — removed from generation script and template; per-module `.d.ts` files with JSDoc are the primary API reference

## [0.17.1] - 2026-02-26

### Fixed
- **Repository URLs** — corrected all GitHub links from wrong org to `jsvd/arcane` across Cargo.toml, package.json, READMEs, issue templates, skills, and asset references
- **Cargo.toml cleanup** — deduplicated `repository` and `homepage` into `[workspace.package]`
- **Removed placeholder issue link** in radiance.rs (`issues/XXX` comment)
- **Issue template** — fixed dead link to `examples/` (now correctly points to `demos/`)

## [0.17.0] - 2026-02-25

### Added
- **Shader authoring experience** — three-tier shader system for custom visual effects
  - Auto-injected built-in uniforms: `time`, `delta`, `resolution`, `mouse` — no per-frame boilerplate for time-based effects
  - Named uniform API: `createShader()`, `setShaderUniform()`, `getShaderUniformNames()` — define and update shader parameters by name
  - 8 effect preset factories: `outline()`, `flash()`, `dissolve()`, `pixelate()`, `hologram()`, `water()`, `glow()`, `grayscale()` — one-liner shader effects with sensible defaults
  - Shader showcase demo (`demos/shader-showcase/`)
  - Shader documentation (`templates/default/docs/shaders.md`)

### Fixed
- **Rust particle rendering** — double-alpha application, premature emitter cleanup, lost trail color
- **Screen-space/parallax jitter** when camera bounds are active — clamped position not synced to HUD layer
- **Parallax demo HUD text flickering** — text drawn with wrong coordinate space
- **Explosion particles infinite spawn** in demo + breakout ball not bouncing
- **Platformer demo zoom** — was 0.1x instead of 1.0x
- **Screen-space HUD jitter** from camera interpolation leaking into screenSpace sprites

## [0.16.1] - 2026-02-24

### Added
- **`arcane check` command** — fast type-checking without running tests; catches silent hot-reload failures
- **`/check` skill** — scaffolded projects include skill for proactive type checking
- **PostToolUse hook** — auto-runs type check after file edits in scaffolded projects

### Changed
- **Scaffold files now self-contained** — no cross-file import dependencies that break when agents modify code
  - `game.ts`: minimal GameState with just `rng`, no external imports
  - `visual.ts`: inlined ZOOM/BG_COLOR, commented camera follow
  - `config.ts`: all exports commented (template examples only)
  - `game.test.ts`: minimal test without signature assumptions
- **AGENTS.md visual guidance** — enriched Quick Start with starfield, layered glows, particle trails; added Visual Depth Techniques and Visual Composition sections with shape variety examples
- **Tips section deduplicated** — removed advice that overlapped with Common Mistakes

### Fixed
- **AGENTS.md accuracy errors** — `setBackgroundColor` example no longer divides by 255 (rgb() already returns 0-1 floats); `rgb()` call moved outside onFrame to avoid GC
- **Iteration cycle numbering** — was 1,2,4,5; now correctly 1,2,3,4,5

## [0.16.0] - 2026-02-24

### Added
- **SDF Rendering Pipeline** — full signed distance field rendering system for procedural 2D graphics
  - 8 primitive shapes: `circle`, `box`, `roundedBox`, `triangle`, `star`, `heart`, `line`, `polygon`
  - CSG operations: `union`, `smoothUnion`, `subtract`, `intersect`
  - Domain transforms: `offset`, `mirrorX`, `repeat`, `round`, `outline`, `outlineN`
  - Fill types: `solid`, `glow`, `gradient`, `solidOutline`, `cosinePalette`
  - Animation helpers: `pulse`, `spin`, `bob`, `breathe`
  - Layer constants: `LAYERS.BACKGROUND`, `LAYERS.GROUND`, `LAYERS.ENTITIES`, `LAYERS.FOREGROUND`
  - `sdfEntity()` for declarative SDF rendering, `createSdfFrame()` for frame management
  - Gradient scale parameter for correct gradient mapping on non-square shapes
  - fwidth-based adaptive anti-aliasing for crisp edges at any scale
- **AI Asset Generation Tooling** — MCP server for AI-powered sprite generation
  - Multiple backend support: Recraft V3, Imagen 3, DALL-E 3, Stable Diffusion
  - Automatic palette extraction and color quantization
  - Spritesheet grid generation and metadata
  - `/asset-generation` skill in scaffolded projects
- **SDF Demos**
  - `sdf-effects` — 9 unique SDF capabilities (fills, animations, domain transforms)
  - `sdf-scene` — complete platformer scene with mountains, clouds, trees, collectibles
- **SDF Documentation** — comprehensive guide in `templates/default/docs/sdf.md`

### Changed
- Scaffolded project docs updated with SDF guidance (juice.md, sdf.md)
- MSDF text showcase demo cleaned up (removed unused 515KB TTF font file)

## [0.15.1] - 2026-02-23

### Changed
- **`/sprite` skill rewritten** — visual selector workflow replaces text-based search; browse sprite sheets interactively before generating code

### Fixed
- **CI rust-cache** — bust stale cache causing rusty_v8 link failures

## [0.15.0] - 2026-02-22

### Added
- **SpriteAtlas runtime** — `loadAtlasFromDef()` and `createAtlasBuilder()` for loading sprite atlases with automatic UV normalization
  - Pixel coordinates in, normalized 0-1 UVs out
  - Tag-based sprite queries, animation support, centered drawing
  - `atlas.sprite()` generates ready-to-use `SpriteOptions`
- **`/sprite` and `/sound` agentic skills** — scaffolded projects include skills that search Asset Palace, download CC0 packs, and generate ready-to-use code
- **Placeholder sprites** — `drawPlaceholder()` for rapid prototyping without art assets

### Removed
- **`arcane assets` CLI** — removed due to stale catalog URLs; replaced by agentic skills and SpriteAtlas runtime

## [0.14.1] - 2026-02-21

### Added
- **Friction anchors** — persistent friction state for rock-solid stacking (TGS Soft Phase 5)
- Physics tuning parameters table in documentation

### Changed
- Enhanced JSDoc for soft constraint APIs with usage examples
- Improved `getManifolds()` documentation with code examples

## [0.14.0] - 2026-02-21

### Added
- **TGS Soft physics solver** — modern physics architecture with:
  - **Contact manifolds** with 2-point Sutherland-Hodgman clipping for stable stacking
  - **Soft constraints** with frequency (Hz) and damping ratio parameters
  - **Speculative contacts** for continuous collision detection (prevents fast object tunneling)
  - **`getManifolds()`** API exposes full contact point data for visualization
- **`createSoftDistanceJoint()`**, **`createSoftRevoluteJoint()`** — spring-like joints with configurable frequency/damping
- **Polygon bodies** — physics engine now supports arbitrary convex polygons
- **Constraint position correction** — joints maintain accuracy under load
- **Kinematic velocity** — `setKinematicVelocity()` for moving platforms
- **Headless GPU testing** — infrastructure for renderer unit tests without display
- **`hexVertices()`** helper — generates hex corner coordinates
- **Screen-space sprites** — `screenSpace: true` option ignores camera transform
- **`drawRectangle()`** — convenience shape for axis-aligned rectangles
- **Custom MSDF fonts** — load custom fonts via `loadFont()` with bmfont-xml atlases

### Changed
- **Layer-interleaved rendering** — sprites and geometry now render in correct depth order per layer
- **MSDF text rendering** — improved glyph crispness for bmfont-style atlases
- **Documentation refresh** — compressed and optimized for AI agent consumption
- **Physics playground demo** — polygon rotation, soft spring mode, contact visualization

### Fixed
- **Camera jitter** in `followTargetSmooth()` — floating-point accumulation issue
- **Revolute joints** — now work correctly with proper anchor handling
- **Seesaw anchor** — revolute joint pivot positioned correctly
- **MSDF shadows** — correct shadow offset and color rendering
- **MCP `run_tests`** — spawns subprocess instead of using agent protocol
- **Color validation** — clear errors for invalid color values

## [0.13.3] - 2026-02-21

### Added
- **`followTargetWithShake()`** — combines `getCameraShakeOffset()` + `followTargetSmooth()` into one call, eliminating 3 lines of boilerplate every game.
- **`drawAllParticles()`** — renders all alive TS particles as filled circles in one call, replacing the 5-10 line manual loop pattern. Optional `{ radius, layer }` overrides.
- **`WASD_ARROWS` input preset** — standard WASD + arrow keys + left gamepad stick + action (Space/Enter/GamepadA). Use with `createInputMap(WASD_ARROWS)` or extend via spread.
- **`autoSubsystems` in `createGame()`** — automatically calls `updateTweens(dt)`, `updateParticles(dt)`, `updateScreenTransition(dt)` before the user callback, and `drawScreenTransition()`/`drawScreenFlash()` after. Default: `true`. Eliminates 3-5 lines of ceremony per game.
- **Common Mistake #28** — manual subsystem updates are redundant when using `createGame()` (autoSubsystems is on by default).

### Changed
- **Scaffold template** — `visual.ts` frame loop simplified from ~20 lines to ~8 using new helpers. Uses `WASD_ARROWS` preset, `followTargetWithShake()`, and auto-subsystem updates.
- **Scaffold template** — `config.ts` adds `BG_COLOR` constant and color pre-computation guidance. `game.ts` adds `x`/`y`/`score` to `GameState` so template works out-of-the-box. `render.ts` demonstrates pre-computed colors and `hud.text` tint parameter.
- **Scaffold `coordinates.md`** — adds camera pattern quick-reference table, reorders examples to show centered-world first.

## [0.13.2] - 2026-02-19

### Fixed
- **Sprite rendering broken since v0.13.0** — bulk sprite batch (`op_submit_sprite_batch`) was never flushed to Rust before the renderer drew the frame, making all `drawSprite()`/`drawColorSprite()` calls invisible. Only geometry primitives (circles, lines) rendered. Fix: `_flushSpriteBatch()` now runs after the user callback in `onFrame()`.
- **Cross-platform cheatsheet sort** — `sort -u` in `generate-declarations.sh` was locale-dependent (macOS vs Linux CI), causing non-deterministic type ordering. Fixed with `LC_ALL=C sort -u`.
- **MCP hot_reload on closed window** — `hot_reload` tool now probes if the game window is alive before setting the reload flag, returning a clear error message instead of silently failing.

### Changed
- **AGENTS.md** — added Common Mistake #0 (arcane is a native binary, not npm) and MCP error recovery guidance.

## [0.13.1] - 2026-02-19

### Changed
- **AGENTS.md Development Workflow** — rewritten to teach iterative game building (layered playability: moving rectangle → core mechanic → one enemy → scoring → content → polish). Replaces generic "build iteratively" with concrete steps and 50-line verification cadence.
- **AGENTS.md file splitting** — concept-based boundaries (algorithms, domains, constant tables, rendering scopes) instead of line-count thresholds. Clarifies entities are data in arrays — split by what code does, not entity type.
- **AGENTS.md Quick Start** — particle imports now include `burstParticles`/`streamParticles` with guidance comment. Example uses self-contained inline state.
- **AGENTS.md particle tip** — recommends convenience functions first, `createEmitter()` for full control.

### Added
- **Common Mistake #25** — `burstParticles()`/`streamParticles()` use `color`, not `startColor` (which is for `createEmitter()`).

### Fixed
- **Template doc API signatures** — corrected `playMusic()`, `createPhysicsWorld()`, `createSolidTexture()`, `setEffectParam()`, GI and light APIs, and WFC `generate()`/`reachability()`/`generateAndTest()` to match runtime.
- **Template scaffold** — `getViewportSize()` moved inside frame loop (was incorrectly at module scope).

## [0.13.0] - 2026-02-19

### Added
- **GPU geometry pipeline** — dedicated wgpu `TriangleList` render pipeline for colored shapes (`GeometryBatch`, `geom.wgsl`). All shape primitives (`drawCircle`, `drawLine`, `drawTriangle`, `drawEllipse`, `drawRing`, `drawCapsule`, `drawPolygon`, `drawArc`, `drawSector`) now use GPU geometry ops instead of texture-based hacks. Renders after sprites via `LoadOp::Load`.
- **Rust-native particle simulation** — `op_create_emitter`, `op_update_emitter`, `op_get_emitter_sprite_data`, `op_destroy_emitter`. xorshift32 RNG, semi-implicit Euler integration, alpha decay, gravity. Packed float array readback for rendering.
- **Render-to-texture FBOs** — `createRenderTarget()`, `beginRenderTarget()`, `endRenderTarget()`, `destroyRenderTarget()`. Off-screen render targets usable as sprite textures. `RenderTargetStore` manages GPU resources with `RENDER_ATTACHMENT | TEXTURE_BINDING` usage.
- **Bulk sprite submission** — `op_submit_sprite_batch` packs all frame sprites into one `Float32Array` for a single op call.
- **Bulk physics readback** — `getAllBodyStates()` reads all body states in one op call instead of N individual calls.
- **Transform hierarchy** — `createNode()`, `setParent()`, `getWorldTransform()`, `applyToSprite()` for parent-child sprite relationships. Simple parent chain walk (no caching).
- **Component index** — `query()` now O(matching entities) instead of O(all entities) via maintained component index in `GameStore`.
- **Text layout** — `wrapText()`, `drawTextWrapped()`, `drawTextAligned()` with `TextAlign` enum.
- **Async asset loading** — `preloadAssets()`, `isTextureLoaded()`, `getLoadingProgress()`.
- **New shape primitives** — `drawEllipse()`, `drawRing()`, `drawCapsule()`, `drawPolygon()` via geometry pipeline.
- **MCP bridge auto-relaunch** — when `arcane dev` dies mid-session, the MCP bridge detects connection failure, relaunches the dev server, and retries the request. No more lingering tool calls.
- **Multi-file scaffold template** — `arcane new` now generates `config.ts`, `render.ts`, `game.ts` alongside `visual.ts` for better project structure.
- **Shapes showcase demo** (`demos/shapes-showcase/`) — demonstrates all geometry pipeline shapes.
- **Rust particle TS wrappers** — `createRustEmitter()`, `updateRustEmitter()`, `drawRustEmitter()`, `destroyRustEmitter()`, `updateAllRustEmitters()`, `setRustEmitterPosition()`, `getRustEmitterParticleCount()`.

### Changed
- Shape primitives (`drawCircle`, `drawLine`, etc.) rewritten to use `op_geo_triangle`/`op_geo_line` instead of `drawSprite`-based approaches. Significant GPU performance improvement for scenes with many shapes.
- Scaffold template AGENTS.md updated with iterative development guidance and multi-file patterns.

## [0.12.3] - 2026-02-18

### Added
- **Text alignment** — `drawText()` now accepts `align: "left" | "center" | "right"` option for horizontal alignment relative to the given x position. Works with both bitmap and MSDF fonts.
- **Color mutating functions** — `setAlpha(color, a)`, `setRgb(color, r, g, b)`, and `lerpColorInto(target, start, end, t)` for zero-allocation color manipulation in hot loops. JSDoc perf warnings added to `rgb()` and `withAlpha()`.
- **Global particle cap** — `setMaxTotalParticles(n)`, `getMaxTotalParticles()`, `getTotalParticleCount()` to enforce a memory ceiling across all emitters (default 10,000). Warns once at 80% capacity.
- **Frame profiler MCP tool** — `get_frame_stats` returns `{frame_time_ms, draw_calls, fps}`. Slow-frame warning (`>32ms`) printed to stderr automatically. Available via HTTP inspector at `/frame_stats`.
- **Hot-reload watchdog** — persistent watchdog thread detects stuck frames (>2s timeout), forces reload on next frame. MCP `hot_reload` tool bypasses blocked main thread directly via `AtomicBool`.
- **Circle texture batching** — `drawCircle()` now renders a single anti-aliased sprite instead of ~80 scanline sprites. New `uploadRgbaTexture()` API for uploading raw RGBA pixel data as textures.
- **Auto-assign free ports** — MCP and inspector servers automatically find free ports instead of failing on conflicts.

## [0.12.2] - 2026-02-18

### Added
- **`drawArc()` primitive** — draw arc/partial circle outlines via line segments. Supports startAngle/endAngle, thickness, screenSpace. Available from `@arcane/runtime/ui` and `@arcane/runtime/rendering`.
- **`drawSector()` primitive** — draw filled sectors (pie/cone shapes) via triangle fan. Useful for FOV cones, attack arcs, minimap indicators. Available from `@arcane/runtime/ui` and `@arcane/runtime/rendering`.
- **`drawScreenFlash()` auto-renderer** — draws the screen flash overlay automatically (parallel to `drawScreenTransition()`). No need to manually read `getScreenFlash()` and render a rectangle.
- **`sweepCircleAABB()` helper** — continuous collision detection for moving circles vs static AABBs. Returns hit time, normal, and contact point. Useful for bullet/projectile collision.
- **ParticleOptions velocity/scale overrides** — `burstParticles()` and `streamParticles()` now accept optional `velocityX`, `velocityY`, and `scale` range overrides, bridging the gap between presets and full `createEmitter()`.
- **`flashScreen` re-exported from rendering** — `flashScreen()` now importable from `@arcane/runtime/rendering` (alongside `shakeCamera` and `getCameraShakeOffset`).
- **`setAmbientLight()` accepts Color** — overloaded to accept `Color` objects in addition to `(r, g, b)` floats.
- **`hud.bar()` w/h aliases** — `HUDBarOptions` now accepts `w`/`h` as shorthand for `width`/`height`, matching `drawRect`/`drawSprite` conventions.
- **Grid smooth movement pattern** — `game-patterns.md` now documents the prevG/gx/moveProgress interpolation pattern for grid-based games.
- **Top-Down / Simulation genre** in AGENTS.md recommended reading order.

### Fixed
- **Cheatsheet breaks type-checking** — renamed `cheatsheet.d.ts` to `cheatsheet.txt` so it's never type-checked. Fixed multi-line signature collapsing in the generator script. Added scaffolded-project type-check verification to the release process.
- **Cheatsheet const/function separators** — generator now inserts separator comments between constants and functions so preset data objects aren't confused with callable APIs.
- **Particle doc examples** — fixed `p.maxLifetime` (doesn't exist) → `1 - p.age / p.lifetime`, fixed shape names (`"circle"` → `"ring"`, `"rect"` → `"area"`), fixed shape params (`w, h` → `shapeParams: { width, height }`).
- **AGENTS.md common mistakes** — added 5 new entries: color range confusion (#20), spread+null narrowing (#21), phase narrowing (#22), stale closures in transitions (#23), module location for shake/flash (#24).
- **Transitions doc** — added stale-closure pattern guidance for midpoint callbacks.
- **Test template** — added comment guiding users to adapt `tick()` call when changing its signature.

## [0.12.0] - 2026-02-18

### Added
- **Particle presets** — `burstParticles()`, `streamParticles()`, and `ParticlePresets` (dust, fire, sparks, smoke) for one-liner particle effects
- **Particle default texture** — `textureId` is now optional in emitter config; auto-creates a 1×1 white texture
- **Platformer knockback** — `platformerApplyImpulse()` with `externalVx`/`externalVy` that decay each frame (×0.85)
- **UI palette system** — `setPalette()`, `getPalette()`, `paletteColor()` for consistent color theming
- **Actor patrol recipe** — `createActor()`, `updateActors()`, `damageActor()` with patrol, chase, and sine behaviors
- **API cheatsheet** — auto-generated `types/cheatsheet.d.ts` (~600 lines) for fast API discovery
- **Module re-exports** — `rgb`, `Color`, `drawCircle`, `drawLine`, `drawTriangle`, `shakeCamera` available from `@arcane/runtime/rendering`
- **State architecture docs** — game-patterns.md guide for composing PlatformerState inside GameState

### Changed
- **BREAKING: `createSolidTexture(name, color: Color)`** — replaces `(name, r, g, b, a?)` positional args. Use `rgb()` or Color objects
- **BREAKING: `setBackgroundColor(color)`** — replaces `(r, g, b)` positional args. Accepts `{r, g, b}` objects
- **BREAKING: `createGame({ background: Color })`** — background now takes 0-1 float Color, not 0-255 ints
- Shape primitives (`drawCircle`, `drawLine`, `drawTriangle`) default to layer 0 instead of 90

### Fixed
- Platformer tunneling on large dt spikes (velocity clamped to prevent passing through platforms)

## [0.11.1] - 2026-02-17

### Fixed
- **Type-check errors in scaffolded projects** — removed tsconfig `paths` that caused tsc to type-check embedded runtime source files (which require Node.js ambient types). The `types/*.d.ts` ambient declarations provide all needed type info.

## [0.11.0] - 2026-02-17

### Changed
- **Single binary distribution** — `cargo install arcane-engine` is now the only install step. The CLI binary embeds the TypeScript runtime (~888KB) and recipes, copying them into projects during `arcane new`. No npm packages required.
- `arcane new` and `arcane init` now copy `runtime/` and `recipes/` directly into the project directory
- Import map simplified — removed `node_modules/@arcane-engine/runtime` search path
- `arcane add` uses embedded recipe data when filesystem recipes aren't found
- Template `tsconfig.json` paths updated from `node_modules` to local `runtime/`
- Template `package.json` simplified — no dependencies or devDependencies
- **Crate rename**: `arcane-engine` (lib) → `arcane-core`, `arcane-cli` (bin) → `arcane-engine` — users now `cargo install arcane-engine`

### Deprecated
- `@arcane-engine/runtime` npm package — use `cargo install arcane-engine` instead
- `@arcane-engine/create` npm package — use `arcane new` instead

### Removed
- `npm install` step from project setup
- `scripts/sync-cli-data.sh` (build.rs handles all syncing)

## [0.10.2] - 2026-02-17

### Fixed
- **Radiance GI crash with off-screen occluders/emissives** — negative pixel coordinates in `build_scene_data` were cast from `i32` to `usize` without a lower-bound clamp, wrapping to ~2^64 and causing an index-out-of-bounds panic when any occluder or emissive was positioned left of or above the viewport

## [0.10.1] - 2026-02-17

### Added
- **`createRng(seed)`** — mutable PRNG wrapper with `int`, `float`, `pick`, `shuffle`, `roll`, `snapshot`, `restore`, `fork` (eliminates verbose `[val, rng] = randomInt(rng, ...)` destructuring)
- **Shape primitives** — `drawCircle()`, `drawLine()`, `drawTriangle()` in `@arcane/runtime/ui` (scanline fill / rotated rect rendering)
- **Platformer controller** — `createPlatformerState()`, `platformerMove()`, `platformerJump()`, `platformerStep()` with coyote time, jump buffer, one-way platforms
- **Sprite groups** — `createSpriteGroup()`, `drawSpriteGroup()`, `getSpritePart()`, `setPartVisible()` for composite multi-part characters
- **`hud.overlay()`** — full-screen colored overlay for pause screens, damage flash, fade-to-black
- 60 new tests (15 rng + 10 shapes + 12 sprite-group + 20 platformer + 3 overlay)

### Fixed
- **Physics: bodies sticking together midair** — velocity clamping had an inverted sign for body A, removing separation velocity instead of approach velocity; overlapping dynamic bodies now correctly push apart
- **Physics: collision events missed during sub-stepping** — `getContacts()` now accumulates contacts across all 4 sub-steps (de-duplicated by body pair), fixing breakout bricks not popping and similar collision callback issues
- **Physics: bodies clipping through static ground** — sub-stepping (4 sub-steps/frame) with Baumgarte factor (0.2) and max correction clamping dramatically reduces penetration
- CI: type-check now validates per-module `types/*.d.ts` instead of removed monolithic `arcane.d.ts`

### Changed
- Scaffold template rewritten as plumbing-only skeleton — sets up all subsystems (camera, input actions, tweening, particles, transitions, HUD) without game logic, with comments pointing to higher-level APIs
- 18 demos refactored to use new convenience APIs (net -199 lines)
  - 4 platformer demos replace ~270 lines of hand-rolled physics with `platformerStep()`
  - 11 demos replace verbose PRNG destructuring or `Math.random()` with `createRng()`
  - Isometric dungeon replaces 20 `drawSprite()` calls with 1 `createSpriteGroup()`
  - 3 demos replace manual viewport-sized `drawRect()` with `hud.overlay()`
  - Round objects (asteroids, balls, circular bodies) now render as circles
- Template topic guides updated: ui.md, rendering.md, game-patterns.md, entities.md, particles.md
- AGENTS.md: 4 new "Common Mistakes" entries, updated genre reading orders

## [0.10.0] - 2026-02-16

### Added
- **Game Convenience Layer** (`runtime/game/`) — new module reducing ~40% boilerplate in typical games
  - `createGame()` — bootstrap with auto-clear, auto-camera, agent protocol wiring
  - `drawColorSprite()` — inline colors with auto-cached solid textures (replaces `createSolidTexture` + `drawSprite` pattern)
  - `hud.text()`, `hud.bar()`, `hud.label()` — screen-space HUD helpers with sensible defaults
  - `captureInput()` + `autoUpdateButton/Slider/Checkbox/Focus()` — widget auto-wiring
  - `createEntity()`, `syncEntities()`, `drawEntities()`, `destroyEntity()` — lightweight entity handles binding position + sprite + physics
  - `createCollisionRegistry()`, `onCollision()`, `onBodyCollision()`, `processCollisions()` — collision event callbacks
  - 48 new tests across 6 test files
- **Scaffolded project restructure**
  - `arcane.d.ts` split into per-module declaration files (`rendering.d.ts`, `game.d.ts`, `physics.d.ts`, etc.) for faster LLM context loading
  - `COOKBOOK.md` replaced with focused `docs/` topic guides (coordinates, animation, physics, rendering, UI, etc.)
  - `AGENTS.md` streamlined to essentials with cross-references to topic docs
  - `CLAUDE.md` added to scaffolded projects pointing to AGENTS.md
  - `/api` skill for looking up specific API functions
- **COOKBOOK.md** — 6 new sections: Quick Start, Colored Sprites, HUD Shortcuts, Entity Handles, Collision Events, Widget Auto-Input

### Changed
- All 24 visual demos updated to use convenience layer (net -265 lines of boilerplate)
- Template `visual.ts` rewritten with `createGame()`, `drawColorSprite()`, `hud.text()`
- `generate-declarations.sh` now produces `@arcane/runtime/game` and `@arcane/runtime/input` declarations

## [0.9.4] - 2026-02-15

### Fixed
- MCP server protocol version negotiation: server now echoes client's `protocolVersion` instead of hardcoding `2025-03-26`, fixing Claude Code MCP integration
- MCP stdio bridge no longer writes spurious responses for JSON-RPC notifications (`notifications/initialized`), which violated the JSON-RPC 2.0 spec

## [0.9.3] - 2026-02-14

### Fixed
- `arcane new` scaffold duplication: stale build cache caused a nested `default/` subdirectory and missing dotfiles. Three-layer fix: (1) build.rs cleans OUT_DIR before copying, (2) build.rs always re-runs (removed restrictive rerun-if-changed), (3) copy_template_embedded skips stale "default/" artifacts as defense-in-depth.
- `arcane --version` flag works
- MCP server version uses `env!("CARGO_PKG_VERSION")` instead of hardcoded string

## [0.9.0] - 2026-02-14

### Added
- **Phase 20: Audio Polish** — instance-based playback, spatial audio, bus mixing, crossfade, sound pooling, pitch variation
- **Phase 21: MCP-First DX** — zero-config MCP auto-discovery (`.mcp.json`, `.cursor/mcp.json`, `.vscode/mcp.json`), stdio MCP bridge, import maps for `procgen`/`input` subpaths
- **Phase 22: Visual Polish** — screen transitions (5 types: fade, wipe, circleIris, diamond, pixelate), nine-slice sprite panels, trail/ribbon renderer
- **Phase 23: Juice & Game Feel** — impact combinator (shake + hitstop + flash + particles), floating text/damage numbers, typewriter text reveal
- **Phase 24: Isometric & Hex Grids** — diamond/staggered-iso coordinate transforms, iso tilemaps with depth sorting, hex cube coordinates (q + r + s = 0), hex tilemaps, hex A* pathfinding, hex flood-fill reachable
- **Phase 25: Input Systems** — gamepad support (gilrs), multi-touch input, input action mapping with remapping + buffering + combos, `KeyName` type for compile-time key validation
- `/release` skill for automated version bumping
- 4 new demos: visual-polish, hex-strategy, gamepad-platformer, audio-showcase
- Updated COOKBOOK.md with 11 new recipe sections (transitions, nine-slice, trails, juice, floating text, typewriter, iso grids, hex grids, gamepad, touch, input actions)
- Updated AGENTS.md with iso/hex, gamepad/touch, juice, and input action sections

### Fixed
- visual-polish demo: removed hallucinated `drawParticles()`, fixed key codes, dialog box layout
- physics-playground demo: mouse click handling
- CI: install `libudev-dev` for gilrs gamepad support on Linux
- `KeyName` type added for compile-time key validation (prevents typos like `"space"` vs `"Space"`)
- Import guards added to demos to catch invalid imports early

## [0.8.1] - 2026-02-13

### Added
- **Mouse Button Input API**
  - `isMouseButtonDown(button)` — check if mouse button is currently held (0=left, 1=right, 2=middle)
  - `isMouseButtonPressed(button)` — check if mouse button was just clicked this frame
  - New Rust ops: `op_is_mouse_button_down`, `op_is_mouse_button_pressed`
  - InputState now tracks `mouse_buttons_pressed` and `mouse_buttons_released` (similar to keyboard)

### Fixed
- **BFRPG Crawler UI** — camera zoom reduced from 8.0 to 1.0, text scale reduced to 1.5, all UI panels now responsive using `getViewportSize()`, combat controls changed from A/D to 1/2 (no conflict with WASD movement), added controls help panel
- **Tilemap Showcase HUD** — text rendering now uses `screenSpace: true` instead of complex world-space offset calculations, fixes garbled/overlapping text
- **UI Showcase** — mouse clicks now register correctly using new `isMouseButtonDown(0)` API instead of non-existent `isKeyDown("mouse0")`

## [0.8.0] - 2026-02-13

### Added
- **Draw Call Capture & Visual Assertions** (`runtime/testing/visual.ts`)
  - `enableDrawCallCapture()` / `disableDrawCallCapture()` — toggle structured logging of all draw calls
  - `getDrawCalls()` / `clearDrawCalls()` — retrieve and reset captured draw calls
  - `findDrawCalls(filter)` — query by type, position, layer, texture, content, screenSpace
  - `assertSpriteDrawn()`, `assertTextDrawn()`, `assertDrawCallCount()` — visual assertions for headless tests
  - `assertNothingDrawnAt()`, `assertLayerHasDrawCalls()`, `assertScreenSpaceDrawn()` — spatial and HUD assertions
  - `getDrawCallSummary()` — frame overview grouped by draw call type
  - Instruments all 7 draw functions: drawSprite, drawText, drawRect, drawPanel, drawBar, drawLabel, drawTilemap
  - Works in headless mode — captures intent before the Rust op boundary

- **Claude Code Skills** (`.claude/skills/`)
  - `/test-all` — run all 4 test suites (Node, V8, Rust, headless check) with unified summary
  - `/phase-complete` — phase transition checklist: tests, declarations, status lines
  - `/api-sync` — regenerate arcane.d.ts and check for drift

- **Custom Agents** (`.claude/agents/`)
  - `arcane-tester` (Sonnet) — read-only test runner, writes tests, diagnoses failures
  - `rust-engine` — Rust core specialist with deno_core rules and pinned versions
  - `ts-runtime` — TS runtime specialist with dual-runtime constraints

- Visual Testing recipe in COOKBOOK.md
- Common Mistakes section in AGENTS.md template (8 most frequent agent bugs)

### Changed
- `docs/agent-tooling.md` — removed 3 unused agent definitions, replaced fictional skills with honest CLI note, modernized CLI tools into table, documented new skills and custom agents
- Regenerated `arcane.d.ts` with visual testing API declarations

## [0.7.0] - 2026-02-12

### Added
- **Phase 13: Camera Polish**
  - Camera bounds/limits: `setCameraBounds()`, `getCameraBounds()` — clamp camera to map edges
  - Camera deadzone: `setCameraDeadzone()`, `getCameraDeadzone()` — player moves freely in center zone
  - Smooth camera follow: `followTargetSmooth()` with exponential lerp
  - Smooth zoom: `zoomTo()`, `zoomToPoint()` with easing
  - Parallax scrolling: `drawParallaxSprite()` with configurable depth factor
  - Parallax scroller demo showcasing all camera features

- **Phase 14: Tilemap Polish**
  - Multiple tilemap layers: `createLayeredTilemap()`, `setLayerTile()`, `drawLayeredTilemap()`
  - Animated tiles: `registerAnimatedTile()`, `updateAnimatedTiles()`
  - Auto-tiling: 4-bit and 8-bit bitmask algorithms (`computeAutotileBitmask4/8`, `applyAutotile`)
  - Tile properties: `defineTileProperties()`, `getTilePropertyAt()`
  - Layer visibility and opacity control
  - Tilemap showcase demo

- **Phase 15: Animation Polish**
  - Animation state machine (FSM): `createAnimationFSM()`, states, transitions, conditions
  - Crossfade blending between animation states
  - Frame events: `addFrameEvent()`, `updateAnimationWithEvents()`
  - Character controller demo with animation FSM

- **Phase 16: Interactive UI**
  - Buttons: `createButton()`, `updateButton()`, `drawButton()` with hover/press states
  - Toggles: `createCheckbox()`, `createRadioGroup()` with mutual exclusion
  - Sliders: `createSlider()`, `updateSlider()`, `drawSlider()` with drag support
  - Text input: `createTextInput()`, `updateTextInput()`, `drawTextInput()` with cursor and selection
  - Layout helpers: `verticalStack()`, `horizontalRow()`, `anchorTo()`
  - Focus/tab navigation: `createFocusManager()`, `updateFocus()`
  - UI showcase demo

- **Isometric 2.5D Demo**
  - Isometric coordinate transforms (iso <-> Cartesian)
  - Depth-based sprite sorting (Y-position determines draw order)
  - Click-to-move with A* pathfinding
  - Coin collection, smooth camera follow
  - Detailed composite sprite rendering (35+ textures)

### Fixed
- `screenToWorld()` returned wrong coordinates when camera bounds clamping was active — clamped position was not synced back to the bridge (engine-wide fix affecting all demos with camera bounds + mouse input)

## [0.6.1] - 2026-02-12

### Fixed
- npm package missing `src/` directory (symlink not followed by `npm pack`). Added prepack/postpack scripts.
- `arcane test`, `arcane describe`, `arcane inspect` failed on standalone projects — import map for `@arcane/runtime/*` was only created in `arcane dev`.
- Import map missing `scenes` and `persistence` subpaths.
- Import map mapped `testing` to nonexistent `index.ts` (should be `harness.ts`).
- Space key not working for shooting in Asteroids demo (`"Space"` not `" "`).

### Added
- `scripts/smoke-test.sh` — E2E test simulating `arcane new` + `npm install` + `arcane test` + `arcane describe`.

## [0.6.0] - 2026-02-12

### Added
- **Phase 12: Sprite Transforms + Rendering Polish**
  - Sprite rotation with configurable origin point (`rotation`, `originX`, `originY`)
  - Sprite flip (`flipX`, `flipY`) and per-sprite opacity
  - Blend modes: `"alpha"`, `"additive"`, `"multiply"`, `"screen"` — 4 cached wgpu pipelines
  - Custom WGSL fragment shaders: `createShaderFromSource()`, `setShaderParam()` with 16 vec4 uniforms
  - Post-processing pipeline: offscreen render targets, ping-pong chaining, fullscreen triangle
  - Built-in post-process effects: bloom, blur, vignette, CRT (scanlines + barrel distortion)
  - Asteroids demo exercising all new features (rotation, additive blending, CRT effect)

### Changed
- `bump-version.sh` now syncs `cli/data/` via `prepublish.sh` and verifies the copy

### Fixed
- Space key input in Asteroids demo (`"Space"` not `" "`)

## [0.5.0] - 2026-02-11

### Added
- **Phase 11: Homebrew Rust Physics Engine**
  - Rigid body types: dynamic, static, kinematic
  - Shapes: circle, AABB
  - Spatial hash broadphase, SAT narrowphase
  - Sequential impulse solver with warm starting and accumulated impulses
  - Constraints: distance joints, revolute joints
  - Island-based sleep system (velocity threshold + timer)
  - Queries: AABB region query, raycast
  - 18 `#[op2]` physics ops (not feature-gated — available in headless)
  - TypeScript API: `createPhysicsWorld()`, `createBody()`, `stepPhysics()`, `raycast()`, etc.
  - Physics playground demo (spawn modes, joints, gravity toggle)
  - Breakout demo retrofitted to use Rust physics

### Fixed
- HiDPI rendering: use logical pixels for camera and mouse coordinates
- CI: bust stale rust-cache causing rusty_v8 link failure
- Sleep cascade: only fast-moving bodies wake sleeping neighbors

## [0.4.0] - 2026-02-11

### Added
- **Phase 10: Scene Management + Save/Load**
  - Scene stack: `createScene()`, `pushScene()`, `popScene()`, `replaceScene()`
  - Scene transitions with lifecycle hooks (enter, exit, pause, resume)
  - Save/load: `saveGame()`, `loadGame()` with schema migrations
  - Auto-save: `enableAutoSave()`, `updateAutoSave()`, `triggerAutoSave()`
  - File I/O ops for persistent storage
  - Menu flow demo (title, menu, gameplay, pause, game over scenes)
- **Asset tooling improvements**
  - `arcane assets inspect` — view pack contents with file categorization
  - Spritesheet detection: auto-detect grid structures from image dimensions
  - Multi-row spritesheet support in animation system
  - OpenGameArt CC0 asset integration

### Fixed
- Animation UV height for multi-row spritesheets
- Animation frame bleed (manual UV calculation)
- Coordinate system docs and JSDoc for LLM clarity

## [0.3.0] - 2026-02-11

### Added
- **`arcane assets` CLI** — built-in asset discovery and download, replacing the MCP server
  - `arcane assets list` — browse 25 Kenney.nl CC0 asset packs with `--type` filter
  - `arcane assets search <query>` — keyword search with synonym expansion and relevance scoring
  - `arcane assets download <id> [dest]` — download and extract ZIP packs
  - `--json` flag on all commands for structured output
  - Embedded catalog via `include_dir` with filesystem fallback for development
  - 19 Rust unit tests for catalog loading, search, synonyms, filtering
- **Resolution-adaptive design** — games adapt to viewport size instead of hardcoding 800x600
  - `getViewportSize()` API for querying actual window dimensions
  - Default scaffold demonstrates the pattern
  - Breakout demo updated as reference implementation
  - AGENTS.md documents the pattern with examples
- **Improved LLM development experience**
  - AGENTS.md includes game dev mindset guidance and asset workflow
  - `types/arcane.d.ts` referenced as primary API documentation

### Changed
- Scaffolded projects no longer include `.mcp.json` or `arcane-assets-mcp` dependency
- Template `package.json` uses `@arcane-engine/runtime@^0.3.0`

### Fixed
- Hot-reload for solid textures and sounds (texture/sound IDs preserved across reloads)
- Test failures in `packages/` directory
- V8 test discovery no longer scans `templates/` directory

### Removed
- MCP server dependency for asset discovery (replaced by built-in CLI commands)

## [0.2.1] - 2026-02-10

### Added
- Standalone install: `cargo install arcane-cli` works end-to-end
- Templates and recipes embedded in binary via `include_dir` + `build.rs`
- Runtime resolved from `node_modules/@arcane-engine/runtime/src/` in standalone projects
- Filesystem fallback for dev-from-repo

### Fixed
- `cargo publish` packaging: use `build.rs` to stage embedded data in `OUT_DIR`

## [0.2.0] - 2026-02-10

### Added
- **Phase 9.5: LLM-Assisted Game Dev Experience**
  - `arcane new` scaffolds projects with AGENTS.md and `types/arcane.d.ts`
  - Generated type declarations from runtime JSDoc annotations
  - Agent capability guidelines to prevent unfeasible feature proposals
- **Phase 9: Tweening + Particles + Juice**
  - Tweening: `tween()`, `updateTweens()`, 30 easing functions (10 families)
  - Tween chaining: `sequence()`, `parallel()`, `stagger()`
  - Camera shake and screen flash helpers
  - Particle system: `createEmitter()`, `updateParticles()`, pooling, affectors
  - Juice showcase demo demonstrating all effects
- **Phase 8: arcane-assets MCP server** (later replaced in 0.3.0)
  - Asset discovery for 25 Kenney.nl CC0 packs
  - Synonym search, structured JSON output
- **Phase 7: Recipe Framework + Game Systems**
  - `system()`, `rule()`, `applyRule()`, `extend()` — declarative game systems
  - 4 recipes: turn-based combat, inventory/equipment, grid movement, fog of war
  - `arcane add <recipe>` CLI command
  - Tower Defense demo with pathfinding
- **Phase 6: BFRPG Dungeon Crawler Demo**
  - Character creation, d20 combat, dungeon exploration
  - Agent protocol integration for AI-assisted gameplay
  - UI color API: `rgb(r, g, b, a?)` helper

### Fixed
- Hot-reload V8 crash (controlled runtime drop timing)
- Mouse coordinate offset in tower defense demo
- Mouse button event handling (u16 to u8 type conversion)
- Texture ID mismatch in platformer demo

## [0.1.0] - 2026-02-09

### Added
- **Phase 5: Asset Loading**
  - `loadTexture()`, `loadSound()` with caching
  - Sprite sheet animation, WAV/OGG audio playback
  - Sprite demo with real CC0 assets
- **Phase 4: Core Engine Features**
  - Text rendering (CP437 8x8 bitmap font)
  - UI primitives: `drawRect()`, `drawPanel()`, `drawBar()`, `drawLabel()`
  - Animation system: `createAnimation()`, `updateAnimation()`, `drawAnimatedSprite()`
  - A* pathfinding with binary min-heap
  - Audio: `loadSound()`, `playSound()`, `playMusic()`, `stopSound()`
  - Platformer demo
- **Phase 3: Agent Protocol**
  - `registerAgent()` + `globalThis.__arcaneAgent`
  - `arcane describe` and `arcane inspect` CLI commands
  - HTTP inspector (`--inspector <port>`)
  - Error snapshots to `.arcane/snapshots/`
- **Phase 2: Rendering Engine**
  - wgpu sprite pipeline with instanced rendering
  - Camera system with zoom
  - Tilemap rendering with atlas UV mapping
  - Point lighting with ambient light
  - Keyboard/mouse input handling
  - `arcane dev` with hot-reload
  - Breakout and Roguelike visual demos
- **Phase 1: TypeScript Runtime**
  - State management: transactions, queries, observers, PRNG
  - V8 bridge via deno_core `#[op2]` ops
  - Universal test harness (Node + V8)
  - `arcane test` headless test runner
  - Sokoban and Card Battler demos
- **Phase 0: Design**
  - Architecture documents, engineering philosophy, roadmap
  - API design contract, glossary, contributing guide
