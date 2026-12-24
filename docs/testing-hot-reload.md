# Hot Reload

Save a file while `arcane dev` runs, and the game goes on at the same tick with the new code. If the new code does not work, the old code goes on and the reason is printed. How this is tested is [below](#tests).

## What happens on an edit

1. The file watcher waits until no `.ts` file has changed for 200 ms. An agent can call `hot_reload` instead of waiting.
2. If none of the files that the game loaded has another text, nothing happens.
3. The types are checked, unless `ARCANE_SKIP_TYPE_CHECK` is set.
4. The old game hands over its world: tick, random cursor and state, as text.
5. The new code is loaded **in a second V8 isolate**, with its own list of textures, sounds and draws. The old game waits, untouched.
6. The new code plays one hidden frame, because some games set themselves up in the first one. Then it takes the world, migrates a copy and checks it, and plays a frame that is shown. Both frames take no time and read no keys.
7. If a file changed meanwhile, as when an editor or a slow disk had written only half of it, the steps from 3 on start again, three times at most. What was tried is dropped and nothing is reported.
8. If all of that worked, the new isolate takes the place of the old one. If not, it is dropped.

So a failed edit cannot damage the running game. It keeps its tick, its variables, its camera and its sounds, because it never stopped existing. The code is in [reload.rs](../cli/src/commands/reload.rs) and [reload.ts](../runtime/agent/reload.ts).

## What is kept

| | Kept | Starts over |
| --- | --- | --- |
| World of a game on `step` | Tick, random cursor and state | |
| Variables outside the world: menus, animations, camera, recorders | | Yes |
| Textures from files | On the GPU, with their IDs. An image that changed on disk is not loaded again | |
| Other textures, render targets, materials, shaders, effects | | Freed, then created by the new code |
| Sounds and music | | Stopped, then played by the new code. Volumes are 1 again |
| Keys, mouse and gamepad | Held keys stay held. A key press is not repeated | |
| Pause by an agent | Yes | |
| Save files | Never read or written by a reload | |

The world is kept for a game that registers with [`registerAgent({ game, world, commit })`](simulation.md#agents). Every other game starts over, and the log says why:

- It does not run on `step`, so nothing knows all of its state.
- [Native physics](architecture.md) is running. Its bodies are not in the world.

To start a new game on purpose, call `hot_reload` with `{"state":"reset"}`, or restart `arcane dev`. A world is never dropped silently: it is kept, or the reload is refused, or you asked for a reset.

## A state with another shape

The state is read by the [rules of save files](save-migrations.md): a version, migrations, `validate` and `missingContent`. Give `registerAgent` the same ones as `createSaveStore`:

```ts
const rules = { version: 2, migrations: [addMana], validate: checkReferences };
const saves = createSaveStore<State>({ ...rules, storage: createFileStorage() });
registerAgent({ game, world: () => world, commit, saves: rules });
```

Without `saves` the version is 1. The reload is refused, and the old code goes on, when

- the first state of a new game has other fields or types than before, and the version is the same. The message names the first one: `state.hero.mana is new`,
- there is no migration from the old version, or the old version is newer, as after going back to an older revision,
- `validate`, `missingContent` or a `state` invariant of the new code rejects the world,
- the new code registers another game, or none. A game with other [modules](simulation.md#modules) is still that game, but it needs a migration,
- a [branch with other rules](agent-tooling.md#comparing-rules-in-a-running-game) is live. Discard the branches and reload again.

**Something else besides the world.** By default the world is given to `commit`, without events. A game with a [recorder](simulation.md#recordings) needs a new one, because the old one is gone:

```ts
registerAgent({
  game, world: () => recorder.world, commit,
  restore: (world) => { recorder = createRecorder(game, { world }); },
});
```

The recording then starts at the tick of the reload. See the [encounter viewer](../demos/roguelike/encounter-visual.ts).

## Revisions

The code that runs has a number. It starts at 1, and every attempt to load other code gets the next one, also if it is refused. `hot_reload` waits for the result:

```json
{ "status": "reloaded", "revision": 4, "state": "kept", "tick": 12, "ms": 160 }
{ "status": "unchanged", "revision": 4 }
{ "status": "refused", "code": "refused", "revision": 4, "refused": 5, "error": "Failed to load module: Parse error: …" }
```

- **The watcher and agents share one path.** Whoever comes second for the same edit gets `unchanged`, or the same refusal again. Nothing is loaded twice. After a type error the types are checked again, because `tsc` also reads files that the game does not load.
- **Stale requests.** Send the `revision` you worked with, and the reload runs only if the game still runs that one. Otherwise the code is `stale` and nothing is done.
- **Files that never settle** are refused with `The files changed while they were read`. A later request tries them again.
- `get_frame_stats` says which revision runs.

## A game that hangs

A frame that takes longer than 2 s is stopped, and the game is paused. New code gets 10 s to load and play its first frame. An action of an agent gets 10 s.

- **The world survives.** A step replaces the world only when it is done, so the world is the one of the last finished tick. The game still answers `observe`. Save a fix, and it goes on from there. `resume` tries the same code again.
- **If the world cannot be read** in 2 s, or reading it throws, the new code starts a new game and says so. There is no other copy of the world.
- **Native code cannot be stopped,** only scripts. If a call into the engine never returns, the watchdog says so and the process has to be ended. The last save files are all that is left then.
- A game without `step` may have stopped halfway through a change of its variables. It starts over with the next edit anyway.

## Pause

`pause` stops calling the game's frames, in any game. `resume` goes on, without making up the time. While paused, the window shows the last picture, and `observe`, `play_frames` and actions work. After an action one frame is drawn that takes no time and reads no keys. A real-time game can so be stepped tick by tick, and an action with a `tick` is not stale. Reloads keep the pause.

The game's own pause, such as that of a [ticker](simulation.md#fixed-ticks), is separate.

## Limits

- **Only the first new game is compared.** The shape check looks at the state of a new game before and after the edit. It skips lists and empty values, and it does nothing when the two start with different seeds, as with `Date.now()`. A record whose keys come from content counts as a changed shape when the content changes.
- **A game can fail later.** The trial is one frame. If frame 30 throws, the new code already runs. Its world is still kept for the next edit.
- Saves that new code writes while it is on trial are held back. They are written when it is accepted and dropped when it is refused.
- Two isolates need the memory of both for a moment.
- The first start has no older code to fall back on. An error there ends `arcane dev`.
- The watcher sees `.ts` files. For a changed `.json` module call `hot_reload`. For a changed sound use `{"state":"reset"}`, and for a changed image restart.

## Two isolates on one thread

V8 keeps a stack of entered isolates per thread, and an isolate may only be dropped when it is on top. The new isolate is created above the old one. A refused one is on top, so it can go. An accepted one leaves the stack, the old one is dropped, and the new one enters again. `ArcaneRuntime::replace_with` does this. Dropping the old one directly aborts the process.

## Tests

| Test | What it covers |
| --- | --- |
| [reload.test.ts](../runtime/agent/reload.test.ts) | The kept world against an uninterrupted run, migrations, every refusal |
| `cargo test -p arcane-engine reload` | Two isolates, held saves, hangs, half-written files, revisions, textures and sounds bound once in 20 edits. No window |
| [check-reload.mjs](../scripts/check-reload.mjs) | A real window: 100 edits, bad edits, a hang, and the roguelike encounter before its hit |
| [check-session.mjs](../scripts/check-session.mjs) | A real window: two bad edits and a good one in [one session](../demos/roguelike/README.md#one-session-with-all-of-it) with forks and compared rules |

```sh
cargo build && node scripts/check-reload.mjs       # 100 edits, needs Xvfb and Vulkan
node scripts/check-reload.mjs 10                   # fewer edits
```

One run of 100 edits, on a shared two-core machine with software Vulkan and a load of about 6, without the type check:

| | Release build | Debug build |
| --- | --- | --- |
| Requested reload | median 195 ms, 95% under 295 ms, longest 318 ms | median 2.0 s, longest 3.0 s |
| Resident memory at the start, after 20 edits, after 100 | 174, 189, 190 MiB | 192, 207, 208 MiB |
| Textures on the GPU before and after | 3, 3 | 3, 3 |

The type check comes on top, and is often the longest part. The machine has no sound device, so sounds were only checked as commands.
