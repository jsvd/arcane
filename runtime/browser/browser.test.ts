import { assert, describe, it } from "../testing/harness.ts";
import { recordFrame } from "../testing/frames.ts";
import * as agent from "../agent/index.ts";
import { HAS_MESH } from "../host/layout.ts";
import { createHeadlessHost, IDLE_INPUT } from "../host/headless.ts";
import { host } from "../host/index.ts";
import type { Asset, AudioCommand, FrameOutput, Pass } from "../host/types.ts";
import { createMemoryStorage } from "../persistence/storage.ts";
import * as R from "../rendering/index.ts";
import { drawCircle, drawLine, drawTriangle } from "../ui/shapes.ts";
import { createAudioPlayer } from "./audio.ts";
import { createPageHost } from "./host.ts";
import type { PageParts } from "./host.ts";
import { keyNames, PageInput } from "./input.ts";
import * as noAgent from "./no-agent.ts";
import { CORNER_FLOATS, Floats, INSTANCE_FLOATS, planPass, viewMatrix } from "./plan.ts";
import type { Batch } from "./plan.ts";
import { createWebStorage } from "./storage.ts";
import type { WebStorage } from "./storage.ts";
import { unsupportedInFrame } from "./unsupported.ts";

/** What the renderer makes of something that is drawn. */
function plan(draw: () => void) {
  const { submitFrame } = host;
  const instances = new Floats();
  const corners = new Floats();
  let batches: Batch[] = [];
  let frame!: FrameOutput;
  // The buffers of a frame are used again, so plan it while it is submitted
  host.submitFrame = (given) => {
    submitFrame.call(host, given);
    frame = given;
    batches = given.passes.flatMap((pass) => planPass(pass, instances, corners));
  };
  try {
    recordFrame(draw);
  } finally {
    host.submitFrame = submitFrame;
  }
  return { batches, instances, corners, frame };
}
/** x of each sprite in the order that it is drawn. */
const order = ({ instances }: ReturnType<typeof plan>) =>
  Array.from({ length: instances.length / INSTANCE_FLOATS }, (_, i) => instances.data[i * INSTANCE_FLOATS]);
const white = R.createSolidTexture("plan white", { r: 1, g: 1, b: 1, a: 1 });
const black = R.createSolidTexture("plan black", { r: 0, g: 0, b: 0, a: 1 });
const at = (x: number, more: Partial<Parameters<typeof R.drawSprite>[0]> = {}) =>
  R.drawSprite({ textureId: white, x, y: 0, w: 8, h: 8, ...more });

