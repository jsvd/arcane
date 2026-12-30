# Upgrading a Game

```bash
cargo install arcane-engine --locked
arcane upgrade     # in the folder of the game, after a commit
arcane test
```

`arcane upgrade` writes the new version into `package.json` and brings `AGENTS.md`, the skills and the settings up to date. It replaces and removes only files that are as Arcane made them. Files that you changed stay, and it lists them. What games themselves have to change is below.

To stay on a version, install that one: `cargo install arcane-engine --locked --version 0.28.0`. A game says which it is for, and `arcane` tells you when it is another.

## From 0.31

**A test that looks at recorded circles** has to expect something else. `drawCircle()` and `drawEllipse()` are now one shape of a recorded frame, with the `type` `"ellipse"`, its middle in `points` and its `radii`. Before, they were 64 or more shapes of the type `"triangle"`. A test that counts triangles finds fewer, and one that looks for a circle can ask for it directly.

The picture is nearly the same: edges are smoother, and dots smaller than a pixel are lighter in place of flickering.

## From 0.30

Every custom shader has new functions now. If one of yours has the same name, the window stops with ``redefinition of `random_at` ``. `arcane test` does not notice it. Give yours another name: `random_at`, `sheet_color`, `sheet_byte`, `sheet_pixel`, `sheet_blended`. This finds them:

```bash
grep -rnE "fn (random_at|sheet_(color|byte|pixel|blended))\b" src
```

**A test that looks at recorded sprites** may have to expect something else for `drawSprite({ color })`. The sprite now has as its `color` the color times the `tint`, and a white `tint`. All plain colors have the same `textureId`. The picture is the same.

Pack your frame sheets again with `arcane frames`, and they take less memory. The old ones still work.

## From 0.28

### The engine is in the program

The engine, its declarations and its guides are no longer copied into a game. They are in the `arcane` program, and `arcane docs` and `arcane api` print them. `arcane upgrade` removes `runtime/`, `types/` and `docs/`, but no file of yours in them. It stops without a change if you edited the engine in `runtime/`. Such a game can stay as it is: a `runtime/` in a project is still used.

| Before | Now |
| --- | --- |
| `npm run web`, `node runtime/browser/build.mjs` | `arcane web` |
| `node runtime/assets/build.mjs`, `gallery.mjs` | `arcane assets`, `arcane gallery` |
| `node tools/pot.ts`, `node --import ./runtime/node.mjs tools/pot.ts` | `arcane run tools/pot.ts` |
| `node runtime/browser/play.mjs dist/web` | `arcane run @arcane/runtime/browser/play.mjs dist/web` |
| `import … from "../runtime/assets/sculpt.ts"` in `tools/` | `import … from "@arcane/runtime/assets/sculpt.ts"` |
| `tsc -p .` | `arcane check`, also in CI |

- **A script that paints or makes sounds** has to run once more after its imports changed. `arcane assets --check` names it.
- **An editor such as VS Code** underlines `@arcane/runtime`, because it does not ask `arcane` where the engine is. `arcane check` is right.
- **CI** has to install `arcane` to check types.
- What tsc and Node need as files lies in the cache of your system, about 3 MB for each version. You can delete it at any time. `ARCANE_CACHE_DIR` names another folder.

### Pictures

