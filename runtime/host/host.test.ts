import { assert, describe, it } from "../testing/harness.ts";
import { playFrame, recordFrame } from "../testing/frames.ts";
import { headless, host } from "./index.ts";
import { createHeadlessHost } from "./headless.ts";
import { createNativeHost } from "./native.ts";
import * as R from "../rendering/index.ts";
import { drawCircle, drawLine } from "../ui/shapes.ts";
import { clearSdfEntities, flushSdfEntities, sdfCircle, sdfEntity } from "../rendering/sdf.ts";
import { createInputMap, getActionValue, isActionDown, isActionPressed } from "../input/actions.ts";
import { WASD_ARROWS } from "../input/presets.ts";

/** Node only: `arcane test` cannot list files. */
const fs = (globalThis as any).process?.getBuiltinModule("node:fs");

describe("the host boundary", () => {
  if (fs) {
    it("is the only place that knows the native engine", () => {
      const files: string[] = fs.globSync("runtime/**/*.ts").map((path: string) => path.replaceAll("\\", "/"))
        .filter((path: string) => !path.endsWith(".test.ts"));
      assert.ok(files.length > 100);
      const offenders = files.filter((path) => /\bDeno\??\.|\bops\??\.op_/.test(fs.readFileSync(path, "utf8")));
      assert.deepEqual(offenders.sort(), [
        "runtime/host/index.ts", "runtime/host/native.ts",
      ]);
    });
  }

  it("is a headless host in tests", () => {
    assert.ok(headless !== null && host === headless);
  });
});

