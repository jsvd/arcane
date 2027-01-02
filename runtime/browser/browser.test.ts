import { assert, describe, it } from "../testing/harness.ts";
import { recordFrame } from "../testing/frames.ts";
import * as agent from "../agent/index.ts";
import { createHeadlessHost, IDLE_INPUT } from "../host/headless.ts";
import { host } from "../host/index.ts";
import type { Asset, AudioCommand, FrameOutput, Pass, SdfShape, TouchControls } from "../host/types.ts";
import { createMemoryStorage } from "../persistence/storage.ts";
import * as R from "../rendering/index.ts";
import { drawCircle, drawEllipse, drawLine, drawRing, drawTriangle } from "../ui/shapes.ts";
import { createAudioPlayer } from "./audio.ts";
import { createPageHost } from "./host.ts";
import type { PageParts } from "./host.ts";
import { crossKeys, stickPush } from "./controls.ts";
import { PageGamepads } from "./gamepad.ts";
import type { PagePad } from "./gamepad.ts";
import { fitViewport, keyNames, NO_GAMEPAD, PageInput, takesText } from "./input.ts";
import * as noAgent from "./no-agent.ts";
import { boxOf, CORNER_FLOATS, Floats, FrameNumbers, INSTANCE_FLOATS, LayerSize, lightNumbers, PLACE_FLOATS, planPass, planReach, viewMatrix } from "./plan.ts";
import type { Batch, Step } from "./plan.ts";
import { cascadeSize, fillScene } from "./radiance.ts";
import { SDF_FLOATS, sdfInstance, sdfKey, sdfShader } from "./sdf.ts";
import { hasSoftPixels } from "./renderer.ts";
import { createWebStorage } from "./storage.ts";
import type { WebStorage } from "./storage.ts";
import { unsupportedInFrame } from "./unsupported.ts";

/** What the renderer makes of something that is drawn. `soft` are the textures with pixels that are partly transparent. */
function plan(draw: () => void, soft: readonly number[] = []) {
  const { submitFrame } = host;
  const numbers = new FrameNumbers();
  let steps: Step[] = [];
  let frame!: FrameOutput;
  // The buffers of a frame are used again, so plan it while it is submitted
  host.submitFrame = (given) => {
    submitFrame.call(host, given);
    frame = given;
    steps = given.passes.flatMap((pass) => planPass(pass, numbers, new Set(soft), given.lighting.space !== undefined));
  };
  try {
    recordFrame(draw);
  } finally {
    host.submitFrame = submitFrame;
  }
  return { steps, batches: steps.flatMap(({ batches }) => batches), ...numbers, frame };
}
/** The batches of sprites. */
const spriteBatches = (batches: Batch[]) => batches.filter((batch) => batch.kind === "sprites");
/** x of each sprite in the order that it is drawn. */
const order = ({ instances }: ReturnType<typeof plan>) =>
  Array.from({ length: instances.length / INSTANCE_FLOATS }, (_, i) => instances.data[i * INSTANCE_FLOATS]);
const white = R.createSolidTexture("plan white", { r: 1, g: 1, b: 1, a: 1 });
const black = R.createSolidTexture("plan black", { r: 0, g: 0, b: 0, a: 1 });
const at = (x: number, more: Partial<Parameters<typeof R.drawSprite>[0]> = {}) =>
  R.drawSprite({ textureId: white, x, y: 0, w: 8, h: 8, ...more });