describe("the draw calls of a browser", () => {
  it("follow layers, then textures, and put shapes on top of their layer", () => {
    const planned = plan(() => {
      drawCircle(0, 0, 5, { layer: 1 });
      at(1, { layer: 2 });
      at(2, { layer: 1 });
      at(3, { layer: 1, textureId: black });
      at(4, { layer: 1 });
    });
    assert.deepEqual(order(planned), [2, 4, 3, 1]);
    assert.deepEqual(planned.batches.map(({ kind, first, count }) => [kind, first, count]), [
      ["sprites", 0, 2], ["sprites", 2, 1], ["shapes", 0, 64 * 3], ["sprites", 3, 1],
    ]);
  });

  it("draw sprites with a depth from far to near, over those without one", () => {
    const planned = plan(() => {
      at(1, { depth: 5 });
      at(2, { depth: -1, textureId: black });
      at(3, { depth: 5, opacity: 0.5 });
      at(4);
      at(5, { depth: 7 });
    });
    assert.deepEqual(order(planned), [4, 2, 1, 3, 5]);
    // Only an opaque sprite with a depth is cut out
    assert.deepEqual(planned.batches.map((batch) => batch.kind === "sprites" && batch.cutout), [false, true, true, false, true]);
  });

  it("have a batch for each blend mode, and none but alpha for a custom shader", () => {
    const shaderId = R.createShaderFromSource("plan", "");
    const { batches } = plan(() => {
      at(1, { blendMode: "screen" });
      at(2, { blendMode: "additive" });
      at(3, { blendMode: "multiply", shaderId });
    });
    assert.deepEqual(batches.map((batch) => batch.kind === "sprites" && [batch.blend, batch.shader]), [[1, 0], [3, 0], [0, shaderId]]);
  });

  it("carry flips in the UVs and opacity in the tint", () => {
    const { instances } = plan(() => at(10, {
      y: 20, w: 30, h: 40, uv: { x: 0.25, y: 0.5, w: 0.25, h: 0.125 }, flipX: true, flipY: true,
      tint: { r: 1, g: 0.5, b: 0.25, a: 0.5 }, opacity: 0.5, rotation: 2, originX: 0, originY: 1,
    }));
    assert.deepEqual([...instances.data.subarray(0, INSTANCE_FLOATS)],
      [10, 20, 30, 40, 0.5, 0.625, -0.25, -0.125, 1, 0.5, 0.25, 0.25, 2, 0, 1, 0]);
  });

  it("repeat the texture of tiled sprites and their shadows, and of no others", () => {
    const { batches, instances } = plan(() => {
      at(1, { tileW: 4, tileH: 2, shadow: {} });
      at(2);
      at(3, { tileH: 8 });
    });
    assert.deepEqual(batches.map((batch) => batch.kind === "sprites" && [batch.repeat, batch.count]), [[true, 1], [false, 1], [true, 2]]);
    const uvSizes = Array.from({ length: 4 }, (_, i) => [...instances.data.subarray(i * INSTANCE_FLOATS + 6, i * INSTANCE_FLOATS + 8)]);
    assert.deepEqual(uvSizes, [[2, 4], [1, 1], [2, 4], [1, 1]]); // The shadow is half as high, and so are its tiles
  });

  it("make a quad of a line, half the thickness to each side", () => {
    const { corners } = plan(() => {
      drawTriangle(1, 2, 3, 4, 5, 6, { color: { r: 1, g: 0, b: 0, a: 1 } });
      drawLine(0, 0, 10, 0, { thickness: 4 });
    });
    const points = Array.from({ length: corners.length / CORNER_FLOATS }, (_, i) => [...corners.data.subarray(i * CORNER_FLOATS, i * CORNER_FLOATS + 2)]);
    assert.deepEqual(points.map(([x, y]) => [x, y + 0]), [[1, 2], [3, 4], [5, 6], [0, 2], [0, -2], [10, -2], [0, 2], [10, -2], [10, 2]]);
    assert.deepEqual([...corners.data.subarray(2, 6)], [1, 0, 0, 1]);
  });

  it("show what a mask holds, after other draws of the layer", () => {
    const { batches, instances } = plan(() => {
      R.withMask(() => at(9), () => { at(1); drawCircle(0, 0, 5); });
      at(2, { textureId: black });
    });
    assert.deepEqual([...instances.data.filter((_, i) => i < instances.length && i % INSTANCE_FLOATS === 0)], [2, 1]);
    assert.deepEqual(batches.map(({ kind }) => kind), ["sprites", "sprites", "shapes"]);
  });

  it("leave out meshes", () => {
    const sprites = new Float32Array(42);
    new Int32Array(sprites.buffer)[17] = HAS_MESH;
    const pass: Pass = { target: null, space: "world", masks: [], sprites, vertices: new Float32Array(0), places: new Float32Array(0), shapes: new Float32Array(0), sdf: [], texts: [] };
    const [batch, ...more] = planPass(pass, new Floats(), new Floats());
    assert.deepEqual([batch.count, more.length], [1, 0]);
  });

  it("use a view with the camera in the top left corner", () => {
    const matrix = viewMatrix({ x: 100, y: 50, zoom: 2 }, { width: 800, height: 600 });
    const project = (x: number, y: number) => [matrix[0] * x + matrix[12], matrix[5] * y + matrix[13]].map((v) => Math.round(v * 1e6) / 1e6 + 0);
    assert.deepEqual([project(100, 50), project(500, 350), project(300, 200)], [[-1, 1], [1, -1], [0, 0]]);
  });
});