describe("frame input", () => {
  it("is one value per frame, which every reader sees until the next one", () => {
    const touches = [{ id: 1, x: 9, y: 8 }, { id: 2, x: 7, y: 6 }];
    const read = () => ({
      dt: R.getDeltaTime(),
      viewport: R.getViewportSize(), scale: R.getScaleFactor(),
      keys: [R.isKeyDown("a"), R.isKeyPressed("a"), R.isKeyPressed("Space"), R.isKeyDown("b")],
      typed: R.getTypedText(),
      mouse: R.getMousePosition(), world: R.getMouseWorldPosition(),
      buttons: [R.isMouseButtonDown(0), R.isMouseButtonDown(1), R.isMouseButtonPressed(0)],
      pad: [R.getGamepadCount(), R.getGamepadName(), R.isGamepadButtonDown("A"), R.isGamepadButtonPressed("A"),
        R.getGamepadAxis("LeftStickX"), R.getGamepadAxis("LeftStickY")],
      touch: [R.isTouchActive(), ...R.getTouches()],
    });
    let seen: unknown;
    R.onFrame(() => { seen = read(); });
    R.setCamera(100, 0, 2);
    playFrame({
      dt: 0.25, viewport: { width: 400, height: 300, scale: 2 }, keysDown: ["a"], keysPressed: ["Space"],
      typedText: "é ", mouse: { x: 20, y: 30, down: [0], pressed: [] },
      gamepad: { count: 2, name: "Pad", down: ["A"], pressed: [], axes: { LeftStickX: -0.5 } }, touches,
    });
    const expected = {
      dt: 0.25, viewport: { width: 400, height: 300 }, scale: 2,
      keys: [true, false, true, false], typed: "é ",
      mouse: { x: 20, y: 30 }, world: { x: 110, y: 15 }, buttons: [true, false, false],
      pad: [2, "Pad", true, false, -0.5, 0],
      touch: [true, { id: 1, x: 9, y: 8, phase: "start" }, { id: 2, x: 7, y: 6, phase: "start" }],
    };
    assert.deepEqual(seen, expected);
    assert.deepEqual(read(), expected); // An agent that looks between frames
    playFrame();
    assert.deepEqual([R.getDeltaTime(), R.isKeyDown("a"), R.isTouchActive()], [1 / 60, false, false]);
    R.setCamera(0, 0);
  });

  it("reaches actions bound to gamepads and touch", () => {
    const map = createInputMap({
      jump: ["GamepadA"], tap: [{ type: "touch" }],
      move: { bindings: [{ type: "gamepadAxis", axis: "LeftStickX", direction: 1 }], analog: true },
    });
    let seen: unknown;
    R.onFrame(() => {
      seen = [isActionDown("jump", map), isActionPressed("jump", map), isActionDown("tap", map), getActionValue("move", map)];
    });
    playFrame({
      gamepad: { count: 1, name: "", down: ["A"], pressed: ["A"], axes: { LeftStickX: 0.75 } }, touches: [{ id: 1, x: 1, y: 1 }],
    });
    assert.deepEqual(seen, [true, true, true, 0.75]);
    playFrame();
    assert.deepEqual(seen, [false, false, false, 0]);
  });

  it("keeps the name of a finger when another one is lifted, and says when each came and went", () => {
    const map = createInputMap({ tap: [{ type: "touch" }] });
    let seen: unknown[] = [];
    R.onFrame(() => { seen = [...R.getTouches().map(({ id, x, phase }) => `${id} ${phase} ${x}`), R.isTouchActive(), isActionPressed("tap", map)]; });
    const touch = (...fingers: [id: number, x: number][]) => {
      playFrame({ touches: fingers.map(([id, x]) => ({ id, x, y: 0 })) });
      return seen;
    };
    assert.deepEqual(touch([1, 10]), ["1 start 10", true, true]);
    assert.deepEqual(touch([1, 12], [2, 300]), ["1 hold 12", "2 start 300", true, true]);
    assert.deepEqual(touch([1, 12], [2, 300]), ["1 hold 12", "2 hold 300", true, false]);
    assert.deepEqual(touch([2, 301]), ["2 hold 301", "1 end 12", true, false]);
    assert.deepEqual(touch(), ["2 end 301", false, false]);
    assert.deepEqual(touch(), [false, false]);
  });

  it("says whether the player uses fingers and wants less motion, and no where the host cannot tell", () => {
    let seen: boolean[] = [];
    R.onFrame(() => { seen = [R.isTouchDevice(), R.prefersReducedMotion()]; });
    playFrame();
    assert.deepEqual(seen, [false, false]);
    playFrame({ touchDevice: true });
    assert.deepEqual(seen, [true, false]);
    playFrame({ reducedMotion: true });
    assert.deepEqual(seen, [false, true]);
  });

  it("asks for the whole screen once, and says what the host says", () => {
    const wants = [undefined, true, undefined, false];
    let frame = 0;
    const seen: boolean[] = [];
    R.onFrame(() => {
      const wish = wants[frame++];
      if (wish !== undefined) R.setFullscreen(wish);
      seen.push(R.isFullscreen());
    });
    const asked = [{}, {}, { fullscreen: true }, {}].map((input) => {
      playFrame(input);
      return headless!.lastFrame!.fullscreen;
    });
    assert.deepEqual(asked, wants);
    assert.deepEqual(seen, [false, false, true, false]);
  });

  it("says in which frame the player leaves", () => {
    const seen: boolean[] = [];
    R.onFrame(() => { seen.push(R.isLeaving()); });
    for (const leaving of [undefined, true, undefined]) playFrame({ leaving });
    assert.deepEqual(seen, [false, true, false]);
  });

  it("presses an action once when a stick is pushed, until it has come back", () => {
    const map = createInputMap(WASD_ARROWS);
    const seen: string[] = [];
    R.onFrame(() => { seen.push(["left", "right"].filter((action) => isActionPressed(action, map)).join() || "-"); });
    const push = (x: number) => playFrame({ gamepad: { count: 1, name: "", down: [], pressed: [], axes: { LeftStickX: x } } });
    for (const x of [-0.4, -0.5, -1, -0.6, -0.2, -0.8, 1, 1]) push(x);
    playFrame(); // At rest an axis is left out
    push(0.9);
    assert.deepEqual(seen, ["-", "left", "-", "-", "-", "left", "right", "-", "-", "right"]);
  });
});