describe("the draw calls of a browser", () => {
  it("follow layers, then the order in which the game draws, and put shapes on top of their layer", () => {
    const planned = plan(() => {
      drawCircle(0, 0, 5, { layer: 1 });
      at(1, { layer: 2 });
      at(2, { layer: 1, textureId: black });
      at(3, { layer: 1 });
      at(4, { layer: 1 });
      at(5, { layer: 1, textureId: black });
    });
    assert.deepEqual(order(planned), [2, 3, 4, 5, 1]);
    // Neighbours with the same texture share a draw call
    assert.deepEqual(planned.batches.map(({ kind, first, count }) => [kind, first, count]), [
      ["sprites", 0, 1], ["sprites", 1, 2], ["sprites", 3, 1], ["shapes", 0, 1], ["sprites", 4, 1],
    ]);
  });

  it("are one for plain colors that follow each other, and one for shapes that do", () => {
    const planned = plan(() => {
      for (let i = 0; i < 5; i++) R.drawSprite({ color: { r: i / 5, g: 0, b: 1, a: 1 }, x: i, y: 0, w: 1, h: 1 });
      drawTriangle(0, 0, 1, 0, 0, 1, { layer: 2, color: { r: 0.5, g: 0.25, b: 1, a: 0.5 } });
      drawTriangle(5, 0, 1, 0, 0, 1, { layer: 1 });
      drawLine(0, 0, 4, 0, { layer: 2, thickness: 2 });
    });
    assert.deepEqual(planned.batches.map(({ kind, count }) => [kind, count]), [["sprites", 5], ["shapes", 12]]);
    const corner = (i: number) => [...planned.corners.data.subarray(i * CORNER_FLOATS, (i + 1) * CORNER_FLOATS)];
    assert.deepEqual([corner(0), corner(3), corner(6)], [[5, 0, 1, 1, 1, 1, 0, 0], [0, 0, 0.5, 0.25, 1, 0.5, 0, 0], [0, 1, 1, 1, 1, 1, 0, 0]]);
  });

  /** For each step, whether its batches of shapes need a layer. */
  const layered = (draw: () => void) => plan(draw).steps.map(({ batches }) =>
    batches.filter(({ kind }) => kind === "shapes").map((batch) => batch.kind === "shapes" && batch.needsLayer));

  it("take lines and ellipses as the game packed them, and without a layer unless a triangle is drawn with them", () => {
    const { batches, shapes, corners } = plan(() => {
      drawEllipse(10, 20, 4, -3, { color: { r: 0, g: 0, b: 1, a: 0.5 } });
      drawLine(5, 6, 7, 8, { layer: 1, thickness: 3 });
    });
    assert.deepEqual(batches.map((batch) => batch.kind === "shapes" && [batch.first, batch.count, batch.needsLayer]), [[0, 2, false]]);
    assert.deepEqual([...shapes.data.subarray(0, shapes.length)], [2, 0, 0, 0, 1, 0.5, 10, 20, 4, -3, 0, 0, 1, 1, 1, 1, 1, 1, 5, 6, 7, 8, 3, 0]);
    assert.equal(corners.length, 0);

    // Next to a ring it has the corners of a ring, because a GPU rounds corners and a formula does not
    const mixed = plan(() => { drawEllipse(10, 20, 4, 3); drawRing(10, 20, 4, 6); });
    assert.deepEqual(mixed.batches.map(({ count }) => count), [64 * 3 + 64 * 6]);
    const place = (i: number) => [...mixed.corners.data.subarray(i * CORNER_FLOATS, i * CORNER_FLOATS + 2)];
    const round = plan(() => { drawCircle(10, 20, 4); drawRing(10, 20, 4, 6); });
    const places = (from: number, to: number) => new Set(Array.from({ length: to - from }, (_, i) =>
      [...round.corners.data.subarray((from + i) * CORNER_FLOATS, (from + i) * CORNER_FLOATS + 2)].join()));
    const ring = places(64 * 3, 64 * 9);
    assert.deepEqual([place(0), place(1)], [[10, 20], [14, 20]]);
    assert.deepEqual([...places(0, 64 * 3)].filter((at) => !ring.has(at)), ["10,20"]);

    const disc = (layer: number) => drawCircle(0, 0, 5, { layer });
    const corner = (layer: number) => drawTriangle(0, 0, 4, 0, 0, 4, { layer });
    // The triangle touches both discs, and a sprite between them parts them
    assert.deepEqual(layered(() => { disc(0); corner(1); disc(2); }), [[true]]);
    assert.deepEqual(layered(() => { disc(0); at(1, { layer: 1 }); corner(1); at(2, { layer: 2 }); disc(3); }), [[false, true, false]]);
    // Only a second layer takes another step
    assert.deepEqual(layered(() => { corner(0); at(1, { layer: 1 }); disc(1); at(2, { layer: 2 }); corner(2); }), [[true, false], [true]]);
    // A mask parts them too, and its own area never needs a layer
    assert.deepEqual(layered(() => { corner(0); R.withMask(() => corner(0), () => disc(0)); }), [[false, true, false]]);
  });

  it("put lines into a layer only when two of them touch, as the list in geometry.rs", () => {
    const first = [0, 0, 100, 0];
    const list: [name: string, other: number[], thickness: number, touch: boolean][] = [
      ["crosses", [50, -20, 50, 20], 4, false],
      ["lies on it", first, 4, false],
      ["a part of its side", [20, 4, 40, 4], 4, true],
      ["its side, the other way round", [100, -3, 0, -3], 2, true],
      ["beside it with a gap", [0, 5, 100, 5], 4, false],
      ["only a corner", [100, 4, 200, 4], 4, false],
      ["goes on", [100, 0, 150, 0], 4, true],
      ["goes on, drawn backwards", [-50, 0, 0, 0], 9, true],
      ["goes on with a bend", [100, 0, 150, 20], 4, true],
      ["goes back sharply", [100, 0, 20, 30], 4, false],
      ["a right corner", [100, 0, 100, 50], 4, false],
      ["ends at its side", [50, 2, 50, 40], 4, true],
      ["ends in its middle", [50, 0, 50, 40], 4, false],
    ];
    const line = ([x1, y1, x2, y2]: number[], thickness: number, layer = 0) => drawLine(x1, y1, x2, y2, { thickness, layer });
    for (const [name, other, thickness, touch] of list) {
      assert.deepEqual(layered(() => { line(first, 4); line(other, thickness); }), [[touch]], name);
      assert.deepEqual(layered(() => { line(other, thickness); line(first, 4); }), [[touch]], name);
    }
    // Also on two layers, if nothing comes between them
    assert.deepEqual(layered(() => { line(first, 4); line([0, 4, 100, 4], 4, 1); }), [[true]]);
    assert.deepEqual(layered(() => { line(first, 4); at(1, { layer: 1 }); line([0, 4, 100, 4], 4, 1); }), [[false, false]]);
    const rain = (count: number) => () => { for (let i = 0; i < count; i++) line([i * 9, 0, i * 9 + 3, 20], 1); };
    assert.deepEqual([layered(rain(128)), layered(rain(129))], [[[false]], [[true]]]); // Too many to compare
  });

  it("have a layer only where shapes are", () => {
    const corners = new Floats();
    const box = (...places: number[]) => {
      corners.length = 0;
      for (let i = 0; i < places.length; i += 2) corners.append([places[i], places[i + 1], 1, 1, 1, 1, 0, 0]);
      const size = { width: 300, height: 150 };
      const found = boxOf(corners, 0, places.length / 2, viewMatrix({ x: 10, y: 20, zoom: 1.5 }, size), size);
      return found && [found.x, found.y, found.width, found.height];
    };
    // Two units of the world are three pixels, and it begins at (10, 20)
    assert.deepEqual(box(30.5, 40.2, 50.5, 42.2), [29, 29, 33, 6]);
    assert.deepEqual(box(0, 20.2, 500, 22.2), [0, 0, 300, 5]);
    assert.deepEqual([box(0, 0, 5, 0), box(300, 41, 400, 41), box()], [null, null, null]);
  });

  it("have a layer that grows at once and shrinks after a while, as in geometry.rs", () => {
    const layer = new LayerSize();
    const play = (frames: number, [w, h]: number[], [width, height] = [1000, 600]) => {
      for (let i = 0; i < frames; i++) layer.fit({ width: w, height: h }, { width, height });
      return [layer.width, layer.height];
    };
    assert.deepEqual(play(1, [20, 130]), [128, 256]);
    assert.deepEqual(play(1, [900, 50]), [1000, 256]);
    assert.deepEqual(play(297, [20, 20]), [1000, 256]);
    assert.deepEqual(play(301, [20, 20]), [128, 128]);
    // Less than twice as large is not worth a new one
    assert.deepEqual(play(1, [256, 128]), [256, 128]);
    assert.deepEqual(play(700, [200, 100]), [256, 128]);
    assert.deepEqual(play(1, [200, 100], [180, 90]), [180, 90]);
    assert.deepEqual(play(600, [0, 0], [180, 90]), [0, 0]);
  });

  it("draw sprites with a depth over those without one, first those that are cut out", () => {
    const glass = R.createSolidTexture("plan glass", { r: 0, g: 0, b: 1, a: 0.5 });
    const planned = plan(() => {
      at(1, { depth: 5 });
      at(2, { depth: -1, textureId: black });
      at(3, { depth: 5, opacity: 0.5 });
      at(4);
      at(5, { depth: 7 });
      at(6, { depth: 0, textureId: glass });
      at(7, { depth: 1e9, layer: -1 });
    }, [glass]);
    // The depth buffer hides what is behind a cutout. What can be seen through goes from far to near
    assert.deepEqual(order(planned), [7, 4, 1, 5, 2, 6, 3]);
    assert.deepEqual(spriteBatches(planned.batches).map(({ phase, count }) => [phase, count]),
      [["cutout", 1], ["flat", 1], ["cutout", 2], ["cutout", 1], ["translucent", 1], ["translucent", 1]]);
    assert.deepEqual(planned.steps.map(({ attached, fresh }) => [attached, fresh]), [[true, true]]);
    // Greater is nearer, and a higher layer is in front of all of a lower one
    const depths = Array.from({ length: 7 }, (_, i) => planned.instances.data[i * INSTANCE_FLOATS + 15] * 2 ** 23);
    assert.deepEqual(depths, [1, 0, 4, 6, 2, 3, 5]);
  });

  it("put the later of two sprites with one depth in front, whatever they are drawn with", () => {
    const planned = plan(() => {
      at(1, { depth: 5, textureId: black });
      at(2, { depth: 5, opacity: 0.5 });
      at(3, { depth: 5 });
      at(4, { depth: 5, textureId: black });
    });
    const depths = order(planned).map((x, i) => [x, planned.instances.data[i * INSTANCE_FLOATS + 15] * 2 ** 23]);
    assert.deepEqual(depths, [[3, 3], [1, 1], [4, 4], [2, 2]]);
    assert.equal(planned.batches.length, 3, "the depth buffer orders the opaque ones, so they still share draw calls");
  });

  it("are soft if a sample of the texture can be partly transparent", () => {
    const texture = (...alphas: number[]) => alphas.flatMap((alpha) => [9, 9, 9, alpha]);
    for (const [alphas, crisp, smooth] of [
      [[255, 255], false, false], [[255, 0], false, true], [[0, 0], false, true], [[255, 254], true, true], [[0, 1], true, true],
    ] as const) {
      assert.deepEqual([hasSoftPixels(texture(...alphas), false), hasSoftPixels(texture(...alphas), true)], [crisp, smooth], `${alphas}`);
    }
  });

  it("have a batch for each blend mode, also with a custom shader", () => {
    const shaderId = R.createShaderFromSource("plan", "");
    const { batches } = plan(() => {
      at(1, { blendMode: "additive" });
      at(2, { blendMode: "screen" });
      at(3, { blendMode: "multiply", shaderId });
    });
    assert.deepEqual(spriteBatches(batches).map(({ blend, shader }) => [blend, shader]), [[1, 0], [3, 0], [2, 1]]);
  });

  it("have a batch for each material, and none for a custom shader", () => {
    const materialId = R.createMaterial({ emissiveIntensity: 7 });
    const shaderId = R.createShaderFromSource("plan", "");
    const { batches } = plan(() => {
      at(1);
      at(2, { materialId });
      at(3, { materialId });
      at(4, { materialId, shaderId });
    });
    assert.deepEqual(spriteBatches(batches).map(({ material, shader, count }) => [material, shader, count]),
      [[0, 0, 1], [materialId, 0, 2], [0, 1, 1]]);
  });

  it("have a batch for each set of parameters of a custom shader", () => {
    const shaderId = R.createShaderFromSource("plan", "");
    const { batches, frame } = plan(() => {
      for (const value of [4, 4, 5]) {
        R.setShaderParam(shaderId, 2, value);
        at(value, { shaderId });
      }
    });
    assert.deepEqual(spriteBatches(batches).map(({ shader, count }) => [frame.shaderUses[shader - 1].values[8], count]), [[4, 2], [5, 1]]);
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
      at(2);
      at(1, { tileW: 4, tileH: 2, shadow: {} });
      at(3, { tileH: 8 });
    });
    assert.deepEqual(spriteBatches(batches).map(({ repeat, count }) => [repeat, count]), [[true, 1], [false, 1], [true, 2]]);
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

  /** What each batch does, as text such as "inside 2 at 7,8": its x values, and the number of shapes or of their corners. */
  const story = ({ steps, instances }: ReturnType<typeof plan>) => steps.map(({ batches }) => batches.map((batch) => {
    const isArea = batch.stencil === "add" || batch.stencil === "remove";
    const what = batch.kind === "shapes" ? `${batch.count} ${batch.needsLayer || isArea ? "corners" : "shapes"}`
      : `at ${Array.from({ length: batch.count }, (_, i) => instances.data[(batch.first + i) * INSTANCE_FLOATS])}`;
    return `${batch.stencil} ${batch.reference} ${what}`;
  }));

  it("put a mask into the stencil before what it limits", () => {
    const planned = plan(() => {
      R.withMask(() => at(9), () => { at(1); drawLine(0, 0, 9, 0); });
      at(2, { textureId: black });
    });
    assert.deepEqual(story(planned), [["add 1 at 9", "ignore 1 at 2", "inside 2 at 1", "inside 2 1 shapes"]]);
    assert.equal(planned.steps[0].attached, true);
    assert.equal(plan(() => at(1)).steps[0].attached, false);
  });

  it("count nested masks, and take an inverted one out", () => {
    const planned = plan(() => {
      R.withMask(() => at(11), () => {
        R.withMask(() => { at(12); at(13, { screenSpace: true, blendMode: "screen" }); }, () => {
          R.withMask(() => drawLine(0, 0, 9, 0), () => at(1), { invert: true });
        });
      });
    });
    assert.deepEqual(story(planned), [["add 1 at 11", "add 2 at 12", "add 2 at 13", "remove 3 6 corners", "inside 3 at 1"]]);
    const area = planned.steps[0].batches[2];
    assert.deepEqual([area.space, area.kind === "sprites" && area.blend], ["screen", 0]);
  });

  it("hold one mask at a time, and draw it again when another was in between", () => {
    const planned = plan(() => {
      R.withMask(() => at(11), () => { at(1, { layer: 1 }); at(4, { layer: 4, depth: 1 }); });
      at(2, { layer: 2 });
      R.withMask(() => at(12), () => at(3, { layer: 3 }));
    });
    assert.deepEqual(story(planned), [
      ["add 1 at 11", "inside 2 at 1", "ignore 1 at 2"], ["add 1 at 12", "inside 2 at 3"], ["add 1 at 11", "inside 2 at 4"],
    ]);
    assert.deepEqual(planned.steps.map(({ fresh }) => fresh), [true, false, false]); // Depths last for the pass
  });

  it("draw shapes into one layer at a time, so a step has one batch of them", () => {
    const shape = (layer: number) => drawTriangle(0, 0, 9, 0, 0, 9, { layer });
    const plain = plan(() => { shape(0); shape(1); at(1, { layer: 2 }); shape(3); at(4, { layer: 4 }); });
    assert.deepEqual(story(plain), [["absent 1 6 corners", "absent 1 at 1"], ["absent 1 3 corners", "absent 1 at 4"]]);
    // A new step has forgotten the mask, and the area of a mask is no layer
    const masked = plan(() => R.withMask(() => shape(0), () => { at(1); shape(0); at(2, { layer: 1 }); shape(1); }));
    assert.deepEqual(story(masked), [
      ["add 1 3 corners", "inside 2 at 1", "inside 2 3 corners", "inside 2 at 2"], ["add 1 3 corners", "inside 2 3 corners"],
    ]);
    const beside = plan(() => { shape(0); R.withMask(() => at(9), () => shape(0)); });
    assert.deepEqual(story(beside), [["ignore 1 3 corners"], ["add 1 at 9", "inside 2 3 corners"]]);
  });

  it("know which mesh to draw, and where its vertices are", () => {
    const mesh = { positions: new Float32Array(6), uvs: new Float32Array(6), indices: new Uint16Array([0, 1, 2]) };
    const planned = plan(() => {
      R.withMask(() => R.drawMesh(mesh, { textureId: white, x: 5, y: 0, vertices: new Float32Array([1, 2, 3, 4, 5, 6]) }), () => {
        R.drawMesh(mesh, { textureId: white, x: 6, y: 7, scale: 2, flipX: true });
        R.drawMesh(mesh, { textureId: white, x: 8, y: 7, vertices: new Float32Array([7, 8, 9, 10, 11, 12]) });
      });
      at(1);
    });
    const batches = spriteBatches(planned.batches);
    const id = batches[0].mesh;
    assert.ok(id > 0);
    assert.deepEqual(batches.map(({ stencil, mesh, vertex, count }) => [stencil, mesh, vertex, count]),
      [["add", id, 3, 1], ["ignore", 0, -1, 1], ["inside", id, -1, 1], ["inside", id, 0, 1]]);
    assert.deepEqual([...planned.vertices.data.subarray(0, planned.vertices.length)], [7, 8, 9, 10, 11, 12, 1, 2, 3, 4, 5, 6]);
    // Place and scale take the slots of a sprite, and the UVs of a mesh are its own
    const at6 = batches[2].first * INSTANCE_FLOATS;
    assert.deepEqual([...planned.instances.data.subarray(at6, at6 + 8)], [6, 7, -2, 2, 0, 0, 1, 1]);
  });

  it("draw SDF shapes on top of their layer, those with one look together", () => {
    const planned = plan(() => {
      const red = R.solid("#ff0000");
      const add = (x: number, fill = red, layer = 1) => R.sdfEntity({ shape: R.sdfCircle(5), fill, position: { x, y: 0 }, layer });
      R.clearSdfEntities();
      add(1);
      add(2, R.solid("#00ff00"));
      add(3, red, 0);
      add(4, R.solid("#00ff00"));
      R.withMask(() => at(12), () => R.flushSdfEntities());
      R.clearSdfEntities();
      add(5);
      R.flushSdfEntities();
      R.clearSdfEntities();
      at(9, { layer: 1 });
      drawLine(0, 0, 9, 0, { layer: 1 });
    });
    const placed = planned.batches.map((batch) => batch.kind !== "sdf" ? batch.kind
      : `${batch.stencil} ${Array.from({ length: batch.count }, (_, i) => planned.sdf.data[(batch.first + i) * SDF_FLOATS])}`);
    assert.deepEqual(placed, ["sprites", "inside 3", "sprites", "shapes", "ignore 5", "inside 1", "inside 2,4"]);
  });

  it("put mist over all kinds of draws on its layer, without a step of its own", () => {
    const mist = (layer: number) => R.drawMist({ view: { tileW: 64, tileH: 32, tileZ: 32 }, area: { x0: 0, y0: 0, x1: 128, y1: 128 }, layer });
    const kinds = ({ batches }: ReturnType<typeof plan>) => batches.map(({ kind }) => kind);
    const draw = (layer: number) => () => {
      mist(layer);
      for (const each of [0, 1, 2]) {
        at(each, { layer: each });
        drawLine(0, 0, 9, 9, { layer: each });
      }
    };
    assert.deepEqual(kinds(plan(draw(1))), ["sprites", "shapes", "sprites", "shapes", "mist", "sprites", "shapes"]);
    assert.deepEqual(kinds(plan(draw(-1))).slice(0, 2), ["mist", "sprites"]);
    assert.equal(kinds(plan(draw(9))).at(-1), "mist");
    // In a pass with depth the draws of a step share an attachment, so that of the mist needs one too
    const deep = plan(() => { mist(0); at(1, { depth: 1 }); });
    assert.deepEqual(deep.batches.map(({ kind, stencil }) => [kind, stencil]), [["sprites", "ignore"], ["mist", "ignore"]]);
    // Out of sight there is no picture to show
    const away = plan(() => { R.setCamera(5000, 5000, 1); mist(0); at(1); });
    R.setCamera(0, 0, 1);
    assert.deepEqual(kinds(away), ["sprites"]);
  });

  it("know which sprites hide mist: those in space that it goes over, by their textures", () => {
    const box = (x0: number, upright = false) => ({ area: { x0, y0: 1, x1: x0 + 8, y1: 9 }, bottom: 2, top: 3, upright });
    const { frame } = plan(() => {
      R.drawMist({ view: { tileW: 64, tileH: 32, tileZ: 32 }, area: { x0: 0, y0: 0, x1: 128, y1: 128 }, layer: 1 });
      at(1, { inSpace: box(10) });
      at(2);
      at(3, { inSpace: box(30), textureId: black });
      at(4, { inSpace: box(40, true), layer: 1 });
      at(5, { inSpace: box(50), layer: 2 });
      at(6, { inSpace: box(60), blendMode: "additive" });
      R.withMask(() => at(7), () => at(8, { inSpace: box(80) }));
    });
    const numbers = new FrameNumbers();
    // `plan` keeps the frame, and nothing was drawn since
    const batches = planReach(frame.passes[0], numbers);
    assert.deepEqual(batches, [
      { texture: white, repeat: false, first: 0, place: 0, count: 2 }, { texture: black, repeat: false, first: 2, place: 2, count: 1 },
    ]);
    assert.deepEqual([0, 1, 2].map((i) => numbers.instances.data[i * INSTANCE_FLOATS]), [1, 4, 3]);
    assert.deepEqual([0, 1, 2].map((i) => [numbers.places.data[i * PLACE_FLOATS], numbers.places.data[i * PLACE_FLOATS + 3]]), [[10, 0], [40, 1], [30, 0]]);
  });

  it("light sprites in space apart from the others, each with its place", () => {
    const area = (x0: number) => ({ x0, y0: 1, x1: x0 + 8, y1: 9 });
    const draw = (lit: boolean) => () => {
      const materialId = R.createMaterial({ emissiveIntensity: 9 });
      at(2);
      at(1, { inSpace: { area: area(100), bottom: 2, top: 3 } });
      at(3, { inSpace: { area: area(300), bottom: 4, top: 5, upright: true } });
      R.withMask(() => at(9, { inSpace: { area: area(900), bottom: 0, top: 1 } }), () => {
        at(4);
        at(5, { materialId, inSpace: { area: area(500), bottom: 6, top: 7 } });
      });
      if (lit) R.lightSpace({ solids: [], view: { tileW: 64, tileH: 32, tileZ: 32 }, ambient: { r: 0, g: 0, b: 0 }, lights: [], shadows: "rays" });
    };
    const lit = plan(draw(true));
    // What limits a mask is not lit at all
    assert.deepEqual(spriteBatches(lit.batches).map(({ stencil, inSpace, count, first }) => [stencil, inSpace, count, lit.instances.data[first * INSTANCE_FLOATS]]),
      [["add", false, 1, 9], ["ignore", false, 1, 2], ["ignore", true, 2, 1], ["inside", false, 1, 4], ["inside", true, 1, 5]]);
    assert.deepEqual(spriteBatches(lit.batches).filter(({ inSpace }) => inSpace).map(({ place }) => place), [0, 2]);
    assert.deepEqual([...lit.places.data.subarray(0, lit.places.length)],
      [100, 1, 2, 0, 108, 9, 3, 0, 300, 1, 4, 1, 308, 9, 5, 0, 500, 1, 6, 0, 508, 9, 7, 0]);

    const dark = plan(draw(false));
    assert.equal(dark.places.length, 0);
    assert.deepEqual(order(dark), order(lit));
    assert.deepEqual(spriteBatches(dark.batches).map(({ count }) => count), [1, 3, 1, 1]);
  });

  it("use a view with the camera in the top left corner", () => {
    const matrix = viewMatrix({ x: 100, y: 50, zoom: 2 }, { width: 800, height: 600 });
    const project = (x: number, y: number) => [matrix[0] * x + matrix[12], matrix[5] * y + matrix[13]].map((v) => Math.round(v * 1e6) / 1e6 + 0);
    assert.deepEqual([project(100, 50), project(500, 350), project(300, 200)], [[-1, 1], [1, -1], [0, 0]]);
  });
});

