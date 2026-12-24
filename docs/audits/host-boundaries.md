# Host boundary audit

For [#44](https://github.com/jsvd/arcane/issues/44). It feeds the decision in [#46](https://github.com/jsvd/arcane/issues/46) and follows the [state audit](state-ownership.md). Timings are from revision `bae18d6` plus this branch, 24 December 2026. Claims and comparisons were rerun on `2adb7ad`. A host is whatever runs a game's TypeScript and carries out what it asks for: today Node, embedded V8 or a window.

> **Built since, 24 December 2026.** The [recommendation](#recommendation) is implemented in [#81](https://github.com/jsvd/arcane/issues/81). [After the change](#after-the-change) has the new counts and timings, and the [architecture](../architecture.md#hosts-runtimehost) describes the result. A [browser host](../browser.md) followed in [#36](https://github.com/jsvd/arcane/issues/36). The rest of this page is the measurement that led to it, at the revisions named above. The probes in `audit-host.mjs` now check what replaced each finding.

## Conclusions

1. **Keep Rust with embedded V8, and split it off behind one small host interface.** Speed gives no reason to replace it. An idle roguelike frame spends about 90 µs in script, of which about 11 µs is crossing into Rust.
2. **Arcane has four hosts, not two, and none is written down.** Each engine module guesses its host by looking for one op. Physics works in `arcane describe` and does nothing in `arcane test` [N3, F2].
3. **A second host is cheap.** 13 unmodified demo programs submit identical frames on a 49-line host with no Rust in it.
4. **Batching more calls is not worth doing for speed.** Sprites are already batched. Batching the rest helped one of three scenes. At 10,000 sprites, a needless object per sprite in the TypeScript packing cost six times what crossing does. That is fixed here.
5. **Native physics could not be replayed.** The same pile of boxes, run twice in one process, differed from the first tick. Fixed since: pairs now have a fixed order [F9].

## Evidence

Bracketed IDs are probes in `audit-host.mjs`. They assert what the code does today, defects included.

```sh
cargo build --release -p arcane-engine && cargo build --release -p arcane-core --example host_bench
export ARCANE=target/release/arcane HOST_BENCH=target/release/examples/host_bench
node scripts/audit-host.mjs --ops        # inventory, claims N and F. Runs in Node alone without the two variables
node scripts/compare-hosts.mjs           # the same demos on the native and the headless host
node scripts/bench-host.mjs raw.json     # measurements. Needs Linux, xvfb-run and a Vulkan driver
```

The prototypes compared here are at [`82c1a21`](https://github.com/jsvd/arcane/tree/82c1a21/scripts/host).

[host_bench.rs](../../core/examples/host_bench.rs) runs an unmodified game on the real ops and repeats the steps of `dev.rs` around it. [Raw samples](host-boundaries-raw.json.gz) are gzipped JSON.

**Machine.** Two shared virtual cores of a 2.1 GHz Xeon, 7 GB, Linux 6.18, Node 24.24.0 (V8 13.6), embedded V8 14.5, release build. Load was about 2.5. The GPU is lavapipe, which draws on the same two cores. **Its times say nothing about real hardware.** There was no sound device, gamepad or touch screen.

## Who provides what

Generated from the Rust registrations. The last column is a judgement.

| Operations | Ops | `arcane test` | `describe`, `inspect` | `arcane dev` | In a browser |
| --- | ---: | --- | --- | --- | --- |
| Input | 14 | No | No | Yes | DOM events, Gamepad API |
| Frame clock and viewport | 3 | No | No | Yes | requestAnimationFrame, ResizeObserver |
| Camera, background | 6 | No | No | Yes | Plain TypeScript state |
| Sprites | 2 | No | No | Yes | WebGPU. The packed buffer can be used as it is |
| Shapes and SDF | 6 | No | No | Yes | WebGPU. The WGSL can be reused |
| Tilemaps | 4 | No | No | Yes | Plain TypeScript, drawn as sprites |
| Lighting and GI | 13 | No | No | Yes | WebGPU. GI needs compute |
| Shaders, effects, targets | 10 | No | No | Yes | WebGPU. The WGSL can be reused |
| Textures | 5 | No | No | Yes | fetch and createImageBitmap, both asynchronous |
| Text metrics and fonts | 4 | No | No | Yes | Plain TypeScript metrics, WGSL shader |
| Audio | 10 | No | No | Yes | Web Audio, after a user gesture |
| Persistence | 4 | No | No | Yes | localStorage. IndexedDB would break the synchronous API |
| Physics | 23 | **No** | Yes | Yes | The Rust module compiled to WebAssembly |
| Agent, tests, UUID | 4 | 2 | 2 | 2 | Built in or trivial |

Node has none of them. `arcane dev` registers 106 of 108 ops [N2].

**Debug hooks are not ops.** The HTTP inspector, MCP server, rewind and error snapshots evaluate strings against `globalThis.__arcaneAgent` after the frame. That object is plain TypeScript, so a browser can call it directly. Frame capture needs the GPU. Hot reload needs the file watcher.

**What needs native code.** 73 of the 106 ops only read or write a struct when called: input, clock, camera, sprites, shapes, tilemaps, lighting, shaders, textures and audio. The device work happens later, in `dev.rs`, the renderer and the audio thread. Only file access, physics and font generation do real work inside the call. Physics imports nothing but `std` [N7], so it can move to WebAssembly.

### Fallbacks that change results

Engine modules test for a host 29 times in 19 files, by the presence of 23 different ops [N4]. A host that provides ops for solid textures but not `op_load_texture` gets texture 0 for everything. The memory host below hit exactly this.

| Call | Without a window | In `arcane dev` | |
| --- | --- | --- | --- |
| `getCamera` after `setCamera` | The origin at zoom 1, so `screenToWorld` is wrong | The camera that was set | F1 |
| `createBody`, `stepPhysics` | Every body is 0 and none moves, except in `describe` and `inspect`. 0 is also the first real ID | A simulation | F2 |
| `getTile` after `setTile` | 0 | The tile | F3 |
| `createSolidTexture` | 0 for every color | A new ID each | F4 |
| Saving under `slot.1` | Accepted | Throws | F5 |
| `getDeltaTime`, `onFrame` | 0, and the callback never runs | Measured time, every frame | F6 |
| `performance`, `setTimeout`, `structuredClone`, `TextEncoder`, `URL`, `fetch` | Present in Node, missing in `arcane test` | Missing | F8 |

These are not no-ops. A test can pass because physics did nothing.

## Where the time goes

All times are p50 / p95.

### One encounter tick

The generated roguelike, 167 sprites, 98 host calls and 16.5 KB across the boundary per idle frame. 15 runs of 600 frames after 300 of warm-up.

| Stage | Cost | How |
| --- | ---: | --- |
| Host copies input to the bridge | 0 / 1 µs | Timed |
| Simulation: one hero move, field of view, enemy turns | about 20 µs | Frames with a turn (109 / 210 µs) less those without (90 / 170 µs) |
| Marshalling: 62 camera reads, 35 other calls, one sprite buffer | about 11 µs | Call counts times the prices below, plus the buffer |
| Building draw calls in TypeScript | about 80 µs | The rest |
| Host takes the queues | 0 / 1 µs | Timed |
| Render, CPU: sort, encode and upload | about 92 µs | Timed in a window |
| Render, *software* GPU | 2.3 / 4.5 ms | Timed in a window |
| Present | 64 / 597 µs | Timed in a window, no display attached |

| One crossing | Time |
| --- | ---: |
| A TypeScript call, for scale | 1.5 ns |
| Numbers in, nothing out | 20 to 24 ns |
| Short string in, boolean out | 25 ns |
| 88-byte buffer in, parsed into a sprite | 44 ns |
| Nothing in, three numbers out as an array (`op_get_camera`) | 133 ns |

### A sprite-heavy frame

The same scene, stage by stage. Script stages are from five runs of 600 frames without a window. Render stages are from three runs of 150 frames in one.

| Stage | 1,000 sprites | 10,000 sprites |
| --- | ---: | ---: |
| Simulate: move and bounce | 4 / 6 µs | 40 / 140 µs |
| Pack in TypeScript | 24 / 41 µs | 252 / 313 µs |
| Cross into Rust and parse | 11 / 14 µs | 113 / 142 µs |
| Render, CPU: sort | 35 / 59 µs | 314 / 473 µs |
| Render, CPU: encode and upload | 62 / 102 µs | 234 / 341 µs |
| Render, *software* GPU: submit and wait | 2.4 / 4.4 ms | 17.0 / 23.9 ms |
| Present: acquire and present | 66 / 662 µs | 117 / 1,037 µs |

- The GPU row and the presentation row were measured on software Vulkan under Xvfb, with no display to wait for. A real display adds its own wait.
- The stages were run apart, in the order `render_frame` uses. Their sum is within 16% of `render_frame` itself.
- **Copies.** A sprite is written five times: 88 bytes in TypeScript, 80 as a command, 80 when `dev.rs` moves the queue, 64 as an instance, 64 into the GPU buffer. At 10,000 sprites that is 3.8 MB per frame.

### Startup, frames and memory

| `arcane dev` on the roguelike | |
| --- | ---: |
| Start to first answered frame, ten runs | 322 / 345 ms |
| The same with `tsc` installed, five runs | 986 / 1,069 ms |
| Parts, timed in `host_bench`: isolate, transpile and load, first script frame, renderer | 12, 100, 12, 76 ms |
| Interval between frames, 5,261 frames, *software GPU* | 2.7 / 3.7 ms |
| Reload | 119 / 191 ms |
| Resident memory before and after 172 reloads | 208, 203 MiB |
| Isolate and bridge alone, before and after 100 reloads | 48, 51 MiB |

Every start and reload transpiles every module again. There is no cache. Reloads do not leak visibly here. The roguelike makes few textures, so the solid textures that reload abandons do not show.

## Prototype 1: batch the frame

Per frame, the engine makes from 19 calls (isometric dungeon) to 533 (hex strategy). Sprites already cross in one call. The frequent ones are `op_get_camera`, once or twice for each glyph and screen-space sprite, `op_geo_triangle` and `op_set_shader_param`.

[host.ts](https://github.com/jsvd/arcane/blob/82c1a21/scripts/host/host.ts) reads all input in one call before the game's callback and submits all output after it. [native.ts](https://github.com/jsvd/arcane/blob/82c1a21/scripts/host/native.ts) connects it to Rust with two extra ops. Games and engine modules are unmodified.

| Scene | Calls | Script, unchanged | Run medians | Script, batched | Run medians |
| --- | ---: | ---: | --- | ---: | --- |
| Roguelike | 98 → 15 | 90 / 170 µs | 85 to 111 | 92 / 200 µs | 87 to 128 |
| Hex strategy, 508 triangles | 533 → 14 | 118 / 245 µs | 110 to 215 | 124 / 247 µs | 112 to 224 |
| Fixed encounter, 350 glyphs and tiles | 469 → 17 | 174 / 368 µs | 159 to 341 | 128 / 239 µs | 123 to 136 |

**Behavior.** All 13 demo programs that use only the ported ops gave the same sprites, shapes, camera, lights and colors in Rust, for 120 frames with input.

**Result.** The encounter gains 46 µs, which is what 350 fewer camera reads cost. Triangles gain nothing: writing twelve floats into a buffer costs as much as passing eleven to an op. A camera kept in TypeScript would give the same gain without batching.

**Deferring writes is not free.** A camera set while the game loads must survive the first read. An op that reads the camera inside Rust, such as `op_draw_tilemap`, sees the old one. Tilemaps have to move with it.

**Would be invalidated by** a scene with thousands of small calls, such as per-tile edits or `getBodyState` on many bodies, an expensive crossing, as in a browser worker, or a new `deno_core` version. Below about 1,000 calls a frame there is at most 0.15 ms to win.

### What did pay

`drawSprite` created a `DataView` for each sprite. Sharing one integer view of the same buffer is a small change with the same bytes, so it is in this branch with a [layout test](../../runtime/rendering/sprites-batch.test.ts).

| Pack in TypeScript, five alternating runs | Before | After |
| --- | ---: | ---: |
| 1,000 sprites | 99 / 205 µs | 27 / 57 µs |
| 10,000 sprites | 1,010 / 1,980 µs | 310 / 540 µs |
| Roguelike frame, 167 sprites | 144 / 313 µs | 145 / 310 µs |

The existing batch is worth keeping. With one crossing per sprite, 10,000 take 1,033 µs instead of 365.

## Prototype 2: a host without Rust

[memory.ts](https://github.com/jsvd/arcane/blob/82c1a21/scripts/host/memory.ts) implements the same interface in 49 lines and runs in Node. It hands out IDs, holds the camera and knows the font's metrics. It draws nothing.

| | |
| --- | --- |
| Same frames as the native host | 13 of 13 programs, 120 frames each, byte for byte |
| Not covered yet | 16 programs. They need post-processing, audio, GI, SDF, tilemaps, camera bounds, saves, gamepads, custom shaders, the bitmap font or physics |
| Not run in Node | 1, hello-world, because of its package alias |
| Check of the check | A wider viewport in the memory host fails the second comparison. A camera shifted by 1 in the shared code fails the first |

The two sides ran on different V8 versions, so this is also a first parity result for #14. [check-parity.mjs](../../scripts/check-parity.mjs) now compares the state of whole games after every tick. `Math.random` and `Date.now` were fixed in both, because several demos read them while drawing.

**Would be invalidated by** drawing. It shows that the interface carries what a renderer needs, not that a browser can draw it. Textures and sounds arrive late in a browser, and nothing here tested that. The fixed 60 Hz step hides any dependence on frame rate.

## Options

| Option | For | Against | |
| --- | --- | --- | --- |
| Keep as it is | No work | Each feature adds an op, a presence check and a fallback that may lie. A browser would have to imitate 106 ops | No |
| **Split behind a host interface** | One definition, honest headless behavior, renderer choice stays open | A breaking internal change across 20 modules | **Yes, high confidence** |
| Replace embedded V8 with Node or a browser shell | One JavaScript host fewer | Rewrites the window, input and renderer glue to save 11 µs a frame | No |
| Move the renderer to TypeScript and WebGPU everywhere | One renderer | 9,600 lines to replace before there is a browser build to compare with | Not now. #36 can test it on one scene |

## Recommendation

```ts
interface Host {
  readFrame(): FrameInput;                  // dt, viewport, keys, pointer, pads, touch
  submitFrame(frame: FrameOutput): void;    // camera, passes of packed draws, lights, audio commands
  load(asset: AssetRequest): AssetId;       // ID now, data later
  storage: StorageBackend;                  // exists already
  physics?: Physics;                        // absent means an error, not a silent zero
}
```

1. **One host object, chosen at startup.** Remove every `Deno.core.ops` check from engine modules. No compatibility layer.
2. **Headless is a host.** Node, `arcane test` and `describe` use the memory host. It keeps the camera, tiles and IDs, and records frames, so today's draw-call capture can go. Calling physics where there is none throws.
3. **State that needs no device moves to TypeScript:** camera, bounds, tilemaps, light lists and font metrics. The Rust particle ops and the physics snapshot ops are gone. This audit called both unreachable, but `spawnBurst()` did use the particle ops in a window. It now runs in TypeScript.
4. **Rust keeps** the window, GPU, audio, files, physics, reload and inspector.
5. **Input and time are data.** The frame's input goes to the game as a value. Rules get it through `step(state, action)` from the state audit, never from a global.

**Order.** Camera and tilemaps first, since other ops read them. Then the interface with a native adapter over the existing ops, then the memory host in `arcane test`, then deletion of ops nobody calls. Each step can be checked with `compare-hosts.mjs`.

**What would change this.** A real GPU or display showing that script or crossing time dominates a frame. Or #36 finding that Rust and wgpu compiled to WebAssembly run one scene acceptably, which would make a second renderer pointless. Both fit behind the same interface. `wgpu` in a browser was not tried: today's setup blocks on two asynchronous calls, which a browser does not allow.

### What it means for later issues

| Issue | Implication |
| --- | --- |
| [#14](https://github.com/jsvd/arcane/issues/14) ticks and replay | Record `FrameInput`, or the actions made from it. Native physics repeats on one platform since its pair order was fixed. `Math.sin` and `Math.cos` [differ](../simulation.md#numbers) between Node and embedded V8, so rules use the ones in `runtime/sim`. Rules must not call `performance`, `Date` or `Math.random` |
| [#25](https://github.com/jsvd/arcane/issues/25) materials | Make a material a resource with an ID, loaded like a texture. Do not add fields to the 22-value sprite record. Each batch creates its own GPU buffer, so measure batches, not calls |
| [#26](https://github.com/jsvd/arcane/issues/26) depth and stencil | Make `FrameOutput` an ordered list of passes first. Today tilemaps reach the queue at once and sprites at the end of the frame, so draw order between them is lost and a mask has nowhere to start or stop |
| [#36](https://github.com/jsvd/arcane/issues/36) browser | Implement `Host`, starting with the roguelike, which calls 15 ops today. Compare its frames with the memory host before drawing anything. The WGSL, sprite buffer and synchronous saves carry over |

## After the change

24 December 2026, [#81](https://github.com/jsvd/arcane/issues/81), compared with `82c1a21`. Same machine.

**What each host has.** 68 ops instead of 108, 67 of them in `arcane dev`. `arcane test` has 27 and `describe` 26, both with physics [N2, N3]. One module looks for the native engine, where 21 did [N4]. A test fails if another one does.

**Same frames.** 30 demo programs submit the same frames on three hosts: native, headless in embedded V8 and headless in Node, for 120 frames with keys. The physics playground runs on the first two only, because Node has no physics. Numbers are compared as the 32-bit ones that Rust receives. `Math.sin` differs between the two V8 versions in the last digits of a double. As a control, a headless window 4 pixels wider is reported at the first frame.

**Same drawing as before.** 29 of these programs gave Rust the same sprites, shapes, lights, shader parameters and camera as `82c1a21`, in the same order, for 60 frames with keys. The other is breakout, which was rewritten in between.

**Cost.** Script time per frame, p50 / p95, from 40 alternating runs of 600 frames after 300 of warm-up. Other work was running on the machine, so the lowest run median is given too.

| Scene | Calls | Before | Lowest | After | Lowest |
| --- | ---: | ---: | ---: | ---: | ---: |
| Roguelike | 37 → 20 | 130 / 219 µs | 80 | 129 / 260 µs | 81 |
| Hex strategy, 508 triangles | 532 → 20 | 233 / 401 µs | 127 | 222 / 419 µs | 117 |
| Fixed encounter | 107 → 22 | 132 / 282 µs | 105 | 122 / 258 µs | 89 |
| Tilemap showcase | 238 → 24 | 120 / 235 µs | 96 | 85 / 178 µs | 71 |
| 1,000 sprites | 1 → 7 | 41 / 89 µs | 37 | 47 / 100 µs | 41 |
| 10,000 sprites | 1 → 7 | 532 / 4,452 µs | 411 | 546 / 3,624 µs | 419 |

- **A small fixed cost was added.** Every frame now reads all its input, 3 to 7 µs, and sends camera, lights and background even if nothing changed. A scene that did neither pays 4 to 6 µs more. That shows at 1,000 sprites and is 0.04% of a 60 Hz frame.
- **Handing over the queues got cheaper.** Rust used to move the sprites into a second list after the script: 45 µs at 10,000 sprites, now under 1 µs. It is not part of the script time above.
- **Tiles** are packed in TypeScript now. The tilemap showcase still got faster, because setting and reading a tile no longer crosses into Rust.
- Sorting, encoding and presenting did not change beyond the noise. That was measured in a window on a software GPU, which says nothing about real hardware.

## Found nearby

- **Shift changed key names.** `isKeyDown("a")` was false with Shift held, and pressing A, then Shift, then releasing A left `a` down for good. Fixed: the window tracks physical keys, and letters keep their lowercase name. The DOM's `event.key` has the same trap, so a browser host needs the same rule.
- **Hot reload never stopped on Linux.** The watcher also reported files being opened, and a reload opens every module. One reload led to 65 in 12 seconds. Fixed in [#79](https://github.com/jsvd/arcane/pull/79).
- **Physics order was random.** `SpatialHash::get_pairs` walks a `HashMap`. It now sorts the pairs, and two runs agree for 1,000 ticks with joints and bodies that come and go. Fixed.
- `op_draw_tilemap` culled to 800 by 600 around the camera corner, which left three quarters of the window empty, and ignored an active render target. Fixed.
- `/frame_stats` computed `fps` from script time alone. Fixed.
- `op_load_file` and `op_delete_file` accepted keys with `../`. Fixed in [#79](https://github.com/jsvd/arcane/pull/79).
- `env.d.ts` said V8 has `setTimeout` and `crypto.getRandomValues`. It does not. Fixed.