describe("a frame", () => {
  it("carries the camera, background and lights of the moment it ends", () => {
    const frame = recordFrame(() => {
      R.setCamera(3.6, -2, 1.5);
      R.setBackgroundColor({ r: 0.1, g: 0.2, b: 0.3 });
      R.setAmbientLight(0.5, 0.25, 0.125);
      R.addPointLight(1, 2, 3, 0.1, 0.2, 0.3, 4);
      R.addDirectionalLight({ angle: 1 });
      R.addSpotLight({ x: 1, y: 2, angle: 3, r: undefined });
      R.addEmissive({ x: 1, y: 2, width: 3, height: 4, g: 0.5 });
      R.addOccluder({ x: 5, y: 6, width: 7, height: 8 });
      R.enableGlobalIllumination();
      R.setGIIntensity(2);
      R.setGIQuality({ interval: 6 });
    });
    assert.deepEqual(frame.camera, { x: 4, y: -2, zoom: 1.5 });
    assert.deepEqual(frame.background, { r: 0.1, g: 0.2, b: 0.3 });
    assert.deepEqual(frame.lighting, {
      ambient: { r: 0.5, g: 0.25, b: 0.125 },
      gi: { enabled: true, intensity: 2, probeSpacing: 8, interval: 6, cascadeCount: 4 },
      pointLights: [{ x: 1, y: 2, radius: 3, r: 0.1, g: 0.2, b: 0.3, intensity: 4 }],
      directionalLights: [{ angle: 1, r: 1, g: 1, b: 1, intensity: 1 }],
      spotLights: [{ x: 1, y: 2, angle: 3, spread: 0.5, range: 200, r: 1, g: 1, b: 1, intensity: 1 }],
      emissives: [{ x: 1, y: 2, width: 3, height: 4, r: 1, g: 0.5, b: 1, intensity: 1 }],
      occluders: [{ x: 5, y: 6, width: 7, height: 8 }],
    });

    // Lights belong to one frame. The rest stays, and the recorded frame does not change.
    const next = recordFrame(() => {
      R.addPointLight(9, 9, 9);
      R.addDirectionalLight({ angle: 1 });
      R.clearLights();
      R.disableGlobalIllumination();
    });
    const { ambient, gi, space, ...lists } = next.lighting;
    assert.equal(space, undefined);
    assert.deepEqual([ambient, gi.enabled, gi.interval], [{ r: 0.5, g: 0.25, b: 0.125 }, false, 6]);
    assert.ok(Object.values(lists).every((list) => list.length === 0));
    assert.equal(frame.lighting.gi.enabled, true);
    R.setGIIntensity(1);
    R.setGIQuality({ interval: 4 });
    R.setAmbientLight(1, 1, 1);
    R.setCamera(0, 0);
  });

  it("holds what was drawn before an error, and leaves nothing for the next one", () => {
    const draw = (x: number) => R.drawSprite({ textureId: 1, x, y: 0, w: 8, h: 8 });
    R.onFrame(() => { draw(1); throw new Error("broken game"); });
    assert.throws(() => playFrame(), /broken game/);
    const texturesAndPlaces = () => [...headless!.lastFrame!.passes[0].sprites].filter((_, i) => i % 21 === 1);
    assert.deepEqual(texturesAndPlaces(), [1]);
    R.onFrame(() => draw(2));
    assert.deepEqual(playFrame().sprites.map((s) => s.x), [2]);
  });

  it("after hidden ones has their render targets, parameters and sounds, but only its own draws", () => {
    const [minimap, map] = [R.createRenderTarget(8, 8), R.createRenderTarget(8, 8)];
    const shader = R.createShaderFromSource("hidden", "");
    const square = (x: number) => R.drawSprite({ textureId: 1, x, y: 0, w: 1, h: 1, shaderId: shader });
    let n = 0;
    R.onFrame(() => {
      n++;
      if (n < 3) R.setShaderParam(shader, 0, n);
      R.addPointLight(n, 0, 1);
      square(n);
      if (n === 1) {
        R.beginRenderTarget(map); // Drawn once, as for a level that does not change
        square(100);
        R.endRenderTarget();
        R.stopAll();
      }
      R.beginRenderTarget(minimap);
      square(10 + n);
      R.endRenderTarget();
    });
    const play = (globalThis as any).__frameCallback;
    play(undefined, true);
    play(undefined, true);
    const frame = playFrame();
    assert.deepEqual(frame.sprites.map((s) => [s.target, s.x]), [[map, 100], [minimap, 13], [null, 3]]);
    assert.deepEqual(frame.lighting.pointLights.map(({ x }) => x), [3]);
    assert.deepEqual(frame.sprites.map((s) => s.shaderParams![0][0]), [1, 2, 2]);
    assert.deepEqual(frame.audio.map(({ type }) => type), ["stopAll"]);
    assert.deepEqual(playFrame().sprites.map((s) => [s.target, s.x]), [[minimap, 14], [null, 4]]);
  });

  it("drops the window's sprites and text on clearSprites, and keeps shapes", () => {
    const frame = recordFrame(() => {
      R.drawText("old", 0, 0);
      R.drawText("old", 0, 0, { screenSpace: true });
      drawLine(0, 0, 1, 1);
      R.clearSprites();
      R.drawText("new", 0, 0);
    });
    assert.deepEqual([frame.texts.map((t) => t.content), frame.sprites.length, frame.shapes.length], [["new"], 3, 1]);
  });

  it("says only what the font can show", () => {
    const { texts } = recordFrame(() => {
      R.drawText("5 → 3", 0, 0);
      R.drawText("→", 0, 0);
      R.drawText("a→b", 0, 0, { font: R.getDefaultFont() });
    });
    assert.deepEqual(texts.map((t) => t.content), ["5  3", "ab"]);
  });

  it("draws each text with what its look needs", () => {
    const outline = { width: 1, color: { r: 1, g: 0, b: 0, a: 1 } };
    const { sprites } = recordFrame(() => {
      R.drawText("a", 0, 0);
      R.drawText("bb", 0, 0, { outline });
      for (let scale = 1; scale <= 20; scale++) R.drawText("c", 0, 0, { scale });
    });
    // Distance range 4 at font size 8 covers 8 pixels at scale 1
    const plain = [[4, 8, 8, 0], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]];
    const outlined = [[4, 8, 8, 0], [1, 1, 0, 0], [1, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]];
    assert.deepEqual(sprites.slice(0, 4).map((s) => s.shaderParams!.slice(0, 5)), [plain, outlined, outlined, plain]);
    assert.deepEqual(sprites.slice(3).map((s) => s.shaderParams![0][2]), Array.from({ length: 20 }, (_, i) => 8 * (i + 1)));
  });
});