describe("the lights of a frame", () => {
  const numbers = (draw: () => void) => {
    const packed = lightNumbers(plan(draw).frame.lighting);
    const light = (i: number) => [...packed.subarray(4 + i * 12, 16 + i * 12)].map((value) => Math.round(value * 1e4) / 1e4 + 0);
    return { count: new Uint32Array(packed.buffer)[3], light };
  };

  it("are packed as in the native window, with a direction and the edges of a cone", () => {
    const { count, light } = numbers(() => {
      R.addSpotLight({ x: 1, y: 2, angle: Math.PI / 2, spread: 1, range: 3, r: 0.5, g: 0.25, b: 0.75, intensity: 4 });
      R.addSpotLight({ x: 1, y: 2, angle: 0, spread: Math.PI, range: 3 });
      R.addPointLight(5, 6, 7, 1, 0.5, 0.25, 2);
      R.addDirectionalLight({ angle: Math.PI, r: 0.5, intensity: 0.25 });
    });
    assert.equal(count, 4);
    assert.deepEqual(light(0), [0, 0, 0, 1, 0.5, 1, 1, 0.25, -1, 0, 0, 0]);
    assert.deepEqual(light(1), [5, 6, 7, 0, 1, 0.5, 0.25, 2, 0, 0, -2, -1]);
    // Cosines of 1 and of 0.75
    assert.deepEqual(light(2), [1, 2, 3, 0, 0.5, 0.25, 0.75, 4, 0, 1, 0.5403, 0.7317]);
    assert.deepEqual(light(3), [1, 2, 3, 0, 1, 1, 1, 1, 0, 0, -2, -1]);
  });

  it("are as many as fit", () => {
    const { count, light } = numbers(() => { for (let i = 0; i < 20; i++) R.addPointLight(i, 0, 1); });
    assert.deepEqual([count, light(15)[0]], [16, 15]);
  });
});

