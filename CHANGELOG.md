# Changelog

All notable changes to Arcane are documented here.

## [Unreleased]

### Added
- **Legal actions for agents** — `list_actions` says whether each action can run now, with which arguments, and why not. It asks the same check as a player's input
- **Ticks and stale actions** — agent results, observations and pictures say which tick they belong to. An action that names another `tick` or `world` than the live one is rejected with the code `stale`
- **`observe` and `play_frames`** — an agent reads the last frame with its input, the last held keys, the game's `probes` and only the parts of the state it names. Or it runs frames with given keys and mouse, and gets every frame with its tick, changes and probes, and a picture of the last one. See [Agent tooling](docs/agent-tooling.md#example-mcp-session)
- **`arcane call`** — the MCP tools without a window, for scripts and CI
- **Questions about the rules** — `arcane understand`, `arcane explain player.hp --writers` and `arcane impact event:damage`, and the MCP tools of the same names, answer from the manifest and recordings: who writes a field, why it changed in a tick and on which frames, and what a change can reach. Text or versioned JSON, with source lines, limits and path filters. What is unknown is listed, and the choice of tests is marked as approximate. Give `registerAgent` a `recording` and `evidence`. See [Agent tooling](docs/agent-tooling.md#questions-about-the-rules)
- **Agent in the encounter viewer** — [encounter-visual.ts](demos/roguelike/encounter-visual.ts) registers one, as an example of a turn-based game on `step`
- **Recorded frames in tests** — `recordFrame(draw)` returns everything that a function draws: sprites, text, shapes, SDF, camera, lights, shader parameters and sounds. `playFrame(input)` runs the game's `onFrame` callback once with the keys, mouse and time you give it. Both work in Node and `arcane test`. See [Testing](templates/default/docs/testing.md)
- **Physics in `arcane test`** — rigid bodies, joints, raycasts and contacts are simulated there. They used to do nothing
- **`step`** — `defineGame()`, `createWorld()` and `step()` in `@arcane/runtime/sim`. A game is data plus typed actions, ordered systems and reactions to events. One function applies them for keys, agents, previews and tests. An illegal action is refused with a reason, a throwing rule changes nothing, and rules that edit their input are caught. See [Simulation](docs/simulation.md)
- **Fixed ticks** — a game with a `tickRate` and `createTicker()` runs the same at any frame rate. The ticker limits catch-up after a stall, pauses, gives a key press to exactly one tick, and says how far to draw between two ticks. See [Simulation](docs/simulation.md#fixed-ticks)
- **Recordings** — a run as plain data: game, revision, seed, start options and the actions of each tick. `replay()` refuses other rules and reports the first tick that differs, with its actions, the field and both values. See [Recordings](docs/simulation.md#recordings)
- **Start options** — `setup(rng, options)` and `createWorld(game, { seed, options })`, for example for a level
- **`sin()` and `cos()`** in `@arcane/runtime/sim` — the same in every host. `Math.sin` and `Math.cos` differ in the last digit between Node and embedded V8
- **Rules cannot read outside the world** — native physics, frame time, input, the camera, the window size and texture loading throw inside a rule and say what to do instead. So do sounds, particles, tweens, screen effects and saves, which every preview and replay would repeat
- **`seek()` and `fork()`** — go to any tick of a recording from the nearest checkpoint, and start a branch there with its own future and a `lineage`. The parent does not change, and no sound or save happens twice. Other rules, dropped ticks and native physics are refused with the reason. In the encounter viewer, F forks and B switches. See [Seek and fork](docs/simulation.md#seek-and-fork)
- **`keep`, `first` and `clear()` for recorders** — a recorder holds the last 36,000 ticks by default. A recording that lost its beginning starts from a later world and says which ticks are `missing`. Use `keep: "all"` for a full one. See [How long a recorder keeps](docs/simulation.md#how-long-a-recorder-keeps)
- **Host parity check** — `node scripts/check-parity.mjs` plays whole games in Node and in embedded V8 and compares every tick
- **Reviewing promises** — CI compares the invariants, the inputs, limits, assumptions and results of the required checks with a reviewed copy. Anything removed, narrowed or stale is a warning on the pull request. A required check that times out fails. See [Reviewing promises](docs/reviewing-promises.md)
- **Game manifest** — `describeGame(game, { runs, views })` lists actions with guards, rules in the order they run, events and invariants, with source lines. Playing recordings shows which rules and views read and write each field. It reports pairs of rules whose undeclared order can matter, event cycles and paths that do not exist, and says what it does not know. `parseManifest()` checks it. See [Manifest](docs/simulation.md#manifest)
- **Why a field changed** — `explainChange(game, recording, "state.hero.hp", tick)` names every rule that changed a field in a tick, in order, with the values between, the events that led to it, the action or system that began it, and what the writer looked at. `createTracer(game, { fields, keep })` answers the same for a live game, within a bound. A change that no rule made is reported as unknown, never guessed. `staleRules()` tells which rules moved or changed since. Tracing is off by default. See [Simulation](docs/simulation.md#why-a-field-changed)
- **Modifiers** — a game declares a value as `modifiable`, a rule asks with `ctx.modify("damage", 4, { target })`, and `modifiers` change it before it is used. They are pure, named and ordered. The manifest reports pairs without an order, and `explain` shows each one with the value before and after. See [Simulation](docs/simulation.md#modifiers)
- **Rule modules** — `defineModule()` writes a feature apart from a game, with its own part of the state, actions, events, rules and invariants. `combine(game, [armor, poison])` returns an ordinary game with inferred types, so recordings, seek, saves, invariants, agents and reloads work. A module reads only what it declares and writes only its own part. Names used twice are refused. See [Simulation](docs/simulation.md#modules) and [armor and poison](demos/roguelike/modules) in the encounter
- **Lines in `defineGame` errors** — duplicate IDs, unknown names and order cycles now say where the rules are
- **Structured template** — `arcane new <name> --structured` (also `arcane init`) starts from a small game with inventory, equipment, combat, an agent and tests. The default template is unchanged
- **Agents on `step`** — `registerAgent({ game, world, commit })` gives an agent the game's own actions. Results include events
- **Invariants** — `invariants` in `defineGame()` declare what must always hold, with an ID and a revision. `checked(game)` checks them after every live step and `checkRandomPlay(game, { seed })` in random games, where a failing game is shortened and kept as a recording. `checkExample()` checks one written-out game. The engine adds that refused actions change nothing and that every step finishes. See [Simulation](docs/simulation.md#invariants)
- **`assertState()`** in `@arcane/runtime/sim` — throws if a state breaks one of the game's `state` invariants. Give it to the `validate` of a save store to check a save when it is loaded. See [Save migrations](docs/save-migrations.md#limits)
- **Search of every state** — `checkReachableStates(game, { seed, goal })` visits every state a small game can get to and checks the invariants, whether the goal can be reached, and whether any state is a dead end. Counterexamples are shortest games, as recordings. A search that a limit cut short says `"unknown"` and how many states were left. See [Simulation](docs/simulation.md#every-reachable-state) and the new [key puzzle](demos/key-puzzle/key-puzzle.ts)
- **Comparing versions of a game** — `playCorpus()` lets scripted policies play many seeds and tells won, lost, stuck, unreachable, crashed and out-of-budget games apart. `compareCorpora()` pairs two versions by seed. Rates and means have sample sizes and 95% intervals. The result does not depend on the order of the seeds, and `mergeCorpora()` joins the parts of several workers. `recordGame()` gives any of the games as a recording. See [Simulation](docs/simulation.md#comparing-versions-of-a-game) and `node scripts/compare-policies.mjs`
- **`legalActions()`** in `@arcane/runtime/sim` — every action that the rules allow in a state
- **`regenerate()`** in `@arcane/runtime/procgen` — replaces a bad level within a number of attempts, with any generator, and keeps the original seed and every reason
- **Verification reports** — results as versioned JSON and short text. A check that never applied, timed out or met something unsupported is never reported as passed, and only a proof is reported as proved
- **Saved failures** — `createFailure()` writes a failed check as a small JSON file with the original and the shortened run. `replayFailure()` and `node scripts/replay-failure.mjs <file>` play it again. A file expects a known defect or a fixed one, and `--update` changes which. Changed content, stale worlds, missing actions and damaged files each have their own message. See [Saved failures](docs/simulation.md#saved-failures)
- **Proof pilot** — a money transfer written as data runs in a game, and `node scripts/prove-transfer.mjs` proves its promises with Z3 for any balances and any number of accounts. Deleted guards give counterexamples that play through `step`. It is optional, and the recommendation is not to build on it yet. See [the pilot](docs/audits/verified-transfer.md)
- **Model checking pilot** — Kani shows that a ball against any triangle never gives `NaN`, up to 10¹⁸. It is optional, and the recommendation is not to build on it yet. See [the pilot](docs/audits/rust-model-checking.md)
- **Reason codes** — an invariant can return `{ code, reason }`. A shortened game keeps the code
- **Height and stacked surfaces** — `@arcane/runtime/spatial` describes levels with several floors as plain data: volumes with holes, stairs and stable IDs. `surfaceBelow()`, `occupants()`, `clearance()` and `supports()` answer exactly, without a camera, also inside rules. `spaceToPixels()` and `pickSurfaces()` connect them to isometric drawing. Flat maps are unchanged. See [Height and Stacked Surfaces](docs/spatial.md)
- **Drawing and clicking stacked floors** — `drawOrder()` gives tiles, walls, actors and props the `depth` that isometric levels with several floors need, at any camera position. `cutaway()` takes out the parts of roofs and walls that hide an actor, to be faded or left out. `pickSpots()` finds what is drawn at a pixel, as a spot for `stepProblem()` and `findSpacePath()`. Flat maps are unchanged. The two-storey ruin can now be played with the mouse. See [Drawing](docs/spatial.md#what-is-in-front)
- **Movement over several floors** — `findSpacePath()` finds a cheapest path over stairs, drops and openings for walkers and fliers of any size. `stepProblem()` says why a step is not possible, by the same rules, so rules and paths cannot disagree. A walker's spot must name a surface under its tile, not only one of the same height. Connections can be `oneWay`. `findPath()` is unchanged. See [Movement](docs/spatial.md#movement)
- **Lines of sight and projectiles** — `traceSegment()` lists what a straight line goes through in a level with height, nearest first, with positions, IDs and normals. `checkLine()` says what stops sight or a projectile first, and why, as plain data for the inspector and agents. A volume with `passes: ["sight"]` stops only the projectile. The answers are exact and also work inside rules. `lineOverlay()` gives what to draw. Press V in the isometric dungeon. See [Lines](docs/spatial.md#lines-for-sight-and-projectiles)
- **Materials** — `createMaterial({ normal, emissive })` gives sprites, atlas frames and tiles a normal map that point lights shade and pixels that glow in the dark. Flips and rotation turn the relief with the picture, and GI does not brighten emission. Sprites without a material look and cost the same as before. Press 6 in the lighting showcase. See [Materials](docs/architecture.md#materials)
- **Depth for sprites** — `drawSprite({ depth: feetY })` orders sprites within a layer, whatever is drawn first. Holes in a texture show what is behind, and soft edges, glass and an opacity below 1 are blended from far to near. Any finite numbers work. See [Masks and depth](docs/architecture.md#masks-and-depth)
- **Masks** — `withMask(area, draw)` limits sprites, text, tiles, shapes and SDF to an area, or to the outside of it with `invert: true`. Masks can be nested. Layers keep their order, and frames without masks and depth look and cost the same as before. Press 7 in the lighting showcase
- **Sprite sheets from sources** — `node runtime/assets/build.mjs` builds a sheet, its normal and emissive channels and a module with pivots, attachment points and collision shapes from an `*.assets.json` file. Every source has a license and an origin. A build uses no network, makes only what depends on a changed file, and leaves the last valid build in place when something is wrong. Tools outside the engine run only on request and their result is kept. Hand-made fixes survive a new run of a generator. See [Assets](templates/default/docs/assets.md#building-a-sheet-from-sources) and the new [knight](demos/knight/knight.ts)
- **Meshes** — `drawMesh()` draws textured triangles with everything that sprites have: layers, depth, masks, lights, materials and shaders. Triangles and UVs are uploaded once, and a moving mesh brings only its positions. Sprites without a mesh look and cost the same as before. See [Meshes](docs/architecture.md#meshes)
- **Characters with bones** — `@arcane/runtime/rig` has skeletons with named sockets, meshes with weights, and clips that can be shared, sampled and blended. It works without a window and gives the same numbers in every host, so tests compare poses and rules can ask where a blade is. Wrong indices, circles of bones, missing bones and bad weights are refused with their file and place. See the [guide](templates/default/docs/animation.md#characters-with-bones) and the new [marionette](demos/marionette/marionette.ts)
- **`placeSprite()`** and pivots in atlases — a frame can have a `pivot`, `points` and `shapes`. `atlas.draw()` puts the pivot at the position and mirrors around it. `placeSprite()` gives the points and shapes in the world, without a window
- **Levels as data** — `compileLevel()` in `@arcane/runtime/spatial` makes a level from a tile legend, rooms with maps, blocks, stairs and named places. Unknown and repeated IDs, overlapping solids, stairs that nobody can follow and exits that cannot be reached are refused, each with its room, object and tile. Seeded decoration is separate: its density changes neither the layout nor the dice, and it stops when the space runs out. The two-storey ruin is written this way, and `hunt-visual.ts` shows it in a window. See [Levels as Data](docs/world-authoring.md#levels-as-data)
- **`choices`** — an action with a number or text argument lists the values worth trying in a state, for random play
- **`getTypedText()`** — the text typed this frame, with Shift, the keyboard layout and key repeat applied. Use it for text entry instead of polling every letter. `InputOverride` has a matching `typedText`
- **Reloads that keep the game** — after an edit, a game on `step` goes on at the same tick. The new code is tried in a second isolate first. If it has a type or syntax error, throws, hangs or cannot read the state, the running game goes on untouched and the reason is reported. `saves` in `registerAgent` takes the version, migrations and checks of save files, and `restore` puts the world in place. Saves that refused code wrote never reach the disk. See [Hot Reload](docs/testing-hot-reload.md)
- **`pause` and `resume`** for agents — in any game. A real-time game can be stepped with `play_frames`, and its actions are no longer stale
- **Two sets of rules from one tick** — `compareBranches()` plays both from a shared tick of a recording and reports the first tick and fields that differ, why, changed actions, refused inputs with their reason, and every invariant. Inputs are fixed, or a policy reacts to each branch. The first branch is played twice as a control. `branchManifests()` and `replayBranches()` show the same difference in another process. See [Simulation](docs/simulation.md#two-sets-of-rules-from-one-tick) and `node scripts/compare-branches.mjs`
- **Playing on in a branch** — `createBranchSession()` and the MCP tools `compare_branches`, `resume_branch` and `discard_branches` do this in a running game. The game from before waits unchanged, its save files cannot be written, and a reload is refused until the branches are discarded. In the encounter viewer, C compares, 1 and 2 take over, X goes back. See [Agent tooling](docs/agent-tooling.md#comparing-rules-in-a-running-game)
- **Revisions** — `hot_reload` waits and says `reloaded`, `unchanged` or `refused`. The file watcher and agents never load the same edit twice, and a request for another `revision` is stale
- **Browser builds** — `node runtime/browser/build.mjs <entry.ts> --out <folder>`, or `npm run web` in a new project, writes a game as static files for browsers with WebGPU, from the same TypeScript. All that a window draws is drawn with the same shaders: masks, materials, meshes, render targets, effects, SDF shapes and global illumination too. Keys, mouse, touch, gamepads, sound and saves work. Physics does not yet. Agent controls are left out unless you add `--debug`. Tested in Chromium 159 on Linux with software rendering only. See [Playing in a Browser](docs/browser.md)
- **Buttons for touch screens** — `setTouchControls(input, { directions, buttons })` in `@arcane/runtime/input` names actions of an input map, and the page of a browser build shows a cross and buttons for them beside the picture. They press the keys of the actions, so nothing else in a game changes. See [Phones](docs/browser.md#phones) and the gatehouse
- **The picture fits a phone** — a browser build draws a game smaller where there is less room than 800 by 600 pixels. `setMinViewport()` changes that size. A native window is not changed
- **Fewer pixels on phones** — `setMaxPixelRatio(1)` lets a browser build draw no more pixels than the game has, 2 to 9 times fewer than the screen of a phone. Edges get softer. There is no limit unless a game sets one
- **Light for stacked floors** — `lightSpace({ solids, view, lights, ambient, shadows: "rays" })` gives lamps a height, and floors, walls and actors stop their light. Openings let it through. Sprites say where they are with `inSpace`. `shadows: "floors"` is a fallback that tests only floors, and the result says what was used and what did not fit. It is off by default. On an iPhone, the worst case with 16 boxes and 4 lamps took 11.8 ms on the whole screen, too much for a game at 60 frames in a second. Press T in the gatehouse. See [Light](docs/spatial.md#light)
- **Boxes that cannot stand before a lamp are skipped** — `lightSpace()` works out for each sprite which lamps and boxes matter. A level drawn tile by tile tests 3 to 36 times fewer boxes for each pixel, with the same picture. Ground that is one large sprite gains nothing. It was not timed on a phone again yet
- **Browser builds** — `node runtime/browser/build.mjs <entry.ts> --out <folder>`, or `npm run web` in a new project, writes a game as static files for browsers with WebGPU, from the same TypeScript. All that a window draws is drawn with the same shaders: masks, materials, meshes, render targets, effects, SDF shapes and global illumination too. Keys, mouse, touch, sound and saves work. Physics and gamepads do not yet. Agent controls are left out unless you add `--debug`. Tested in Chromium 159 on Linux with software rendering only. See [Playing in a Browser](docs/browser.md)
- **The gatehouse** — [a small game on two floors](demos/two-storey-encounter/README.md) with a locked gate, one key, a guard, a bat and a floor that breaks. It can be won with and without a fight. Its rules were changed three times, and the saves and recordings of each revision are kept and played by the tests. `node scripts/check-two-storey.mjs --window --browser` plays it in a native window and in Chromium
- **`inReach()`** in `@arcane/runtime/spatial` — whether one actor can hit another in a level with height, by the rules of movement. It sees walls, floors and heads that reach up to the next floor. See [Height and stacked surfaces](docs/spatial.md#other-actors)
- **A floor to stand on in `cutaway()`** — a last argument names who needs the floor under their feet, such as the hero. It stays, also if someone is behind it
- **`toLinear()` and `fromLinear()`** in `@arcane/runtime/ui` — a color as amounts of light, and back. For lights and parameters of your own shaders, where `to_linear()` does the same in WGSL
- **`arcane call --help` lists the tools** with their arguments, and an unknown tool is answered with the names of the known ones (#185)
- **Pictures from `arcane call`** — `play_frames` with a file name as `capture` plays keys and writes a picture of the last frame. It needs no window and no display, only a graphics device or a Vulkan driver for the CPU: `arcane call src/visual.ts play_frames '{"steps":[{"keys":["d"],"frames":60}],"capture":"walk.png"}'` (#185)

### Documentation
- **Examples in the guides are type-checked** — by the new `scripts/check-guides.mjs`, which also compares links, modules, commands and options with the engine. About 170 lines did not fit it and are corrected, most of them for SDF shapes, which take points as `{ x, y }` and a glow with `spread`. Others were gamepads, the mouse in UI widgets, hex tilemaps, polygon bodies, particle gravity and scene transitions
- **How APIs change** — until 1.0 a change may break an API, with a **Breaking** line here that names the replacement. The old promise of a deprecation phase was not kept by any recent change. See [API design](docs/api-design.md#changing-a-public-api)
- **What a check shows** — [a page](docs/verification.md) on which evidence supports which claim, for tests, searches, proofs, pictures and playtests. Guides that promised more than was tested are corrected. Among them: fast bodies in rigid body physics can pass through thin walls
- **Taking over a game** — the game template has a [guide](templates/default/docs/taking-over.md) for changing a game that already works: look, keep a baseline without a window, change one thing, explain every difference, migrate saves, hand over. `AGENTS.md` and `CLAUDE.md` of a new project lead there

### Security
- **Debug servers were open to the network** — the MCP server, which is on by default, and the HTTP inspector accepted requests from other machines and from any web page. They could run game actions, run tests and reload. Both now listen on 127.0.0.1 only and refuse requests with a foreign `Host` or `Origin`. The catalog browser had the same hole for web pages. There is no option to expose them
- **Catalog files** — `arcane catalog` served any file that the user could read, for paths with `..` or an absolute path in `/sprite/` and `/audio/`. `/pack-files/` listed images elsewhere. All three now stay inside the folder of the pack, also for encoded paths and symbolic links

### Fixed
- **Trails** — a trail without a texture was colored twice, so `rgb(100, 100, 100)` came out as 64
- **`arcane test` checks types once** for each project, and no longer once for each test file. It prints error paths from the project folder, and the name of a single test file that it was given
- **Text on some graphics drivers** — the built-in font showed filled boxes instead of glyphs on drivers that treat a `smoothstep` of width 0 differently from Mesa, such as SwiftShader. The text shader no longer asks for one
- **Releases with two versions** — `scripts/bump-version.sh` works on Linux and also updates the declarations. `node scripts/check-version.mjs` compares the version in both crates, their dependency, `Cargo.lock`, the runtime and the declarations, and before a release looks for the notes and the tag. CI runs it
- **Headless check in the guides** — `cargo check --no-default-features` checked a build with the renderer, because the CLI turns it on. The guides now use `cargo check -p arcane-core --no-default-features`. `node scripts/verify.mjs` runs the checks of CI, says what was skipped, and fails if one of them does
- **Names missing from the type declarations** — `shakeCamera`, `flashScreen`, `drawScreenFlash`, `drawCircle`, `drawLine`, `rgb`, `Color` and others that `@arcane/runtime/rendering` passes on, `easingLinear`, `SdfVec2` and `InputOverride` worked when the game ran, but the type check refused them
- **Guides** — the agent guides no longer name the removed `systems` module, the store or a camera whose origin is the center. [Coordinates](templates/default/docs/coordinates.md#where-a-world-point-lands) says where a world point lands on screen, and `node scripts/check-camera-window.mjs` checks it in the pixels of a window
- **Images that a GPU cannot hold** — a texture with a side of 0 or above 8192 pixels, or with the wrong number of bytes, is reported and left out. It used to end the game
- **Wrong answers without a window** — `getCamera()`, `screenToWorld()`, `getTile()` and text sizes now give the same answer in tests as in a window. They used to return zeros or other defaults, and every texture had ID 0
- **Render targets** — sprites, text, shapes and SDF drawn between `beginRenderTarget()` and `endRenderTarget()` go into the target. They used to land in the window. Several targets of different sizes in one frame each keep their own scale
- **Order of tiles and sprites** — tiles and sprites on the same layer keep the order in which they were drawn. Tiles used to come first
- **Draws after an error** — a frame that throws no longer leaves its sprites for the next one
- **Endless loops** — a frame that hangs is stopped after 2 seconds and the game pauses. The watchdog only set a flag that nobody could read, so the window froze for good
- **Reloads that left things behind** — sounds went on playing with the old code, and solid textures, fonts, render targets and sound data of every revision stayed in memory
- **A ball could disappear** — a circle whose center was exactly on the right or top edge of a polygon got the position `NaN`
- **Hot reload** — the camera, lighting, global illumination, custom shaders and effects start over. They used to keep the values of the old code
- **Tiled sprites** — `drawSprite({ tileW, tileH })` repeats the texture, also with a material or a custom shader, for render targets and in the browser. Only the first tile was drawn, and its last pixels were stretched over the rest
- **Rotation in mirrored scene nodes** — below a node with one negative scale, `getWorldTransform()` and `applyToSprite()` turn children and sprites the other way, as a mirror does. They kept the direction, so what hung from a rotated child ended up in the wrong place
- **Sprites on rotated scene nodes** — `applyToSprite()` drew them beside their node, unless `originX` and `originY` were 0. If you moved sprites by hand to make up for it, stop doing so
- **Smooth images were too bright** — `loadTexture(path, { filtering: "linear" })` took the sRGB colors of the image for linear light, so a gray of 188 came out as 223. They are now converted like those of other images, in the window and in the browser. If you darkened an image to make up for this, use the original
- **Texture filtering** — loading one image with `"nearest"` and with `"linear"` gives two textures. The second call used to return the first
- **Directional and spot lights** — `addDirectionalLight()` did nothing, and `addSpotLight()` was a small round glow, only with global illumination. Both now light sprites, text and custom shaders that call `light_at()`, and shade normal maps, in the window and in the browser. `setDayNightCycle()` is therefore brighter by day, and its sun goes from left to right. See [Lighting](templates/default/docs/rendering.md#lighting)
- **More than 8 lights** — a frame takes 16, spot and directional lights included. `addPointLight()` dropped the ninth without a word. The console now says once that there are too many
- **`clearLights()`** — also removes directional and spot lights
- **Animated tiles** — also move in a plain `drawTilemap()`
- **`@arcane/runtime/testing` in projects** — it only gave `describe`, `it` and `assert`. Importing anything else, such as `createTASSession` or `assertSpriteDrawn`, failed to load
- **Rules that throw odd values** — a thrown value that cannot be turned into text hid the name of the rule, and could escape `executeAction` after a commit
- **Cycles in state** — `step` reported a stack overflow. It now says the state has a cycle
- **Keys with Shift held** — `isKeyDown("a")` was false while Shift was held, and pressing A, then Shift, then releasing A left `"a"` down for good. Letters now keep their name, and a key that types another symbol with Shift answers to both, such as `"="` and `"+"`. `" "` now works as a name for Space
- **Gamepad sticks were upside down, and triggers had no axis** — in a window `getGamepadAxis("LeftStickY")` was 1 for up, so `WASD_ARROWS` went down. It is now -1, as documented. `"LeftTrigger"` and `"RightTrigger"` go from 0 to 1. They stayed at 0. If your game turned the sign around, stop doing so. Not tried with a gamepad
- **Keys after switching windows** — keys and mouse buttons no longer stay down when the window loses focus
- **Text input in the UI showcase** — typed every letter twice, once in each case
- **`spawnBurst()`** — emits exactly `count` particles. It used to lose some, or all when `duration` was shorter than a frame. Without a `textureId` it draws white particles. In tests it now has gravity and records its sprites
- **Type check without a tsconfig** — `arcane dev`, `test` and `check` passed settings that TypeScript 7 rejects and TypeScript 5 failed on engine code. Files without a `tsconfig.json` are now checked with the engine's own settings, strict mode included, and relative paths work
- **Type declarations for missing globals** — `runtime/env.d.ts` declared `setTimeout`, `clearTimeout` and `crypto.getRandomValues`, which do not exist in `arcane dev` and `arcane test`. Code that used them passed the type check and failed when it ran
- **Frame rate in `get_frame_stats`** — `fps` came from script time alone, so it could claim thousands. It now comes from the time between frames. The result is `{ fps, frame_ms, script_ms, draw_calls }`. `script_ms` is the old `frame_time_ms`
- **Tilemaps cut off** — `drawTilemap()` drew only the tiles within 400 by 300 pixels of the camera corner, a quarter of the default window. It now fills the window at any size, zoom and camera bounds
- **Tilemaps in render targets** — `drawTilemap()` between `beginRenderTarget()` and `endRenderTarget()` drew to the window. It now draws into the target, and `(0, 0)` is the target's top-left corner as documented instead of its center
- **Fast bodies and thin walls** — from about 1,500 units per second, bodies could pass through a wall 2 units wide. They moved before anything looked for contacts, and a body that exactly touched a wall had no contact. Now contacts limit the speed first, and a box that comes flat at a wall no longer spins through it. Existing scenes settle slightly differently. [What is tested](templates/default/docs/physics.md#solver-architecture)
- **Bounces** — a body with a restitution of 1 left a wall with 3 to 100% of its speed, depending on where the last sub-step before the wall ended, and a box with at most half. It now leaves with the speed that the restitution says. Games that set a high restitution to make up for this will bounce more
- **Contacts that were not reported** — `getContacts()` left out a body that hit something and bounced off between two frames. It now covers every sub-step of `stepPhysics()`
- **Repeatable physics** — the same world stepped the same way now gives the same result, bit for bit, on one platform. Contacts used to be solved in a random order, so two identical worlds differed from the first step. Existing scenes settle slightly differently
- **Weak forces** — `applyForce()` acted for a quarter of each physics step, so a push was four times too weak. It now lasts the whole `stepPhysics(dt)` call and gives the same speed at any frame rate. If you raised forces to compensate, divide them by four
- **Bodies destroyed twice** — a second `destroyBody()` with the same ID freed the ID again, and the next two bodies shared it. It now does nothing
- **Joints outlived their bodies** — a joint stayed when one of its bodies was destroyed, and tied the other to the next body with that ID. It now goes with either body. Creating a joint to a body that does not exist throws. It used to crash the engine or wait for a body with that ID
- **Bodies left in the air** — bodies asleep on something, or hanging from a joint, stayed where they were when it was removed. They now wake and fall
- **Supports that move away** — bodies asleep on something, or hanging from it, stayed in the air when `setBodyPosition()` moved it, or when `setBodyVelocity()` set a kinematic platform in motion. They now wake
- **Bodies asleep in the air** — a body slower than 8 pixels per second for half a second stopped, also while falling. With the default gravity of 9.81 anything dropped from rest hung in the air. The limit now shrinks with weak gravity, and without gravity only a body that hardly moves sleeps, so a slow drift goes on
- **Riders of slow platforms** — what stood on a platform slower than 8 units per second, or hung from it, fell asleep after half a second and stayed in the air. It now stays awake while the platform moves or turns, and sleeps once it stops. Bodies that a joint holds together now also fall asleep together, so ropes settle slightly differently
- **Sleeping bodies and layers** — bodies asleep on something stayed in the air when `setCollisionLayers()` let them through. They now wake
- **Physics without a world** — calls before `createPhysicsWorld()` did nothing, and `createBody()` returned an ID that no body has. They now throw and say what to do. Only `destroyPhysicsWorld()` may be called without a world
- **Opacity of tilemap layers** — `drawLayeredTilemap()` drew every layer opaque. It now uses the `opacity` of the layer and `setLayerOpacity()`. `drawTilemap()` also takes an opacity
- **Rejected sounds** — `playSound()` returns 0 when a full pool with `policy: "reject"` refuses the sound. It used to return an ID, as if the sound played
- **Isometric tilemaps cut off** — `drawIsoTilemap()` with a camera drew only the upper left quarter of the window and a margin. It took the camera for the middle of the view, but it is the top-left corner
- **Atlases from a loaded texture** — `createAtlasBuilder()` ignored its `textureId` and drew from an image that does not exist
- **Polygons without an area** — `createBody()` with fewer than three vertices returned an ID that no body has. It now throws
- **Reloads of half-written files** — under load, a hot reload could read a file that was only partly saved and refuse it, for example because it `never calls onFrame()`. Code whose files change while it is tried is now tried again, up to three times. Refused code gets another 100 ms to change, because many editors empty a file before they write it
- **Full sound pools** — a pool counted sounds that had long ended, so `policy: "reject"` silenced a sound for good after `maxInstances` plays. Each ended sound now makes room. In tests, say which ended with `playFrame({ soundsEnded: [id] })`
- **Commands in a pipe** — `arcane call … | head` and every other command that prints crashed when the reader closed the pipe. They now end quietly
- **Frames that throw** — `arcane dev` said only `Script execution failed`. It now gives the error and its place. A frame that throws every time printed it and wrote a file to `.arcane/snapshots/` on every frame. Both now happen once per error, and one revision of the code saves at most 10 files
- **Previews over MCP** — `simulate_action` always answered `Unknown action`
- **Agent errors** — a thrown error is reported with its message instead of `Agent eval failed` alone. Error bodies and error snapshots are valid JSON
- **Agent arguments** — quotes, braces and newlines in names, arguments, paths and request ids are no longer cut off or cause syntax errors
- **MCP port file** — `--inspector` no longer writes its port to `.arcane/mcp-port`
- **Damaged saves** — file storage wrote over the save in place, so a crash or a full disk could destroy it. It now writes a temporary file and renames it over the save
- **Paths in save keys** — loading and deleting took keys such as `../x` and reached files outside the save folder. Every file operation now refuses such keys, and a save store reports the new reason `"invalid-key"`
- **Unreadable save files** — a save that could not be read, or was not UTF-8, looked empty to the host. It is now reported as `"storage-failed"`
- **Endless hot reload on Linux** — `arcane dev` counted reading a `.ts` file as a change. Each reload reads the files, so one read reset the game about once a second until exit
- **Positions of finished sounds** — `updateSpatialAudio()` sent the position of every sound ever played with `playSoundAt()`, on every frame. It now sends the latest 256 and all loops. `stopAll()` forgets them
- **Direction turning** — `rotateDirection()` and `oppositeDirection()` added to the enum value, which is not in compass order, so turning north by two steps gave west. Negative steps could also return a value outside the enum
- **Types in new projects** — the declarations in `types/` name the types they take from other modules. TypeScript used to read them as `any`
- **Global illumination** — light now travels as far as `cascadeCount` allows and stops at occluders on the way. Every compute pass used to run with the settings of cascade 0, and merging lost the distant light. Scenes with GI look brighter and cost more GPU time, mostly in the last cascade
- **GI quality changes** — `setGIQuality()` takes full effect while the game runs. The cascade textures used to keep their first size
- **Edits in a structured project** — the template gave `registerAgent` no `restore`, so from the second turn on every hot reload was refused. The game now goes on at the same turn
- **The platformer demo could not be won** — the platform with the fourth coin was out of reach, and with it the coins at the top and on the left ledge. It hangs 40 lower now
- **No coin of the gamepad platformer could be reached** — a jump was 74 high and the first platform hangs 100 up. The jump is as strong as in the platformer demo now, and the last platform hangs 100 nearer
- **`arcane explain guards.notice`** — asks whether you mean `state.guards[*].notice`. Without `--writers`, a field that does not exist is refused, and no longer reported as one that never changed (#185)

### Removed
- **Breaking: `easingLinear`** — use `linear`. `@arcane/runtime/tweening` had two equal functions of that name, and its declarations named one twice
- **Breaking: `getState`, `setState` and `actions` of `registerAgent()`, and `game.state()` and `name` of `createGame()`** — agents act through `step`, or press keys. A game without rules registers what it measures: `registerAgent({ name: "my-game", probes: { player: () => player } })`. `AgentConfig`, `ActionHandler` and `GameStateConfig` are gone. See [how to move a game](#moving-a-game-to-step)

  <a id="moving-a-game-to-step"></a>
  To keep actions, previews and rewind, move the rules to `step`. Each key becomes an action, what happened every frame becomes a system, and `dt` becomes a tick:

  ```ts
  // Before
  game.state({ get: () => state, set: (s) => { state = s; }, actions: { jump: { description: "Jump", handler: jump } } });
  game.onFrame(({ dt }) => {
    if (isKeyPressed("Space")) state = jump(state);
    state = physics(state, dt);
    draw(state);
  });

  // After
  const rules = defineGame({
    id: "my-game", revision: 1, tickRate: 60, setup: newGame,
    actions: { jump: { description: "Jump", available: (s) => s.onGround || "Already in the air", run: jump } },
    systems: [{ id: "physics", run: (s) => physics(s, 1 / 60) }],
  });
  const ticker = createTicker(rules);
  let world = createWorld(rules, { seed: 1 });
  const commit = (result: StepResult<typeof rules>) => { world = result.world; };
  registerAgent({ game: rules, world: () => world, commit });
  game.onFrame(({ dt }) => {
    if (isKeyPressed("Space")) ticker.queue({ type: "jump" });
    ticker.advance(dt, (once) => commit(step(rules, world, once)));
    draw(world.state);
  });
  ```

  A rule returns a new state and never edits the old one. Sounds, particles and the camera stay outside and follow from events. [Games with `step`](templates/default/docs/simulation.md) has the rest
- **Breaking: `stopSound()`** — it did nothing since sounds have instances. Use `stopInstance(id)` with the ID from `playSound()`, or `stopAll()`
- **Draw call capture** — `enableDrawCallCapture()`, `disableDrawCallCapture()`, `getDrawCalls()`, `clearDrawCalls()`, `findDrawCalls()`, `getDrawCallSummary()`, `assertDrawCallCount()`, `assertLayerHasDrawCalls()` and `assertScreenSpaceDrawn()`. Use `recordFrame()` and look at its lists
- **40 internal Rust operations** — camera, tilemap, font and per-shape calls that a frame now carries as data
- **Breaking: the store, mutation primitives, rule system and `WorldSnapshot`** — `step` replaces them. There is no compatibility layer

| Removed | Use instead |
| --- | --- |
| `createStore(state)`, `store.dispatch([set(…), update(…), push(…), removeWhere(…), removeKey(…)])` | An action whose `run` returns the new state |
| `transaction(state, mutations)` | `step(game, world, actions)`. A refused or failing action changes nothing |
| `store.observe(path, f)` for a rule | A reaction to an event |
| `store.observe(path, f)` for sound or UI | Read `result.events` |
| `store.getState()`, `store.replaceState(old)` | Keep the `world`. Assign an old one back to undo |
| `store.getHistory()` | A recording from `createRecorder()`. For what changed, `computeDiff(before, after)` |
| `store.query()`, `store.get()`, `store.has()` | `query(state, …)`, `get(state, …)`, `has(state, …)` |
| `enableComponentIndex()`, `getEntitiesWithComponent()` | Filter the entities |
| `createObserverRegistry()` | Events and reactions |
| `registerAgent({ store, … })` | `registerAgent({ game, world, commit })`, or `{ name, probes }` for a demo without rules |
| `system()`, `rule()`, `applyRule()`, `getApplicableRules()`, `extend()` from `@arcane/runtime/systems` | Actions, `available`, systems and reactions of `defineGame` |
| `captureWorldSnapshot()`, `restoreWorldSnapshot()`, `applyFSMRestore()`, `serializeSnapshot()`, `deserializeSnapshot()`, `diffSnapshots()`, `emptySnapshot()` | `encodeSnapshot()` and `decodeSnapshot()` on a `World`. Animation, tween and particle state is not captured |
- **Rust particle simulation** — only `spawnBurst()` used it. The burst now runs in TypeScript, the same way in a window and in tests
- **Physics snapshot ops** — internal Rust operations that no game could call. Their format lost joints, sleep and rotation

### Changed
- **Breaking: a color looks the same in every call** — what a color picker shows. Shapes, lines, `tint`, text with its outline and shadow, `setBackgroundColor()`, particles, trails, SDF fills and the colors of effect presets used to come out too bright: `rgb(100, 100, 100)` showed 168. To keep the old look, wrap the colors of these calls: `tint: fromLinear(GOLD)`, from `@arcane/runtime/ui`. An SDF fill takes hex strings, so give it the numbers that `fromLinear()` returns. Leave out `drawRect()`, `drawPanel()`, `drawBar()`, `drawSprite({ color })`, textures, flashes and transitions, which were right, and all lights, which stay amounts of light. Mixtures of two colors, as in gradients and fading particles, go through other colors than before. In your own shaders `in.tint` is converted, and parameters are not: call `to_linear()` on those that are colors. See [Colors](templates/default/docs/rendering.md#colors)
- **Breaking: places in manifests, explanations and `defineGame` errors** — `source` and `at` name a file from the project folder, `src/modules/armor.ts:13`, and not from the file that defines the game, `armor.ts:13` or `../encounter.ts:123`. Write the `test` of a run in the same way, `src/game.test.ts`, so that `arcane test` takes it
- **Breaking: many changed cells count as one change** — if over three plain values of one list changed, such as tiles in sight, `changes` of `execute_action`, `simulate_action` and `play_frames` has `{ path, count }` for the list. The tiles used to come first and could push the lost HP out of the 100 listed changes. Name the list in `paths` to get each cell
- **A shorter game guide** — `AGENTS.md` of a new project has 6.6 KB instead of 15.9. It begins with how to change one rule. Drawing is in `docs/drawing.md`, recordings and questions in `docs/recordings.md`, and the reading list for each genre at the end of `docs/game-patterns.md`
- **Breaking: spot lights and global illumination** — a spot light no longer glows in GI. It lights its cone directly, and occluders do not stop it. For the old round glow use `addPointLight()` or `addEmissive()`
- **Nine demos moved to `step`** — asteroids, character controller, gamepad platformer, hex strategy, isometric dungeon, menu flow, platformer, roguelike and tower defense. Real-time ones run on fixed ticks. They play as before, except: the dash of the gamepad platformer now moves the player, a game of menu flow now ends when its time is over and shows the best score of all games, and shots in asteroids leave one tick earlier. Demos that only draw give agents probes
- **Breaking: agent action results** — `execute_action` and `simulate_action` return `status`, `tick`, `events` and `changes` instead of the whole state. Name the parts you want in `paths`. A rejected action has a `code`. `list_actions` returns `{ tick, world, actions }`. `SimulateResult` is now `ActionResult`
- **Requests of agents are answered before a frame** — so the frame shows what they did. They used to run between drawing and display, so a picture asked for right after an action showed the game before it
- **Isometric dungeon** — W, A, S and D walk. The demo no longer takes the input away for its first four seconds to run a camera test. That test held a key which the demo did not read, so it measured nothing. It is now [camera-stop.test.ts](demos/isometric-dungeon/camera-stop.test.ts)
- **Breaking: assertions take a frame** — `assertSpriteDrawn(frame, filter)`, `assertTextDrawn(frame, content, filter)` and `assertNothingDrawnAt(frame, x, y)`
- **Breaking: physics throws in Node** — every physics function says that Node has no physics. It used to return 0 and stand still, so tests passed on nothing. Run such tests with `arcane test`
- **Breaking: `getCamera()`** — returns the camera that is shown, held within its bounds, with the exact zoom. The `skipBounds` option of `setCamera()` is gone
- **Breaking: unknown tilemaps and render targets throw** — an ID that was never created, or was destroyed, used to be ignored
- **Breaking: save keys in tests** — storage from `createFileStorage()` refuses the same keys without a window as with one
- **One host interface** — all engine code reaches Rust through `runtime/host/`. See [Architecture](docs/architecture.md#hosts-runtimehost)
- **Breaking: property tests** — `checkProperty()`, `assertProperty()`, `randomKeys()`, `randomClicks()`, `randomActions()` and `combineGenerators()` are gone. Declare invariants in `defineGame()` and use `checkRandomPlay()`. A game that updates from keys can make each key an action, as in [agent-testing](demos/agent-testing/agent-testing.test.ts)
- **Card battler, sokoban and the roguelike encounter run on `step`** — `createBattlerGame()`, `buildMove()` and `stepEncounter()` are gone. Outcomes are the same
- **Breaking: recordings hold actions** — `createRecorder()`, `replay()`, `encodeRecording()` and `decodeRecording()` in `@arcane/runtime/sim` replace the input-frame versions: `startRecording()`, `stopRecording()`, `createRecording()`, `diffReplays()`, `replayWithSnapshots()`, `compareReplaySnapshots()`, `serializeRecording()`, `deserializeRecording()`, `inputSequence()` and `emptyFrame()`. Old recordings cannot be read. An assertion past the end of a replay used to pass without a word, and `defaultDt` was never applied. Both are gone
- **Breaking: `createTASSession(game, start)`** — works on a game from `defineGame` and its typed actions. `play()` replaces `stepN()` and `fastForward()`, `world` replaces `frame`, and `recording()` replaces `getRecording()` and `getInputHistory()`
- **Breaking: goal search** — `findActions({ goal, moves, maxTicks })` replaces `findInput()`. It returns an object with a `status`: `"found"` with `ticks`, `"not-within-ticks"` or `"incomplete"`. The old `null` could mean either of the last two. A search stops after 10,000 distinct states in total, where it used to drop states beyond 10,000 at each depth. Raise `maxStates` if a search reports `"incomplete"`
- **Breakout runs on fixed ticks** — the game is the same at every frame rate, and P pauses it. `launchBall()` takes the launch angle instead of drawing it
- **Breaking: `findPath()` limits** — explores the whole grid by default instead of stopping after 10,000 tiles. `findPath()` and `findHexPath()` results have a new `truncated` field. When it is true, `found: false` does not mean the route is blocked
- **Breaking: saves use an explicit store** — `createSaveStore({ version, storage, prefix, migrations, validate, missingContent })` replaces `configureSaveSystem()`, `registerMigration()`, `serialize()`, `deserialize()`, `applyMigrations()`, `saveGame()`, `loadGame()`, `hasSave()`, `listSaves()` and `deleteSave()`. The store has `save()`, `load()`, `has()`, `list()`, `readRaw()` and `remove()`. See [Save migrations](docs/save-migrations.md)
- **Breaking: save format** — saves are written with the snapshot codec. Saves from 0.26 and earlier are not read: loading one gives the reason `"unknown-format"` and leaves the file alone
- **Breaking: save and load results** — `save()` returns a result to check. Failures have a `reason` and a `message` instead of `error`. `metadata.version` is the version stored in the file, also after a migration. Missing migrations and saves from a newer game version now fail instead of loading unchanged
- **Breaking: auto-save** — `createAutoSave({ store, getState, interval, options })` returns a timer with `update(dt)`. It replaces `enableAutoSave()`, `disableAutoSave()`, `updateAutoSave()`, `triggerAutoSave()` and `isAutoSaveEnabled()`
- **Breaking: screen space draws on top of the world** — anything with `screenSpace: true`, including `hud.*`, now covers all world content. Layers order items within world space and within screen space, not between them. For a fixed background behind the world, use `setBackgroundColor()` or a world sprite with `parallax: 0`
- **A missing image is pink** — in a window and in a browser, instead of nothing on the screen. The terminal says where it was looked for and where paths start. Tests read no images, so nothing changes there (#185)
- **New projects have `src/assets/`** in place of `assets/`, because paths start at the folder of the entry file. So `loadTexture("assets/hero.png")`, as in every example, finds the file. Old projects go on as they are (#185)
- **Breaking: soft edges need no option** — a sprite with a `depth` is blended if its texture has pixels that are partly transparent, and cut out otherwise. `translucent` is gone from `drawSprite`, `drawMesh`, `atlas.draw` and recorded frames: remove it. Before, painted figures had jagged edges unless they said that they are glass. Animated sprites could not say it at all (#185)

### Fixed
- **Dark HUDs** — scene lighting and global illumination no longer affect screen-space text, bars, panels, sprites and shapes. HUD text was nearly black in dark scenes. Post-processing still applies to the whole frame
- **Screen-space drawing cost** — screen-space sprites and text are several times cheaper to submit, because they no longer read the camera for each sprite
- **Screen-space details** — sprite shadows, `drawNineSlice()` and `drawTypewriter()` follow `screenSpace` and `withScreenSpace()`. Recorded frames say which space each item is in
- **Damaged saves** — file storage wrote over the save in place, so a crash or a full disk could destroy it. It now writes a temporary file and renames it over the save
- **Paths in save keys** — loading and deleting took keys such as `../x` and reached files outside the save folder. Every file operation now refuses such keys, and a save store reports the new reason `"invalid-key"`
- **Unreadable save files** — a save that could not be read, or was not UTF-8, looked empty to the host. It is now reported as `"storage-failed"`
- **Endless hot reload on Linux** — `arcane dev` counted reading a `.ts` file as a change. Each reload reads the files, so one read reset the game about once a second until exit
- **Direction turning** — `rotateDirection()` and `oppositeDirection()` added to the enum value, which is not in compass order, so turning north by two steps gave west. Negative steps could also return a value outside the enum
- **Global illumination** — light now travels as far as `cascadeCount` allows and stops at occluders on the way. Every compute pass used to run with the settings of cascade 0, and merging lost the distant light. Scenes with GI look brighter and cost more GPU time, mostly in the last cascade
- **GI quality changes** — `setGIQuality()` takes full effect while the game runs. The cascade textures used to keep their first size
- **GI position** — light and shadows from global illumination appear where the camera shows their sources, at any camera position and zoom. They used to land half a viewport too far right and down. Remove any offset you added to emissives or occluders to compensate
- **GI interval** — a fractional `interval` in `setGIQuality()` no longer leaves an unsampled gap between cascades
- **Lost RNG in saves** — a save turned an RNG handle into `{}` and `NaN` into `null` and reported success. RNG handles now continue from their cursor, and a value that cannot be saved is refused with its path
- **Overwritten saves** — saving no longer replaces a save that cannot be loaded
- **File storage** — a missing file read as an existing empty save, and failed writes were ignored
- **Diagonal paths** — `findPath()` with `diagonal: true` and no `heuristic` could return a path longer than the shortest one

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