| Before | Now |
| --- | --- |
| A page or a window that starts again to free pictures | `unloadTexture(id)`, see [Giving Memory Back](../templates/default/docs/assets.md#giving-memory-back) |
| `await preloadAssets(paths)` | `preloadTextures(paths)`, and a loading screen while `getLoadingProgress() < 1`. A game without such a screen needs neither: `loadTexture()` is enough |

A JPEG, GIF, BMP or AVIF never showed in the window. `arcane check` and `arcane build` refuse them now. Save them as PNG or WebP.

## From 0.27

Only rigid bodies changed. In a window, F11 and Alt+Enter now switch to the whole screen. If your game uses them for something else, choose another key.

Bodies are part of the state now, and `stepPhysics` belongs into a system of a game made with `defineGame`. [Physics](../templates/default/docs/physics.md) has a whole game. Helpers such as `aabbOverlap()` are as they were.

| Before | Now |
| --- | --- |
| `createPhysicsWorld`, `destroyPhysicsWorld` | `createPhysics({ gravity: { x: 0, y } })` in `setup`. Nothing to destroy |
| `stepPhysics(dt)` in a frame | `stepPhysics(s.physics, 1 / 60)` in a system, which returns `{ physics, contacts }` |
| `const id = createBody({ type: "dynamic", … })` | `addBody(physics, { id: "ball", kind: createKind(shape), x, y })`. `static` is `fixed`, and `kinematic` is `moved` |
| `restitution`, `halfW` and `halfH` of an `aabb` | `bounce`, and a shape of the type `box` |
| `getBodyState`, `destroyBody` | `getBody(physics, "ball")`, `removeBody(physics, "ball")` |
| `setBodyVelocity`, `setBodyPosition`, `setBodyAngularVelocity` | `setBody(physics, "ball", { vx, vy })`, with `x`, `y`, `angle` and `spin` |
| `applyForce` | `stepPhysics(physics, dt, { ball: { x, y } })` |
| `createDistanceJoint`, `createRevoluteJoint`, and the soft ones | `addJoint(physics, { id: "rope", a, b, hold: { length } })`, `addPin`. Soft ones get a `spring` in `addJoint` |
| `raycast`, `queryAABB` | `castRay(physics, …)` with the same numbers, `bodiesIn`, `bodiesAt` |
| `getContacts`, `onBodyCollision` and the collision registry | `contacts` of `stepPhysics`, and events of the game |
| `createEntity(…, { body })`, `syncEntities`, `drawBody(id)` | Draw from the state, for example with `drawBody(body, { w, h, color })` |

A pile falls a little differently than before, because places have 64 bits. Numbers that you tuned by hand need another look.

## From 0.26.1

Nearly everything around state, saves and tests changed, and the old forms are gone. This page goes in the order in which you meet it. The [changelog](../CHANGELOG.md) has every change.

How much work it is depends on what the game uses. It was tried on two projects made with 0.26.1:

| Project | What changed |
| --- | --- |
| The template of 0.26.1, as it was | Two calls in `src/visual.ts`, both in [step 2](#2-correct-what-the-type-check-finds) |
| A game of 400 lines with a store, systems, agent actions, saves, physics, lights and buttons | Its rules, saves and tests, about half of the lines. Drawing, input map, camera, tweens, particles and buttons stayed |

### 1. Take the new engine files

A game from then has a copy of the engine in `runtime/`. Until you upgrade, you see one of these:

```text
[arcane] This is arcane 0.31.0, but /home/me/my-game/runtime is from version 0.26.1 or older. `arcane upgrade` moves the game to this one.
There is no module /home/me/my-game/runtime/systems.
```

Commit your game, then run `arcane upgrade` and `arcane check`. A game that is older than 0.26.1 has files that it does not know: delete `runtime/`, `types/` and `docs/` first, unless you wrote something in them.

### 2. Correct what the type check finds

Start with the errors that name something missing. Many others, such as `Parameter 's' implicitly has an 'any' type`, only follow from them.

| Message | What to write |
| --- | --- |
| `'name' does not exist in type 'GameConfig'` | Leave the name out of `createGame()`. It belongs to `registerAgent()` |
| `Property 'state' does not exist on type 'Game'` | Delete `game.state(…)` and register an agent, see [below](#what-agents-see) |
| `'getState' does not exist in type …`, or `Type 'GameState' is missing the following properties … id, revision, setup, actions` | The old form of `registerAgent()`. Also [below](#what-agents-see) |
| `"@arcane/runtime/state" has no exported member 'createStore'`, `'set'`, `'update'`, `'transaction'` … | [From the store to `step`](#from-the-store-and-systems-to-step) |
| `Cannot find module '@arcane/runtime/systems'` | The same |
| `"@arcane/runtime/persistence" has no exported member 'saveGame'`, `'loadGame'`, `'enableAutoSave'` … | [Saves](#saves) |
| `"@arcane/runtime/testing" has no exported member …`, or `'textureId' does not exist in type 'RecordedFrame'` | [Tests](#tests) |
| `'reverb' does not exist in type 'PlayOptions'` | `echo` and `echoDelay`. The old ones were never heard |
| `… no exported member 'stopSound'` | `stopInstance(id)`, with the ID that `playSound()` returned, or `stopAll()`. The old one did nothing |
| `… no exported member 'easingLinear'` | `linear` |
| `… no exported member 'getTouchPosition'`, `'getTouchCount'`, `'getTouchWorldPosition'` | `getTouches()`. Follow a finger by its `id` |
| `Type '"…"' is not assignable to type 'InputBinding'` | No key or button has this name. A key that is only known when the game runs is `{ type: "key", key }` |
| `'skipBounds' does not exist in type …` | Leave it out. `getCamera()` now returns the camera that is shown, held within its bounds |
| `'SpriteDirection' only refers to a type, but is being used as a namespace here` | `typeof SpriteDirection.N` as a type. The values are the same |

#### What agents see

A game without actions names what it measures. Agents look at that and press keys:

```ts
import { registerAgent } from "@arcane/runtime/agent";

let state = { player: { x: 0, y: 0 }, score: 0 };
registerAgent({ name: "my-game", probes: { player: () => state.player, score: () => state.score } });
```

If your game had `actions`, or if you want agents to preview, take back and replay, it needs `step`.

#### From the store and systems to `step`

Do you need it? If your rules are already functions such as `state = tick(state, dt)`, keep them. Replace `dispatch([set("hero.hp", 5)])` with `state = { ...state, hero: { ...state.hero, hp: 5 } }` and go on with [saves](#saves).

`step` is for games whose rules were in systems, or whose actions agents used. All rules go into one `defineGame()`, and keys, agents and tests call them in the same way. This is a whole game:

```ts
import { registerAgent } from "@arcane/runtime/agent";
import { createGame, hud } from "@arcane/runtime/game";
import { isKeyDown, isKeyPressed, shakeCamera } from "@arcane/runtime/rendering";
import { createTicker, createWorld, defineGame, step } from "@arcane/runtime/sim";
import type { StepResult } from "@arcane/runtime/sim";

type State = { x: number; hp: number; potions: number };

const rules = defineGame({
  id: "my-game",
  revision: 1,
  tickRate: 60,
  events: { hurt: { amount: "int" } },
  setup: (): State => ({ x: 0, hp: 20, potions: 2 }),
  actions: {
    walk: { description: "Walk for one tick", args: { dx: "int" }, run: (s, { dx }): State => ({ ...s, x: s.x + (dx * 130) / 60 }) },
    drink: {
      description: "Drink a potion",
      available: (s) => s.potions > 0 || "No potions left",
      run: (s): State => ({ ...s, potions: s.potions - 1, hp: Math.min(20, s.hp + 8) }),
    },
  },
  systems: [{
    id: "lava",
    run(s, ctx): State {
      if (s.x < 300) return s;
      const amount = ctx.rng.roll("1d6");
      ctx.emit("hurt", { amount });
      return { ...s, x: 0, hp: Math.max(0, s.hp - amount) };
    },
  }],
});

const ticker = createTicker(rules);
let world = createWorld(rules, { seed: 1 });

/** The only place where the game changes, for keys and agents. */
function commit(result: StepResult<typeof rules>): void {
  world = result.world;
  for (const event of result.events) if (event.type === "hurt") shakeCamera(event.amount, 0.2);
}
registerAgent({ game: rules, world: () => world, commit });

const game = createGame();
game.onFrame(({ dt }) => {
  if (isKeyPressed("q")) ticker.queue({ type: "drink" });
  ticker.advance(dt, (once) => {
    const held = isKeyDown("ArrowRight") ? [{ type: "walk", dx: 1 } as const] : [];
    commit(step(rules, world, [...held, ...once]));
  });
  hud.text(`HP ${world.state.hp}`, 10, 10);
});
```

| Was | Is |
| --- | --- |
| `createStore`, `store.getState` | `createWorld(rules, { seed })` and `world.state` |
| `store.dispatch([set(…), update(…), push(…), removeWhere(…), removeKey(…)])`, `transaction` | An action or system whose `run` returns the new state. If it refuses or throws, nothing changes |
| `rule("drink").when(…).then(…)`, `applyRule` | An action. `available` returns `true` or the reason, and `step` puts a refused action into `rejected` |
| `getApplicableRules` | `legalActions(rules, world.state)`, or `list_actions` for agents |
| `extend(combat, …)` with `replaces` | A value in the state that the rule reads, set by a [start option](../templates/default/docs/simulation.md#start-options), such as `{ hard: true }`. For a feature of its own, a [module](simulation.md#modules) |
| `store.observe(path, …)` for sounds, tweens and UI | Emit an event in the rule and read `result.events` in `commit` |
| `store.observe(path, …)` for another rule | A reaction to an event |
| `store.replaceState`, for undo or a new game | Assign a `world` |
| `store.getHistory` | A recording from `createRecorder(rules, { seed })`. For what changed, `computeDiff(before, after)` |
| `store.query`, `get`, `has` | `query(state, …)`, `get(state, …)`, `has(state, …)` |
| `enableComponentIndex`, `getEntitiesWithComponent` | Filter the entities |
| A PRNG in the state: `rollDice(s.rng, "1d6")`, `randomInt(s.rng, 1, 4)` | `ctx.rng.roll("1d6")`, `ctx.rng.int(1, 4)`. The world keeps the cursor, so delete the field |
| `speed * dt` | `speed / 60`. A tick always takes the same time |

A rule must not read keys or frame time, and must not draw or play sounds. If it does, it throws and says what to do instead. [Games with `step`](../templates/default/docs/simulation.md) has the rest.

#### Saves

```ts
import { createAutoSave, createFileStorage, createSaveStore } from "@arcane/runtime/persistence";

type State = { hp: number };
let state: State = { hp: 20 };
const saves = createSaveStore<State>({ version: 2, storage: createFileStorage() });

const saved = saves.save(state, { slot: "save1", label: "Level 3" });
if (!saved.ok) console.warn(saved.message);

const loaded = saves.load("save1");
if (loaded.ok) state = loaded.state;
else console.warn(loaded.reason, loaded.message);

const autoSave = createAutoSave({ store: saves, getState: () => state, interval: 60 });
autoSave.update(1 / 60); // each frame, with dt
```

- `hasSave`, `listSaves` and `deleteSave` are `saves.has()`, `saves.list()` and `saves.remove()`. Migrations go into `createSaveStore({ migrations })` instead of `registerMigration`.
- In a game on `step`, save the `world` and not its state. It holds the dice too.
- **Saves of your players are lost.** A file from 0.26 gives the reason `unknown-format` and stays where it is. `save()` refuses to write over it, with `slot-unreadable`. Ask the player, then call `saves.remove(slot)`, or use another slot name from now on.

#### Tests

| Was | Is |
| --- | --- |
| `enableDrawCallCapture`, `getDrawCalls`, `findDrawCalls` | `const frame = recordFrame(() => draw(state))`, then `frame.sprites`, `frame.texts` and the [other lists](../templates/default/docs/testing.md) |
| `assertSpriteDrawn(filter)`, `assertTextDrawn(text)`, `assertNothingDrawnAt(x, y)` | The same with the frame first: `assertTextDrawn(frame, "HP")` |
| `checkProperty`, `assertProperty`, `randomKeys` | Invariants in `defineGame()` and `assertPassed(checkRandomPlay(rules, { seed: 1 }))` |
| `startRecording`, `replay(recording, update, state)` and the snapshots of replays | `createRecorder` and `replay` in `@arcane/runtime/sim`, which record actions and not keys. Old recordings cannot be read |
| `createTASSession(state, update)` with `findInput` | `createTASSession(rules, { seed: 1 })` with `findActions`. [What it returns](../templates/default/docs/testing.md) |
| `captureWorldSnapshot`, `serializeSnapshot` | `encodeSnapshot(world)` and `decodeSnapshot(text)` in `@arcane/runtime/state` |

Rigid bodies changed once more after 0.27.0. If your game has any, go straight to [the new ones](#from-027).

To put things in place for a test, change the state of a world: `{ ...world, state: { ...world.state, x: 299 } }`.

### 3. Look at the game

**No check finds these.** The game runs and is different. Compare it with a picture from before.

| What you see | Why, and what to do |
| --- | --- |
| **Shapes, tinted sprites, text, particles and the background are darker** | They were too bright: `rgb(100, 100, 100)` showed 168. Now a color looks as in a color picker. Choose lighter colors, or keep the old look with `fromLinear(color)` from `@arcane/runtime/ui`. `drawRect()`, `drawPanel()`, `drawBar()`, `drawSprite({ color })` and textures were right before. [Colors](../templates/default/docs/rendering.md#colors) |
| The HUD is brighter in dark scenes | Lights no longer reach what is drawn with `screenSpace: true`. Remove what you did against it |
| A sprite or a text is hidden by something on its layer | One layer is drawn in the order of the calls. It was sorted by texture, with text on top. Draw it later, or on a higher layer |
| `A layer has to be a whole number` | It was rounded. To sort by the feet, use `depth: y` |
| Something with `screenSpace: true` hides the world | It is now above everything in the world, whatever its layer. For a background behind the world, use `setBackgroundColor()` or a sprite with `parallax: 0` |
| Sprites beside their scene node, images too dark, lights in the wrong place | `applyToSprite()`, `loadTexture(…, { filtering: "linear" })` and global illumination were wrong. Remove your corrections |
| A spot light no longer glows in global illumination | It now lights its cone directly. For the old round glow, `addPointLight()` or `addEmissive()` |
| An action that is bound to a stick goes the wrong way | `getActionValue()` was below 0 for `direction: -1`. It is now from 0 to 1. Subtract left from right |
| Lines 1 thick are wider and paler | Edges of shapes are smooth now, and a line on whole numbers lies on two rows of pixels. Add 0.5 to its place. Pictures of discs that stood in for `drawCircle()` can go |
| Somebody who walks diagonally takes another way, or finds none | `findPath()` with `diagonal: true` no longer goes between two walls that touch at their corners. If your map needs that, pass `corners: "squeeze"`. With `cost`, a diagonal step now costs √2 times its tile, so a limit on `result.cost` may have to be higher |
| A few seeds of `generate()` give another level | It gave up a level when it had to take back more than one tile, and used the next seed. Now it finishes the level. If a seed is saved or written in your game, look at it, or save the level itself |
| A sprite with a shader shows the numbers of the frame before | `setShaderParam()` and `set()` of an effect count for what is drawn after them. Set them before you draw |
| A sound of `playSoundAt()` is louder or quieter than before, and `pan` is heard in a window | It fell off in one way in a window and in another on a page, and `maxDistance` did nothing. Now it is silent from `maxDistance` on, which is 500 world units if you do not say it |
| Up and down are swapped on a gamepad | `LeftStickY` was 1 for up. It is now -1, as documented. Remove your minus |
| An error for an unknown tilemap or render target | These calls did nothing, and now throw |

### 4. Tools that you wrote yourself

- `execute_action` and `simulate_action` return `status`, `tick`, `events` and `changes`, not the whole state. Name the parts that you want in `paths`. `list_actions` returns `{ tick, world, actions }`. See [Agent tooling](agent-tooling.md).
- `get_frame_stats` returns `{ fps, frame_ms, script_ms, draw_calls, render_passes }`. `script_ms` was `frame_time_ms`, and `draw_calls` was the number of sprites.
- The MCP server and the inspector answer only programs on the same computer, and no web pages.

### 5. Delete what the engine does now

The type check finds what is broken. It does not find code of yours that still works and is no longer needed. This prints where a game may have some:

```bash
grep -rnE "matchMedia|visibilitychange|Date\.now|setInterval|requestAnimationFrame|registerHooks|zlib|deflate|process\.env|tools/list\b|new WebSocket|Math\.abs\(getActionValue|@types/node" src tools package.json
```

A hit is a place to look at, and not a mistake. In a game of 9,600 lines it found six of the thirteen things that its author took out later. The table has the rest. Take one thing out at a time, and run the tests after each.

| If your game has | The engine has |
| --- | --- |
| **Fingers and pads** | |
| Code that guesses which finger is which, by distance | `getTouches()`. Each finger keeps its `id` until one frame after it was lifted, then with `phase: "end"` |
| A stick for the thumb that you draw and follow | `setTouchControls(input, { stick: "left", buttons })`. The game reads it as the stick of a gamepad |
| A second set of actions for menus, or a timer against a stick that flies past | `isActionPressed()` is true once when a stick is pushed |
| `Math.abs()` or a sum around the values of a stick | `getActionValue()` is from 0 to 1 in each direction |
| `matchMedia` for fingers, or for less motion | `isTouchDevice()` and `prefersReducedMotion()` |
| **Leaving and saving** | |
| A clock that notices that the player was away, or a save every second | `isLeaving()` is true in the last frame before the page is hidden or the window closes |
| Migrations for save files and once more in `registerAgent({ saves })` | `createWorldSaves(game, { version, migrations })` for both |
| **Drawing** | |
| Pictures of discs, rings or lines because shapes had steps | Edges of shapes are smooth |
| A second font for bold text | An outline in the color of the letters has no seam. It does not move the letters apart |
| Layers that only keep sprites in order | Sprites of one layer are drawn in the order of the calls |
| A texture written to a file only to smooth it | `uploadRgbaTexture(…, { filtering: "linear" })` |
| A packer and a shader of your own for figures with hundreds of frames | `arcane frames` and `drawSheetFrame()`. A shader for cracks or light gets the colors from `sheet_color()` |
| A loop of your own that turns frame time into ticks, for rules without `defineGame` | `createTicker({ tickRate: 60 })` |
| Code that finds figures by their `id` and draws them between two ticks | `mixPlaces()` |
| Copies of a shader because all sprites shared its numbers | `setShaderParam()` counts for the sprites that are drawn after it |
| **Sound** | |
| Timers or a long file for notes that follow each other | `playSound(note, { delay: 400 })`, in milliseconds |
| Volume and side of a sound at a place, worked out by hand | `playSoundAt()` with `maxDistance` and `refDistance` |
| A script that compares names of sounds with a folder | `arcane check` says which images and sounds do not exist |
| **Ways and levels** | |
| A search of your own for bodies that jump or move freely | `findPlacePath()` |
| An action or a variable that opens the game at a level | `startOptions({ level: 1 })`, then `arcane dev --set level=3`, and `?level=3` in a page with `--debug` |
| **Tools** | |
| Played runs in `evidence` for `arcane explain`, and lists of drawn fields | Random games and `draw: (state) => …` in `registerAgent()`. Keep runs for what the answers call unknown |
| A `revision` that you raise with every rule, and no recording in a file | Leave it out |
| A loop that plays many games with a scripted player | `playCorpus()` |
| `registerHooks` so that Node finds `@arcane/runtime` | `arcane run tools/measure.ts` |
| A hidden window and a client for the MCP server, to take pictures | `arcane call src/visual.ts play_frames '{"steps":[{"frames":60}],"capture":"walk.png"}'` |
| Code that writes PNG files | [`runtime/assets/png.mjs`](../templates/default/docs/assets.md#pictures-from-your-own-script) |
| A script that opens the page in a browser, with fingers and a notch | `arcane run @arcane/runtime/browser/play.mjs dist/web '["title"]'` |
| `@types/node` only so that `tools/` is checked | `arcane check` looks at `tools/` without it too |
| A script that translates what the page says, or replaces it after the build | `arcane web --words words.json` |
| An icon or a manifest that you add to the page after the build | `arcane web --icon icon.png` |

[Corrections of old mistakes](#3-look-at-the-game), such as images that you made darker or a minus for a gamepad, are in step 3, because they do harm now.