describe("the shader of an SDF shape", () => {
  const shape: SdfShape = {
    expr: "sd_circle(p, 5.0) /* $& {fill_code} */", fill: "solid_outline", color: [0.1, 0.2, 0.3, 1], color2: [0, 0.5, 1, 1], fillParam: 1 / 3,
    gradientScale: 1, palette: [], x: 1, y: 2, bounds: 8, layer: 0, rotation: 0.5, scale: 2, opacity: 0.75,
  };

  it("has the expression as it is, and numbers as Rust writes them", () => {
    const wgsl = sdfShader(shape);
    assert.ok(wgsl.includes("let d = sd_circle(p, 5.0) /* $& "), "the expression was changed");
    assert.match(wgsl, /fill_color = vec4<f32>\(0\.100000, 0\.200000, 0\.300000, 1\.000000\)/);
    assert.match(wgsl, /outline_color = vec4<f32>\(0\.000000, 0\.500000, 1\.000000, 1\.000000\);\n\s*let outline_t = 0\.333333;/);
    assert.equal(/\{:|\{\{|\}\}|NaN/.exec(wgsl), null);
  });

  it("fits each fill", () => {
    const palette = Array.from({ length: 12 }, (_, i) => i);
    for (const fill of ["solid", "outline", "gradient", "glow", "cosine_palette"] as const) {
      assert.equal(/\{[a-zA-Z_]+\}|\{:|NaN/.exec(sdfShader({ ...shape, expr: "1.0", fill, palette })), null, fill);
    }
    assert.match(sdfShader({ ...shape, fill: "cosine_palette", palette }), /pal_d = vec3<f32>\(9\.000000, 10\.000000, 11\.000000\)/);
  });

  it("gets the place of the shape apart from it", () => {
    assert.deepEqual(sdfInstance(shape), [1, 2, 8, 0.5, 2, 0.75, 0, 0, 0.1, 0.2, 0.3, 1]);
    assert.equal(sdfKey(shape), sdfKey({ ...shape, x: 9, rotation: 1, opacity: 0 }));
    assert.notEqual(sdfKey(shape), sdfKey({ ...shape, fillParam: 1 }));
  });
});

describe("what light meets", () => {
  const frame = (draw: () => void) => plan(draw).frame.lighting;

  it("has emission and what stops light, for each pixel of the view", () => {
    const lighting = frame(() => {
      R.addEmissive({ x: 10.5, y: 0, width: 1, height: 0.5, r: 1, g: 0.5, b: 0, intensity: 3 });
      R.addOccluder({ x: 11, y: -5, width: 100, height: 6 });
    });
    const scene = new Float32Array(4 * 2 * 4).fill(9);
    fillScene(scene, 4, 2, lighting, { x: 10, y: 0, zoom: 2 });
    const rows = [0, 1].map((y) => [0, 1, 2, 3].map((x) => [...scene.subarray((y * 4 + x) * 4, (y * 4 + x + 1) * 4)].join()));
    // A pixel covers half a unit, so it has half of the light
    assert.deepEqual(rows, [["0,0,0,0", "1.5,0.75,0,0", "1.5,0.75,0,1", "0,0,0,1"], ["0,0,0,0", "0,0,0,0", "0,0,0,1", "0,0,0,1"]]);
  });

  it("makes discs of point lights, and adds them up", () => {
    const lighting = frame(() => {
      R.addPointLight(4, 4, 30, 1, 0, 0, 2); // A tenth of the radius
      R.addPointLight(4, 4, 30, 0, 1, 0);
    });
    const scene = new Float32Array(8 * 8 * 4);
    fillScene(scene, 8, 8, lighting, { x: 0, y: 0, zoom: 1 });
    const row = (y: number, channel: number) => Array.from({ length: 8 }, (_, x) => scene[(y * 8 + x) * 4 + channel]).join("");
    assert.deepEqual([0, 1, 2, 3, 4, 6, 7].map((y) => row(y, 0)),
      ["00000000", "00222200", "02222220", "02222220", "02222220", "00222200", "00000000"]);
    assert.equal(row(3, 1), "01111110");
    // They shine into their cone without GI
    const spot = frame(() => R.addSpotLight({ x: 4, y: 4, angle: 0 }));
    fillScene(scene, 8, 8, spot, { x: 0, y: 0, zoom: 1 });
    assert.ok(scene.every((value) => value === 0));
  });

  it("has room for the rays of every cascade", () => {
    // Few probes far apart need more room than many close ones, because their number is rounded up
    assert.deepEqual(cascadeSize(800, 600, 8, 1), [200, 150]);
    assert.deepEqual(cascadeSize(800, 600, 8, 4), [208, 160]);
  });
});

describe("the input of a page", () => {
  const viewport = { width: 100, height: 100, scale: 1 };
  const read = (input: PageInput) => input.read(0.016, viewport);
  const a = { key: "a", code: "KeyA" };
  const box = { left: 10, top: 20, scale: 1 };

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

  it("leaves the keys to whoever writes into a field of the page", () => {
    const fields = [{ tagName: "TEXTAREA" }, { tagName: "INPUT", type: "text" }, { tagName: "INPUT", type: "search" }, { tagName: "DIV", isContentEditable: true }];
    const others = [{ tagName: "BODY" }, { tagName: "CANVAS" }, { tagName: "BUTTON" }, { tagName: "INPUT", type: "range" }, {}, undefined];
    assert.deepEqual(fields.map(takesText), [true, true, true, true]);
    assert.deepEqual(others.map(takesText), [false, false, false, false, false, false]);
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

  it("counts in the units of the game where the picture is made smaller", () => {
    const { viewport, scale } = fitViewport({ width: 400, height: 700 }, { width: 800, height: 600 }, 3);
    assert.deepEqual([viewport, scale], [{ width: 800, height: 1400, scale: 1.5 }, 0.5]);
    const input = new PageInput();
    input.mouseMove({ clientX: 210, clientY: 120 }, { left: 10, top: 20, scale });
    input.touch([{ identifier: 1, clientX: 110, clientY: 20 }], { left: 10, top: 20, scale });
    const { mouse, touches } = read(input);
    assert.deepEqual([mouse.x, mouse.y, touches], [400, 200, [{ id: 1, x: 200, y: 0 }]]);
  });

  it("does not change a picture that has room, or a game that takes any size", () => {
    const seen = (width: number, height: number, least: [number, number]) => {
      const { viewport, scale } = fitViewport({ width, height }, { width: least[0], height: least[1] }, 2);
      return [viewport.width, viewport.height, viewport.scale, scale];
    };
    assert.deepEqual(seen(1000, 600, [800, 600]), [1000, 600, 2, 1]);
    assert.deepEqual(seen(390, 500, [0, 0]), [390, 500, 2, 1]);
    assert.deepEqual(seen(844, 300, [800, 600]), [1688, 600, 1, 0.5]);
  });

  it("draws fewer pixels where a game sets a limit, and never changes a screen that has no more than that", () => {
    const seen = (width: number, height: number, pixelRatio: number, most: number | null) => {
      const { viewport, scale, picture } = fitViewport({ width, height }, { width: 800, height: 600 }, pixelRatio, most);
      return [viewport.width, viewport.height, +viewport.scale.toFixed(4), scale, picture.width, picture.height];
    };
    // An iPhone: 1290 by 2355 pixels of the screen for 800 by 1460 of the game
    assert.deepEqual(seen(430, 785, 3, null), [800, 1460, 1.6125, 0.5375, 1290, 2355]);
    assert.deepEqual(seen(430, 785, 3, 1), [800, 1460, 1, 0.5375, 800, 1460]);
    assert.deepEqual(seen(430, 785, 3, 1.5), [800, 1460, 1.5, 0.5375, 1200, 2191]);
    for (const most of [1, 2, null]) {
      assert.deepEqual(seen(1000, 700, 1, most), [1000, 700, 1, 1, 1000, 700]);
      assert.deepEqual(seen(400, 700, 1, most), [800, 1400, 0.5, 0.5, 400, 700]);
    }
  });

  it("cannot tell a button on the screen from a key", () => {
    const frames = (down: (input: PageInput, key: string, code: string) => void, up: (input: PageInput, code: string) => void) => {
      const input = new PageInput();
      const steps: (() => void)[] = [
        () => down(input, "a", "KeyA"), () => {}, () => down(input, "Space", "Space"), () => up(input, "KeyA"), () => up(input, "Space"),
        () => { down(input, "ArrowLeft", "ArrowLeft"); up(input, "ArrowLeft"); }, () => down(input, "1", "Digit1"),
      ];
      return steps.map((step) => { step(); return read(input); });
    };
    const keys = frames((input, key, code) => input.keyDown({ key: key === "Space" ? " " : key, code }), (input, code) => input.keyUp({ key: "", code }));
    const buttons = frames((input, key, code) => input.hold(code, [key]), (input, code) => input.hold(code, []));
    assert.deepEqual(buttons, keys);
    assert.deepEqual(keys[2], { ...IDLE_INPUT, dt: 0.016, viewport, keysDown: ["a", "Space"], keysPressed: ["Space"], typedText: " " });
  });

  it("holds a key until the last finger leaves it, and all keys of a finger until it moves on", () => {
    const input = new PageInput();
    input.hold("one", ["a"]);
    input.hold("two", ["a", "d"]);
    input.hold("one", []);
    let frame = read(input);
    assert.deepEqual([frame.keysDown, frame.keysPressed], [["a", "d"], ["a", "d"]]);
    input.hold("two", ["d", "w"]);
    frame = read(input);
    assert.deepEqual([frame.keysDown, frame.keysPressed], [["d", "w"], ["w"]]);
    input.releaseAll();
    assert.deepEqual(read(input).keysDown, []);
  });

  it("keeps the oldest finger first, whatever the browser reports first", () => {
    const input = new PageInput();
    const [one, two] = [{ identifier: 7, clientX: 10, clientY: 20 }, { identifier: 3, clientX: 11, clientY: 22 }];
    input.touch([one], box);
    input.touch([two, one], box);
    assert.deepEqual(read(input).touches, [{ id: 1, x: 0, y: 0 }, { id: 2, x: 1, y: 2 }]);
    input.touch([two], box);
    assert.deepEqual(read(input).touches, [{ id: 2, x: 1, y: 2 }]);
  });

  it("sees a tap that ended before the frame, and never gives two fingers one name", () => {
    const input = new PageInput();
    // Browsers use the identifier of a finger that was lifted again
    const at = (clientX: number) => [{ identifier: 0, clientX, clientY: 20 }];
    input.touch(at(10), box);
    input.touch([], box);
    input.touch(at(110), box);
    assert.deepEqual(read(input).touches, [{ id: 1, x: 0, y: 0 }, { id: 2, x: 100, y: 0 }]);
    input.touch([], box);
    input.touch(at(60), box);
    assert.deepEqual(read(input).touches, [{ id: 3, x: 50, y: 0 }]);
    input.touch([], box);
    assert.deepEqual(read(input).touches, []);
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

describe("the cross for a thumb", () => {
  const all = { left: "a", right: "d", up: "w", down: "s" };
  const at = (x: number, y: number, directions: TouchControls["directions"] = all, diagonals = false) =>
    crossKeys({ buttons: [], directions, diagonals, stick: null }, x, y).join("");

  it("holds the nearest direction, and nothing in the middle or outside", () => {
    assert.deepEqual([at(-0.9, 0.1), at(0.5, 0.4), at(0.1, -0.8), at(0.3, 0.5)], ["a", "d", "w", "s"]);
    assert.deepEqual([at(0.1, 0.1), at(1.1, 0), at(0, -1.01)], ["", "", ""]);
    assert.equal(at(0.7, 0.7).length, 1);
  });

  it("holds two between directions only if the game wants that", () => {
    assert.deepEqual([at(0.7, 0.7, all, true), at(-0.6, -0.8, all, true), at(0.9, 0.2, all, true)], ["ds", "aw", "d"]);
  });

  it("asks only for the side where there is no up and down, and leaves out what is missing", () => {
    const sides = { left: "a", right: "d" };
    assert.deepEqual([at(-0.3, 0.9, sides), at(0.3, -0.9, sides)], ["a", "d"]);
    assert.deepEqual([at(0.1, 0.8, { ...sides, up: "w" }), at(0.1, -0.8, { ...sides, up: "w" })], ["", "w"]);
  });
});

describe("the stick for a thumb", () => {
  const from = { x: 80, y: 100 };
  const to = (x: number, y: number) => stickPush(from, { x: from.x + x, y: from.y + y }, 50);

  it("stands where the thumb came down, and is pushed as far as the thumb moves", () => {
    assert.deepEqual(to(0, 0), { base: from, push: { x: 0, y: 0 } });
    assert.deepEqual(to(20, -10), { base: from, push: { x: 0.4, y: -0.2 } });
  });

  it("is never pushed further than its edge, in every direction", () => {
    assert.deepEqual(to(60, 0), { base: from, push: { x: 1, y: 0 } });
    assert.deepEqual(to(-36, -48), { base: from, push: { x: -0.6, y: -0.8 } });
  });

  it("follows a thumb that slides away, so that the way back is short", () => {
    const { base, push } = to(0, 165); // 65 from the thumb is as far as it stays
    assert.deepEqual(push, { x: 0, y: 1 });
    assert.ok(Math.abs(base.y - 200) < 1e-9 && base.x === 80, JSON.stringify(base));
  });

  it("is the stick of a gamepad for the game, and the stronger of two sticks counts", () => {
    const input = new PageInput();
    const pad = { count: 1, name: "Pad", down: ["A"], pressed: [], axes: { LeftStickX: 0.5, LeftStickY: -0.2 } };
    const viewport = { width: 1, height: 1, scale: 1 };
    input.push({ LeftStickX: -0.3, LeftStickY: 0.6 });
    assert.deepEqual(input.read(0, viewport).gamepad, { ...NO_GAMEPAD, axes: { LeftStickX: -0.3, LeftStickY: 0.6 } });
    assert.deepEqual(input.read(0, viewport, pad).gamepad, { ...pad, axes: { LeftStickX: 0.5, LeftStickY: 0.6 } });
    input.releaseAll();
    assert.deepEqual(input.read(0, viewport, pad).gamepad, pad);
  });
});

describe("a gamepad in a page", () => {
  /** With these buttons down, by their place in the standard mapping, and values for triggers. */
  const pad = (down: number[], axes: number[] = [0, 0, 0, 0], values: Record<number, number> = {}): PagePad => ({
    id: "Xbox 360 Controller (STANDARD GAMEPAD Vendor: 045e Product: 028e)", connected: true, mapping: "standard", axes,
    buttons: Array.from({ length: 17 }, (_, i) => ({ pressed: down.includes(i) || values[i] > 0, value: values[i] ?? Number(down.includes(i)) })),
  });

  it("has the names of the Xbox layout, and presses once", () => {
    const pads = new PageGamepads();
    assert.deepEqual(pads.read([null, pad([0, 14])]), { count: 1, name: "Xbox 360 Controller", down: ["A", "DPadLeft"], pressed: ["A", "DPadLeft"], axes: {} });
    assert.deepEqual(pads.read([pad([0, 3]), null, pad([])]), { count: 2, name: "Xbox 360 Controller", down: ["A", "Y"], pressed: ["Y"], axes: {} });
    assert.deepEqual(pads.read([null]), { count: 0, name: "", down: [], pressed: [], axes: {} });
    // Every button of the standard mapping, https://www.w3.org/TR/gamepad/#remapping
    const names = Array.from({ length: 17 }, (_, i) => new PageGamepads().read([pad([i])]).down.join());
    assert.deepEqual(names, ["A", "B", "X", "Y", "LeftBumper", "RightBumper", "LeftTrigger", "RightTrigger", "Select", "Start",
      "LeftStick", "RightStick", "DPadUp", "DPadDown", "DPadLeft", "DPadRight", "Guide"]);
  });

  it("has sticks that are negative to the left and upwards, and leaves out those at rest", () => {
    const { axes } = new PageGamepads().read([pad([], [-1, -0.5, 0.0005, 1.00001])]);
    assert.deepEqual(axes, { LeftStickX: -1, LeftStickY: -0.5, RightStickY: 1 });
  });

  it("presses a trigger at three quarters and releases it a little later", () => {
    const pads = new PageGamepads();
    const states = [0.5, 0.75, 0.7, 0.65].map((value) => pads.read([pad([], undefined, { 7: value })]));
    assert.deepEqual(states.map(({ down, pressed, axes }) => [down.length, pressed.length, axes.RightTrigger]),
      [[0, 0, 0.5], [1, 1, 0.75], [1, 0, 0.7], [0, 0, 0.65]]);
  });

  it("does not guess the buttons of an unknown one", () => {
    const strange = { ...pad([0], [1, 1]), id: "0079-0011-Old Pad", mapping: "" };
    assert.deepEqual(new PageGamepads().read([strange]), { count: 1, name: "Old Pad", down: [], pressed: [], axes: {} });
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
  /** Has the nodes that were made, with their parameters, what they are connected to and when they start. */
  async function createPlayer(state = "running") {
    const nodes: any[] = [];
    const make = (kind: string) => () => {
      const node: any = {
        kind, to: [], connect(next: unknown) { node.to.push(next); return next; }, disconnect() { node.to = []; },
        start(at: number) { node.startsAt = at; }, stop() { node.stopped = true; },
      };
      for (const name of ["gain", "pan", "playbackRate", "frequency", "delayTime"]) node[name] = { value: 0 };
      nodes.push(node);
      return node;
    };
    const context = {
      state, currentTime: 2, destination: make("speakers")(), createGain: make("gain"), createStereoPanner: make("panner"),
      createBiquadFilter: make("filter"), createDelay: make("delay"), createBufferSource: make("source"), decodeAudioData: async () => ({}),
    };
    const player = createAudioPlayer(context, (message) => { throw new Error(message); });
    player.add(1, Promise.resolve(new ArrayBuffer(0)), "a.wav");
    for (let i = 0; i < 10; i++) await null; // Until it is decoded
    return { player, context, sources: () => nodes.filter(({ kind }) => kind === "source") };
  }
  const play = (instance: number, more = {}): AudioCommand => ({
    type: "play", sound: 1, instance, volume: 1, loop: false, bus: "sfx", pan: 0, pitch: 1, lowPassFreq: 0, echo: 0, echoDelay: 0, delay: 0, ...more,
  });

  it("report each one that ended or was not played, but none that was stopped", async () => {
    const { player, context, sources } = await createPlayer("suspended");
    player.run([play(1)]); // No click yet
    assert.deepEqual(player.takeEnded(), [1]);
    context.state = "running";
    player.run([play(2, { sound: 99 }), play(3), play(4), play(5), { type: "stop", instance: 4 }]); // 99 has no file yet
    for (const { onended } of sources().slice(0, 2)) onended(); // Browsers also call it for 4, after stop()
    assert.deepEqual(player.takeEnded(), [2, 3]);
    assert.deepEqual(player.takeEnded(), []);
    assert.equal(player.playing, 1);
  });

  it("come back as an echo, which stops with them", async () => {
    const { player, sources } = await createPlayer();
    player.run([play(1, { lowPassFreq: 800, echo: 0.3, echoDelay: 250, volume: 0.5 })]);
    const [filter] = sources()[0].to;
    assert.deepEqual([filter.kind, filter.frequency.value], ["filter", 800]);
    const [behind, loudness] = filter.to;
    assert.deepEqual([behind.kind, behind.delayTime.value, behind.to[0].gain.value], ["delay", 0.25, 0.3]);
    assert.equal(behind.to[0].to[0], loudness);
    assert.deepEqual([loudness.gain.value, loudness.to[0].kind], [0.5, "panner"]);
    player.run([{ type: "stop", instance: 1 }]);
    assert.deepEqual(loudness.to, []);
  });

  it("start when they should, counted from the same moment for a whole frame", async () => {
    const { player, context, sources } = await createPlayer();
    let now = 2;
    Object.defineProperty(context, "currentTime", { get: () => now += 0.01 }); // Time goes on while the frame is worked on
    player.run([play(1), play(2, { delay: 500 }), play(3, { delay: 750 })]);
    const [first, second, third] = sources().map(({ startsAt }) => startsAt);
    assert.deepEqual([second - first, third - first], [0.5, 0.75]);
  });

  it("are heard from where they are", async () => {
    const { player, sources } = await createPlayer();
    player.run([play(1, { volume: 0.8, pan: 0.5 }), play(2), { type: "busVolume", bus: "sfx", volume: 0.5 }]);
    const [volume, other] = sources().map(({ to }) => to[0]);
    assert.deepEqual([volume.gain.value, volume.to[0].pan.value], [0.4, 0.5]);
    player.run([{ type: "place", sounds: [{ instance: 1, volume: 0.2, pan: -0.25 }, { instance: 9, volume: 1, pan: 0 }] }]);
    assert.deepEqual([volume.gain.value, volume.to[0].pan.value], [0.1, -0.25]);
    assert.deepEqual([other.gain.value, other.to[0].pan.value], [0.5, 0]);
  });

  it("stop when they are given back, and never start afterwards", async () => {
    const { player, sources } = await createPlayer();
    player.add(2, Promise.resolve(new ArrayBuffer(0)), "b.wav");
    player.run([play(1, { loop: true }), play(2)]);
    player.run([play(3, { sound: 2, loop: true })]); // Waits for its file
    player.remove(1);
    player.remove(2);
    for (let i = 0; i < 10; i++) await null; // The file of 2 arrives
    assert.deepEqual(sources().map(({ stopped }) => stopped), [true, true]);
    assert.equal(player.playing, 0);
    player.run([play(4), play(5, { sound: 2 })]);
    assert.deepEqual([sources().length, player.takeEnded()], [2, [4, 5]]);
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
        addImage: () => true,
        addMaterial: (id, { normal }) => { calls.push(["material", id, normal]); },
        addMesh: (id, { indices }) => { calls.push(["mesh", id, indices.length]); },
        addTarget: (id, width, height, filtering) => { calls.push(["target", id, width, height, filtering]); },
        removeTexture: (id) => { calls.push(["remove texture", id]); },
        removeTarget: (id) => { calls.push(["remove target", id]); },
        addEffect: (id, effect) => { calls.push(["effect", id, effect]); },
        removeEffect: (id) => { calls.push(["remove effect", id]); },
        addShader: (id, name) => { calls.push(["shader", id, name]); },
        render: () => { calls.push(["render"]); },
      },
      audio: { add: () => {}, remove: (id) => { calls.push(["remove sound", id]); }, run: (commands) => { calls.push(["audio", commands.length]); }, takeEnded: () => [7] },
      storage: createMemoryStorage(), glyphs: new Uint8Array(768), texts: new Map([["level.txt", "#.#"]]),
      fetchFile: () => new Promise(() => {}), decodeImage: () => new Promise(() => {}),
      arrange: ({ minViewport }) => { calls.push(["arrange", minViewport.width]); },
      unsupported: ({ feature }) => { said.push(feature); }, fail: () => {}, ...more,
    };
    return { host: createPageHost(page), page, calls, said };
  }
  const assets: Asset[] = [
    { type: "color", name: "red", r: 255, g: 0, b: 0, a: 255 }, { type: "image", path: "a.png", filtering: "nearest" },
    { type: "color", name: "red", r: 255, g: 0, b: 0, a: 255 }, { type: "bitmap-font" }, { type: "msdf-atlas" },
    { type: "shader", name: "s", source: "" }, { type: "msdf-shader" }, { type: "sound", path: "a.wav" },
    { type: "sound-bytes", name: "a.wav", bytes: new Uint8Array(44) }, { type: "sound-bytes", name: "a.wav", bytes: new Uint8Array(44) },
    { type: "material", normal: 1, emissive: 0, emissiveIntensity: 1 }, { type: "target", width: 2, height: 3, filtering: "nearest" },
    { type: "mesh", positions: new Float32Array(6), uvs: new Float32Array(6), indices: new Uint16Array(3) }, { type: "effect", effect: "crt" },
  ];

  it("gives the IDs of the other hosts and makes each asset once", () => {
    const { host, calls } = createPage();
    const other = createHeadlessHost({});
    assert.deepEqual(assets.map((asset) => host.load(asset)), assets.map((asset) => other.load(asset)));
    assert.deepEqual(calls, [["pixels", 1, 1, 1], ["pixels", 3, 128, 48], ["pixels", 4, 256, 96], ["shader", 1, "s"], ["shader", 2, "msdf"], ["material", 1, 1], ["target", 5, 2, 3, "nearest"], ["mesh", 1, 3], ["effect", 1, "crt"]]);
  });

  it("frees a render target and an effect", () => {
    const { host, calls } = createPage();
    host.release("target", host.load({ type: "target", width: 8, height: 8, filtering: "linear" }));
    host.release("effect", host.load({ type: "effect", effect: "blur" }));
    assert.deepEqual(calls, [["target", 1, 8, 8, "linear"], ["remove target", 1], ["effect", 1, "blur"], ["remove effect", 1]]);
  });

  it("frees a texture, also one that is still on its way", async () => {
    let arrive = (_: string) => {};
    const [added, removed]: number[][] = [[], []];
    const { host } = createPage({
      fetchFile: async () => ({ arrayBuffer: async () => new ArrayBuffer(0), blob: async () => null }),
      decodeImage: () => new Promise((done) => { arrive = () => done({ width: 1, height: 1 }); }),
      renderer: { ...createPage().page.renderer, addImage: (id) => { added.push(id); return true; }, removeTexture: (id) => { removed.push(id); } },
    });
    const image = { type: "image", path: "a.png", filtering: "nearest" } as const;
    const id = host.load(image);
    for (let i = 0; i < 10; i++) await null;
    host.release("texture", id);
    arrive("too late");
    for (let i = 0; i < 10; i++) await null;
    assert.deepEqual([added, host.load(image)], [[], id + 1]);
    for (let i = 0; i < 10; i++) await null;
    arrive("in time");
    for (let i = 0; i < 10; i++) await null;
    assert.deepEqual([added, host.textureState(id + 1)], [[id + 1], "loaded"]);
    host.release("texture", host.load({ type: "color", name: "red", r: 255, g: 0, b: 0, a: 255 }));
    assert.deepEqual(removed, [id, id + 2]);
  });

  it("frees a sound, and decodes its file again when it is asked for again", () => {
    const { host, calls } = createPage();
    const sound = { type: "sound", path: "a.wav" } as const, id = host.load(sound);
    host.load({ type: "sound", path: "b.wav" });
    host.release("sound", id);
    assert.deepEqual(calls, [["remove sound", id]]);
    assert.equal(host.load(sound), id + 2);
  });

  it("takes smooth images as colors, and only raw ones as values", async () => {
    const got: unknown[] = [];
    const { host } = createPage({
      fetchFile: async () => ({ arrayBuffer: async () => new ArrayBuffer(0), blob: async () => null }),
      decodeImage: async () => ({ width: 1, height: 1 }),
      renderer: { ...createPage().page.renderer, addImage: (id, _, sampling) => { got[id - 1] = sampling; return true; } },
    });
    host.load({ type: "image", path: "a.png", filtering: "nearest" });
    host.load({ type: "image", path: "a.png", filtering: "linear" });
    host.load({ type: "image", path: "a.png", filtering: "linear", raw: true });
    host.load({ type: "image", path: "a.png", filtering: "nearest", red: true });
    for (let i = 0; i < 10; i++) await null; // Until the files have arrived
    assert.deepEqual(got, [
      { smooth: false, srgb: true }, { smooth: true, srgb: true }, { smooth: true, srgb: false }, { smooth: false, srgb: false, red: true },
    ]);
  });

  it("says when an image is there, and spreads those from the background over frames", async () => {
    const added: number[] = [];
    const { host } = createPage({
      fetchFile: async (path) => {
        if (path === "gone.png") throw new Error("404");
        return { arrayBuffer: async () => new ArrayBuffer(0), blob: async () => path };
      },
      decodeImage: async (path) => path === "small.png" ? { width: 8, height: 8 } : { width: 2048, height: 2048 },
      renderer: { ...createPage().page.renderer, addImage: (id) => { added.push(id); return id !== 5; } },
    });
    const { frame } = plan(() => {});
    const image = (path: string, background: boolean) => host.load({ type: "image", path, filtering: "nearest", background });
    const ids = [image("a.png", true), image("b.png", true), image("now.png", false), image("gone.png", true), image("too-large.png", false), image("small.png", true)];
    const states = () => ids.map((id) => host.textureState(id));
    assert.deepEqual(states(), Array(6).fill("loading"));
    for (let i = 0; i < 20; i++) await null; // Until the files have arrived
    assert.deepEqual(states(), ["loading", "loading", "loaded", "failed", "failed", "loading"]);
    host.submitFrame(frame);
    assert.deepEqual(states(), ["loaded", "loading", "loaded", "failed", "failed", "loading"]);
    host.submitFrame(frame);
    assert.deepEqual(states(), ["loaded", "loaded", "loaded", "failed", "failed", "loading"]);
    host.submitFrame(frame);
    assert.deepEqual([states()[5], added], ["loaded", [3, 5, 1, 2, 6]]);
    assert.equal(host.textureState(host.load({ type: "color", name: "red", r: 255, g: 0, b: 0, a: 255 })), "loaded");
  });

  it("takes smooth pixels from code, apart from crisp ones with the same name", () => {
    const got: unknown[] = [];
    const { host } = createPage({
      renderer: { ...createPage().page.renderer, addPixels: (id, _, sampling) => { got[id - 1] = sampling; } },
    });
    const pixels = { type: "pixels", name: "disk", width: 1, height: 1, rgba: new Uint8Array(4) } as const;
    host.load({ ...pixels, filtering: "nearest" });
    host.load({ ...pixels, filtering: "linear" });
    host.load({ ...pixels, filtering: "linear", raw: true });
    assert.deepEqual(got, [{ smooth: false, srgb: true }, { smooth: true, srgb: true }, { smooth: true, srgb: false }]);
  });

  it("shows a missing image in pink, and a missing normal map not at all", async () => {
    const failed: string[] = [];
    const shown: unknown[] = [];
    const { host } = createPage({
      fetchFile: async (path) => { throw new Error(`404 for "${path}"`); },
      renderer: { ...createPage().page.renderer, addPixels: (id, pixels) => { shown.push([id, pixels]); } },
      fail: (message) => { failed.push(message); },
    });
    host.load({ type: "image", path: "a.png", filtering: "linear" });
    host.load({ type: "image", path: "b.png", filtering: "linear", raw: true });
    for (let i = 0; i < 10; i++) await null; // Until the answers have arrived
    assert.deepEqual(shown, [[1, { width: 1, height: 1, rgba: new Uint8Array([255, 0, 255, 255]) }]]);
    assert.equal(failed.length, 2);
    assert.match(failed[0], /"a\.png" cannot be shown.* 404/);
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
    assert.deepEqual(said, []);
    const newer = { ...frame, lighting: { ...frame.lighting, fog: [1] }, weather: "rain", nothing: null };
    host.submitFrame(newer);
    host.submitFrame(newer);
    assert.deepEqual(said, ['"weather" of a frame', 'lights of the kind "fog"']);
    assert.equal(calls.filter(([name]) => name === "render").length, 3);
  });

  it("names assets, draws and sounds that it has never heard of", () => {
    const { host, said } = createPage();
    host.load({ type: "hologram" } as unknown as Asset);
    host.load({ type: "effect", effect: "glitter" });
    assert.deepEqual(said, ['assets of type "hologram"', 'the effect "glitter"']);
    const { frame } = plan(() => at(1));
    const [pass] = frame.passes;
    const newer = { ...frame, passes: [{ ...pass, smoke: new Float32Array(2), empty: [] } as Pass], audio: [{ type: "sing" } as unknown as AudioCommand] };
    assert.deepEqual(unsupportedInFrame(newer).map(({ feature }) => feature), ['draws of the kind "smoke"', 'the sound command "sing"']);
    assert.deepEqual(unsupportedInFrame(frame), []);
  });

  it("answers from the text files of the build, and says how to add one", () => {
    const { host } = createPage();
    assert.equal(host.readText("level.txt"), "#.#");
    assert.throws(() => host.readText("other.txt"), /--include other\.txt/);
  });

  it("refuses the save keys that a file cannot have", () => {
    const { host } = createPage();
    assert.throws(() => host.storage.write("a.b", ""), /invalid save key/);
  });
});

describe("a build without the agent", () => {
  it("has every name that games can import from the real one", () => {
    assert.deepEqual(Object.keys(noAgent).sort(), Object.keys(agent).sort());
    assert.equal(noAgent.registerAgent(), undefined);
    assert.throws(() => noAgent.createBranchSession(), /createBranchSession\(\) .*--debug/);
  });
});