describe("the parameters of a shader", () => {
  const glow = R.createShaderFromSource("glow", "");
  const draw = () => R.drawSprite({ textureId: 1, x: 0, y: 0, w: 1, h: 1, shaderId: glow });

  it("are for the sprites that are drawn after them, and stay", () => {
    R.setShaderParam(glow, 13, 7);
    const { sprites } = recordFrame(() => {
      draw();
      R.setShaderParam(glow, 0, 0.5, 0.25);
      draw();
      R.setShaderParam(glow, 0, 0.5, 0.25);
      draw();
      R.setShaderParam(glow, 0, 1);
    });
    assert.deepEqual(sprites.map((s) => [s.shaderId, s.shaderParams![0], s.shaderParams![13]]), [
      [glow, [0, 0, 0, 0], [7, 0, 0, 0]], [glow, [0.5, 0.25, 0, 0], [7, 0, 0, 0]], [glow, [0.5, 0.25, 0, 0], [7, 0, 0, 0]],
    ]);
    assert.ok(sprites[1].shaderParams === sprites[2].shaderParams, "what reads the same can be one draw call");
    assert.deepEqual(recordFrame(draw).sprites.map((s) => s.shaderParams![0]), [[1, 0, 0, 0]]);
  });

  it("have 14 slots", () => {
    assert.throws(() => R.setShaderParam(glow, 14, 1), /slots 0 to 13, and not 14/);
  });
});

describe("the headless host", () => {
  it("gives out IDs like the native one", () => {
    const h = createHeadlessHost({});
    const image = (path: string, filtering: "nearest" | "linear") => h.load({ type: "image", path, filtering });
    assert.deepEqual([
      image("a.png", "nearest"), image("b.png", "nearest"), image("a.png", "nearest"), image("a.png", "linear"),
      h.load({ type: "target", width: 1, height: 1, filtering: "linear" }), h.load({ type: "target", width: 1, height: 1, filtering: "linear" }),
      h.load({ type: "msdf-atlas" }), h.load({ type: "msdf-atlas" }),
      h.load({ type: "image", path: "a.png", filtering: "linear", raw: true }),
    ], [1, 2, 1, 3, 4, 5, 6, 6, 7]);
    assert.deepEqual([
      h.load({ type: "shader", name: "x", source: "" }), h.load({ type: "shader", name: "x", source: "" }),
      h.load({ type: "msdf-shader" }), h.load({ type: "effect", effect: "crt" }),
      h.load({ type: "sound", path: "a.ogg" }), h.load({ type: "sound", path: "a.ogg" }),
      // A sound that was made does not take the place of a file with the same name
      h.load({ type: "sound-bytes", name: "a.ogg", bytes: new Uint8Array(44) }),
    ], [1, 2, 3, 1, 1, 1, 2]);
  });
});