describe("the input of a page", () => {
  const viewport = { width: 100, height: 100, scale: 1 };
  const read = (input: PageInput) => input.read(0.016, viewport);
  const a = { key: "a", code: "KeyA" };
  const box = { left: 10, top: 20 };

  it("holds a key until it is released, and presses it once", () => {
    const input = new PageInput();
    input.keyDown(a);
    input.keyDown({ ...a, repeat: true });
    let frame = read(input);
    assert.deepEqual([frame.keysDown, frame.keysPressed, frame.typedText], [["a"], ["a"], "aa"]);
    input.keyDown({ ...a, repeat: true });
    frame = read(input);
    assert.deepEqual([frame.keysDown, frame.keysPressed], [["a"], []]);
    input.keyUp(a);
    assert.deepEqual(read(input).keysDown, []);
  });

  it("sees a press that ended before the frame", () => {
    const input = new PageInput();
    input.keyDown(a);
    input.keyUp(a);
    input.mouseDown(0);
    input.mouseUp(0);
    const frame = read(input);
    assert.deepEqual([frame.keysDown, frame.keysPressed, frame.mouse.down, frame.mouse.pressed], [[], ["a"], [], [0]]);
    assert.deepEqual([read(input).keysPressed, read(input).mouse.pressed], [[], []]);
  });

  it("does not leave a key down when Shift changes in between", () => {
    const input = new PageInput();
    input.keyDown(a);
    input.keyDown({ key: "Shift", code: "ShiftLeft" });
    input.keyUp({ key: "A", code: "KeyA" });
    assert.deepEqual(read(input).keysDown, ["Shift"]);
  });

  it("names keys like the native window", () => {
    const names: [string, string, string[]][] = [
      ["A", "KeyA", ["a"]], [" ", "Space", ["Space"]], ["ArrowLeft", "ArrowLeft", ["ArrowLeft"]], ["Meta", "MetaLeft", ["Super"]],
      ["!", "Digit1", ["!", "1"]], ["+", "Equal", ["+", "="]], ["4", "Numpad4", ["4"]], ["q", "KeyA", ["q"]], ["é", "Digit2", ["é"]],
    ];
    for (const [key, code, expected] of names) assert.deepEqual(keyNames({ key, code }), expected);
  });

  it("types text, but not shortcuts, and leaves those to the page", () => {
    const input = new PageInput();
    assert.equal(input.keyDown({ key: "r", code: "KeyR", ctrlKey: true }), false);
    assert.equal(input.keyDown({ key: "F5", code: "F5" }), false);
    assert.equal(input.keyDown({ key: "ArrowDown", code: "ArrowDown" }), true);
    input.keyDown({ key: "@", code: "KeyQ", ctrlKey: true, altKey: true, getModifierState: (name) => name === "AltGraph" });
    assert.equal(read(input).typedText, "@");
  });

  it("counts from the canvas and knows the right button from the middle one", () => {
    const input = new PageInput();
    input.mouseMove({ clientX: 15, clientY: 50 }, box);
    input.mouseDown(2);
    const { mouse } = read(input);
    assert.deepEqual([mouse.x, mouse.y, mouse.down], [5, 30, [1]]);
    input.mouseUp(2);
    input.mouseDown(1);
    assert.deepEqual(read(input).mouse.down, [2]);
  });

  it("keeps the oldest finger first, whatever the browser reports first", () => {
    const input = new PageInput();
    const [one, two] = [{ identifier: 7, clientX: 10, clientY: 20 }, { identifier: 3, clientX: 11, clientY: 22 }];
    input.touch([one], box);
    input.touch([two, one], box);
    assert.deepEqual(read(input).touches, [{ x: 0, y: 0 }, { x: 1, y: 2 }]);
    input.touch([two], box);
    assert.deepEqual(read(input).touches, [{ x: 1, y: 2 }]);
  });

  it("releases everything when the page loses focus", () => {
    const input = new PageInput();
    input.keyDown(a);
    input.mouseDown(0);
    input.touch([{ identifier: 1, clientX: 0, clientY: 0 }], box);
    input.releaseAll();
    const frame = read(input);
    assert.deepEqual([frame.keysDown, frame.mouse.down, frame.touches], [[], [], []]);
  });
});

