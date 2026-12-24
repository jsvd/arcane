import { assert, describe, it } from "../testing/harness.ts";
import { recordFrame } from "../testing/frames.ts";
import { drawCircle } from "../ui/shapes.ts";
import {
  beginRenderTarget, clearSprites, createRenderTarget, createSolidTexture, drawSprite, drawText, endRenderTarget,
  getDefaultFont, flushSdfEntities, sdfCircle, sdfEntity, withMask, withScreenSpace,
} from "./index.ts";

const sprite = (textureId: number, more = {}) => drawSprite({ textureId, x: 0, y: 0, w: 8, h: 8, ...more });
const disc = () => drawCircle(5, 5, 5);

describe("withMask", () => {
  it("limits sprites, shapes and text in both spaces, and nothing outside of it", () => {
    const frame = recordFrame(() => {
      sprite(1);
      withMask(() => { disc(); sprite(9, { screenSpace: true }); }, () => {
        sprite(2);
        drawCircle(50, 50, 10);
        withScreenSpace(() => { sprite(3); drawText("in", 0, 0); });
      }, { invert: true });
      sprite(4);
    });
    const masked = (items: { mask?: unknown }[]) => items.map((item) => item.mask !== undefined);
    assert.deepEqual(frame.sprites.slice(0, 4).map((s) => [s.textureId, s.mask !== undefined]),
      [[1, false], [4, false], [2, true], [3, true]]);
    assert.deepEqual(masked(frame.shapes), Array(64).fill(true));
    assert.deepEqual(masked(frame.texts), [true]);
    // The area is not among the draws. World and screen have the same one.
    const { inverted, sprites, shapes, within } = frame.sprites[2].mask!;
    assert.deepEqual([inverted, within, shapes.length], [true, undefined, 64]);
    assert.deepEqual(sprites.map((s) => [s.textureId, s.screenSpace]), [[9, true]]);
    assert.equal(frame.sprites[3].mask!.shapes.length, 64);
  });

  it("nests, and goes back to the mask around it", () => {
    const area = (id: number) => () => sprite(id);
    const { sprites } = recordFrame(() => {
      withMask(area(10), () => {
        sprite(1);
        withMask(area(11), () => sprite(2));
        withMask(area(12), () => withMask(area(13), () => sprite(3)));
        sprite(4);
      });
      withMask(area(14), () => sprite(5));
    });
    const areas = Object.fromEntries(sprites.map(({ textureId, mask }) => {
      const ids = [];
      for (let at = mask; at; at = at.within) ids.push(at.sprites[0].textureId);
      return [textureId, ids];
    }));
    assert.deepEqual(areas, { 1: [10], 2: [11, 10], 3: [13, 12, 10], 4: [10], 5: [14] });
  });

  it("does not outlast an error, or the frame", () => {
    const fail = () => { throw new Error("stop"); };
    const { sprites } = recordFrame(() => {
      assert.throws(() => withMask(disc, () => { sprite(1); fail(); }), /stop/);
      sprite(2);
      assert.throws(() => withMask(fail, () => sprite(3)), /stop/);
      sprite(4);
    });
    assert.deepEqual(sprites.map((s) => [s.textureId, !!s.mask]), [[2, false], [4, false], [1, true]]);
    const next = recordFrame(() => { sprite(5); withMask(() => {}, () => sprite(6)); });
    assert.deepEqual(next.sprites.map((s) => s.mask?.shapes.length), [undefined, 0]);
  });

  it("stays on the surface that it was opened on", () => {
    const target = createRenderTarget(16, 16);
    const { sprites } = recordFrame(() => {
      withMask(disc, () => {
        beginRenderTarget(target);
        sprite(1);
        withMask(() => sprite(9), () => sprite(2));
        endRenderTarget();
        sprite(3);
      });
      beginRenderTarget(target);
      sprite(4);
      endRenderTarget();
    });
    assert.deepEqual(sprites.map((s) => [s.textureId, s.target, s.mask && [s.mask.shapes.length, s.mask.sprites.length]]), [
      [1, target, undefined], [4, target, undefined], [2, target, [0, 1]], [3, null, [64, 0]],
    ]);
  });

  it("is emptied by clearSprites()", () => {
    const { sprites } = recordFrame(() => { withMask(disc, () => sprite(1)); clearSprites(); sprite(2); });
    assert.deepEqual(sprites.map((s) => s.textureId), [2]);
  });

  it("refuses an area that a stencil cannot hold, and says what to do", () => {
    const area = (draw: () => void) => () => recordFrame(() => withMask(draw, () => sprite(1)));
    assert.throws(area(() => sprite(1, { shaderId: 3 })), /cannot use a shaderId.*getDefaultFont/);
    assert.throws(area(() => drawText("A", 0, 0)), /cannot use a shaderId.*getDefaultFont/);
    area(() => drawText("A", 0, 0, { font: getDefaultFont() }))();
    assert.throws(area(() => {
      sdfEntity({ shape: sdfCircle(5), fill: { type: "solid", color: "#fff" }, position: { x: 1, y: 2 } });
      flushSdfEntities();
    }), /cannot have SDF shapes.*drawCircle/);
    assert.throws(area(() => withMask(disc, () => {})), /in the area of another mask/);
    assert.throws(area(() => beginRenderTarget(createRenderTarget(8, 8))), /in the area of withMask/);
    assert.throws(area(endRenderTarget), /in the area of withMask/);
    const nest = (left: number) => () => { if (left) withMask(() => {}, nest(left - 1)); };
    recordFrame(nest(254));
    assert.throws(() => recordFrame(nest(255)), /nested 254 deep/);
    // Nothing of this is left
    assert.equal(recordFrame(() => sprite(1)).sprites[0].mask, undefined);
  });
});

describe("the depth of a sprite", () => {
  it("is in the frame next to the blend mode, the flips and the material", () => {
    const { sprites } = recordFrame(() => {
      sprite(1);
      sprite(1, { depth: 0 });
      sprite(1, { depth: -2.5, translucent: true, blendMode: "screen", flipY: true, materialId: 5 });
    });
    assert.deepEqual(sprites.map((s) => [s.depth, s.translucent, s.blendMode, s.flipX, s.flipY, s.materialId]), [
      [undefined, false, "alpha", false, false, 0],
      [0, false, "alpha", false, false, 0],
      [-2.5, true, "screen", false, true, 5],
    ]);
  });

  it("is not given to the shadow", () => {
    const red = createSolidTexture("depth red", { r: 1, g: 0, b: 0, a: 1 });
    const { sprites } = recordFrame(() => sprite(red, { depth: 3, shadow: {} }));
    assert.deepEqual(sprites.map((s) => s.depth), [undefined, 3]);
  });
});