describe("the native host", () => {
  /** Ops that write down how they are called. Buffers are copied, because the engine uses them again. */
  function recorder() {
    const log: [string, ...unknown[]][] = [];
    const ops = new Proxy({}, {
      get: (_, name: string) => (...args: unknown[]) => {
        log.push([name, ...args.map((arg) => arg instanceof Uint8Array ? arg.slice() : arg)]);
        return 0;
      },
    });
    return { log, native: createNativeHost(ops) };
  }

  it("frees each kind of thing with its own op", () => {
    const { log, native } = recorder();
    for (const kind of ["texture", "target", "effect", "sound"] as const) native.release(kind, 3);
    assert.deepEqual(log, [["op_unload_texture", 3], ["op_destroy_render_target", 3], ["op_remove_effect", 3], ["op_unload_sound", 3]]);
  });

  it("passes on whether a texture is smooth and whether it has colors, in the order of the ops", () => {
    const { log, native } = recorder();
    const rgba = new Uint8Array(8);
    native.load({ type: "image", path: "a.png", filtering: "linear" });
    native.load({ type: "image", path: "b.png", filtering: "nearest", background: true });
    native.load({ type: "image", path: "b.png", filtering: "nearest", red: true });
    native.load({ type: "pixels", name: "a", width: 2, height: 1, rgba, filtering: "linear" });
    native.load({ type: "pixels", name: "a", width: 2, height: 1, rgba, filtering: "nearest", raw: true });
    assert.deepEqual(log, [
      ["op_load_texture", "a.png", true, false, false, false],
      ["op_load_texture", "b.png", false, false, false, true],
      ["op_load_texture", "b.png", false, false, true, false],
      ["op_upload_rgba_texture", "a", 2, 1, rgba, true, false],
      ["op_upload_rgba_texture", "a", 2, 1, rgba, false, true],
    ]);
  });

  it("submits passes in order, each with its own draws", () => {
    const target = R.createRenderTarget(8, 8);
    clearSdfEntities();
    sdfEntity({ shape: sdfCircle(5), fill: { type: "solid", color: "#ff0000" }, position: { x: 1, y: 2 }, layer: 3 });
    recordFrame(() => {
      R.drawSprite({ textureId: 1, x: 0, y: 0, w: 8, h: 8, screenSpace: true });
      R.drawSprite({ textureId: 1, x: 0, y: 0, w: 8, h: 8 });
      R.drawSprite({ textureId: 1, x: 0, y: 0, w: 8, h: 8 });
      flushSdfEntities();
      R.beginRenderTarget(target);
      drawCircle(0, 0, 1);
      R.endRenderTarget();
    });
    clearSdfEntities();
    const { log, native } = recorder();
    native.submitFrame(headless!.lastFrame!);
    const draws = log.slice(log.findIndex(([name]) => name === "op_begin_pass"));
    assert.deepEqual(draws.map(([name, a, b]) =>
      [name, a instanceof Uint8Array ? a.length / 4 : a, b instanceof Uint8Array ? b.length / 4 : b]), [
      ["op_begin_pass", target, false],
      ["op_submit_shapes", 12, undefined],
      ["op_begin_pass", 0, false],
      ["op_submit_sprite_batch", 2 * 21, 0],
      ["op_submit_sdf", draws.find(([name]) => name === "op_submit_sdf")![1], 30],
      ["op_begin_pass", 0, true],
      ["op_submit_sprite_batch", 21, 0],
    ]);
  });
});

describe("a layer", () => {
  it("is a whole number for everything that is drawn, and nothing of a refused draw is left", () => {
    const box = { x: 0, y: 0, w: 8, h: 8 };
    const draws: Record<string, (layer: number) => void> = {
      sprite: (layer) => R.drawSprite({ textureId: 1, ...box, layer }),
      shadow: (layer) => R.drawSprite({ textureId: 1, ...box, layer, shadow: {} }),
      text: (layer) => R.drawText("a", 0, 0, { layer }),
      shape: (layer) => drawCircle(0, 0, 4, { layer }),
      sdf: (layer) => {
        sdfEntity({ shape: sdfCircle(4), fill: { type: "solid", color: "#ffffff" }, position: { x: 0, y: 0 }, layer });
        flushSdfEntities();
        clearSdfEntities();
      },
      tiles: (layer) => {
        const map = R.createTilemap({ textureId: 1, width: 1, height: 1, tileSize: 8, atlasColumns: 1, atlasRows: 1 });
        R.setTile(map, 0, 0, 1);
        R.drawTilemap(map, 0, 0, layer);
      },
    };
    for (const [name, draw] of Object.entries(draws)) {
      const frame = recordFrame(() => {
        for (const layer of [160.01, NaN, Infinity]) assert.throws(() => draw(layer), new RegExp(`whole number, not ${layer}`), name);
      });
      assert.equal(frame.sprites.length + frame.shapes.length + frame.sdf.length, 0, name);
      const { sprites, shapes, sdf } = recordFrame(() => draw(-7));
      assert.ok([...sprites, ...shapes, ...sdf].some(({ layer }) => layer === -7), name);
    }
  });
});