function fakeStorage(entries: Record<string, string> = {}): WebStorage {
  const map = new Map(Object.entries(entries));
  return {
    get length() { return map.size; },
    key: (i) => [...map.keys()][i] ?? null, getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => { map.set(key, value); }, removeItem: (key) => { map.delete(key); },
  };
}

describe("saves of a page", () => {
  it("are apart from other games of the same site", () => {
    const site = fakeStorage({ "other:slot": "theirs" });
    const [one, two] = ["arcane:/one/:", "arcane:/two/:"].map((prefix) => createWebStorage(() => site, prefix));
    one.write("slot", "1");
    assert.deepEqual([one.list(), one.read("slot"), two.list(), two.read("slot")], [["slot"], "1", [], null]);
    one.remove("slot");
    assert.deepEqual([one.list(), site.getItem("other:slot")], [[], "theirs"]);
  });

  it("pass on that the storage is full or forbidden", () => {
    const storage = createWebStorage(() => { throw new Error("denied"); }, "x");
    assert.throws(() => storage.write("a", "b"), /denied/);
  });
});

describe("sounds in a page", () => {
  it("report each one that ended or was not played, but none that was stopped", async () => {
    const sources: { onended?: () => void }[] = [];
    const node = () => {
      const made: any = { connect: (next: unknown) => next, start() {}, stop() {} };
      for (const name of ["gain", "pan", "playbackRate", "positionX", "positionY"]) made[name] = { value: 0 };
      return made;
    };
    const context = {
      state: "suspended", destination: node(), createGain: node, createStereoPanner: node, createPanner: node,
      createBufferSource() { const made = node(); sources.push(made); return made; },
      decodeAudioData: async () => ({}),
    };
    const player = createAudioPlayer(context, (message) => { throw new Error(message); });
    player.add(1, Promise.resolve(new ArrayBuffer(0)), "a.wav");
    for (let i = 0; i < 10; i++) await null; // Until it is decoded
    const play = (instance: number, sound = 1): AudioCommand => ({
      type: "play", sound, instance, volume: 1, loop: false, bus: "sfx", pan: 0, pitch: 1, lowPassFreq: 0, reverb: 0, reverbDelay: 0,
    });
    player.run([play(1)]); // No click yet
    assert.deepEqual(player.takeEnded(), [1]);
    context.state = "running";
    player.run([play(2, 99), play(3), play(4), play(5), { type: "stop", instance: 4 }]); // 99 has no file yet
    for (const { onended } of sources.slice(0, 2)) onended!(); // Browsers also call it for 4, after stop()
    assert.deepEqual(player.takeEnded(), [2, 3]);
    assert.deepEqual(player.takeEnded(), []);
    assert.equal(player.playing, 1);
  });
});

describe("the host of a page", () => {
  function createPage(more: Partial<PageParts> = {}) {
    const calls: unknown[][] = [];
    const said: string[] = [];
    const page: PageParts = {
      readInput: () => IDLE_INPUT,
      renderer: {
        addPixels: (id, { width, height }) => { calls.push(["pixels", id, width, height]); },
        addImage: () => {},
        addShader: (id, name) => { calls.push(["shader", id, name]); },
        render: () => { calls.push(["render"]); },
      },
      audio: { add: () => {}, run: (commands) => { calls.push(["audio", commands.length]); }, takeEnded: () => [7] },
      storage: createMemoryStorage(), glyphs: new Uint8Array(768), texts: new Map([["level.txt", "#.#"]]),
      fetchFile: () => new Promise(() => {}), decodeImage: () => new Promise(() => {}),
      unsupported: ({ feature }) => { said.push(feature); }, fail: () => {}, ...more,
    };
    return { host: createPageHost(page), page, calls, said };
  }
  const assets: Asset[] = [
    { type: "color", name: "red", r: 255, g: 0, b: 0, a: 255 }, { type: "image", path: "a.png", filtering: "nearest" },
    { type: "color", name: "red", r: 255, g: 0, b: 0, a: 255 }, { type: "bitmap-font" }, { type: "msdf-atlas" },
    { type: "shader", name: "s", source: "" }, { type: "msdf-shader" }, { type: "sound", path: "a.wav" },
    { type: "target", width: 1, height: 1 }, { type: "effect", effect: "crt" },
  ];

  it("gives the IDs of the other hosts and makes each asset once", () => {
    const { host, calls } = createPage();
    const other = createHeadlessHost({});
    assert.deepEqual(assets.map((asset) => host.load(asset)), assets.map((asset) => other.load(asset)));
    assert.deepEqual(calls, [["pixels", 1, 1, 1], ["pixels", 3, 128, 48], ["pixels", 4, 256, 96], ["shader", 1, "s"], ["shader", 2, "msdf"]]);
  });

  it("takes smooth images as colors, and only raw ones as values", async () => {
    const got: unknown[] = [];
    const { host } = createPage({
      fetchFile: async () => ({ arrayBuffer: async () => new ArrayBuffer(0), blob: async () => null }),
      decodeImage: async () => ({ width: 1, height: 1 }),
      renderer: { ...createPage().page.renderer, addImage: (id, _, sampling) => { got[id - 1] = sampling; } },
    });
    host.load({ type: "image", path: "a.png", filtering: "nearest" });
    host.load({ type: "image", path: "a.png", filtering: "linear" });
    host.load({ type: "image", path: "a.png", filtering: "linear", raw: true });
    for (let i = 0; i < 10; i++) await null; // Until the files have arrived
    assert.deepEqual(got, [{ smooth: false, srgb: true }, { smooth: true, srgb: true }, { smooth: true, srgb: false }]);
  });

  it("tells the game which sounds ended", () => {
    assert.deepEqual(createPage().host.readFrame(), { ...IDLE_INPUT, soundsEnded: [7] });
  });

  it("says once what it cannot do, and goes on", () => {
    const { host, said, calls } = createPage();
    for (const asset of [...assets, ...assets]) host.load(asset);
    const { frame } = plan(() => {
      R.enableGlobalIllumination();
      R.lightSpace({ solids: [], view: { tileW: 64, tileH: 32, tileZ: 32 }, ambient: { r: 0, g: 0, b: 0 }, lights: [], shadows: "rays" });
      R.withMask(() => at(1), () => at(2));
    });
    R.disableGlobalIllumination();
    host.submitFrame(frame);
    host.submitFrame(frame);
    assert.deepEqual(said, ["render targets", "effects", "masks", "gi", "space light"]);
    assert.equal(calls.filter(([name]) => name === "render").length, 2);
  });

  it("names assets, draws and sounds that it has never heard of", () => {
    const { host, said } = createPage();
    host.load({ type: "hologram" } as unknown as Asset);
    assert.deepEqual(said, ['assets of type "hologram"']);
    const { frame } = plan(() => at(1));
    const [pass] = frame.passes;
    const newer = { ...frame, passes: [{ ...pass, smoke: new Float32Array(2), empty: [] } as Pass], audio: [{ type: "sing" } as unknown as AudioCommand] };
    assert.deepEqual(unsupportedInFrame(newer).map(({ feature }) => feature), ['draws of the kind "smoke"', 'the sound command "sing"']);
    assert.deepEqual(unsupportedInFrame(frame), []);
    const bent = { ...frame, passes: [{ ...pass, vertices: new Float32Array(2) }] };
    assert.deepEqual(unsupportedInFrame(bent).map(({ feature }) => feature), ["meshes"]);
  });

  it("answers from the text files of the build, and says how to add one", () => {
    const { host } = createPage();
    assert.equal(host.readText("level.txt"), "#.#");
    assert.throws(() => host.readText("other.txt"), /--include other\.txt/);
  });

  it("refuses the save keys that a file cannot have, and has no physics", () => {
    const { host } = createPage();
    assert.throws(() => host.storage.write("a.b", ""), /invalid save key/);
    assert.equal(host.physics, undefined);
  });
});

describe("a build without the agent", () => {
  it("has every name that games can import from the real one", () => {
    assert.deepEqual(Object.keys(noAgent).sort(), Object.keys(agent).sort());
    assert.equal(noAgent.registerAgent(), undefined);
    assert.throws(() => noAgent.createBranchSession(), /createBranchSession\(\) .*--debug/);
  });
});
