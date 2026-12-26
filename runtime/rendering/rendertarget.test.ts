import { describe, it, assert } from "../testing/harness.ts";
import { recordFrame } from "../testing/frames.ts";
import { headless } from "../host/index.ts";
import {
  createRenderTarget,
  beginRenderTarget,
  endRenderTarget,
  getRenderTargetTextureId,
  destroyRenderTarget,
} from "./rendertarget.ts";
import { drawSprite } from "./sprites.ts";
import { drawText } from "./text.ts";
import { createSolidTexture } from "./texture.ts";
import { drawCircle } from "../ui/shapes.ts";

const sprite = (textureId: number) => drawSprite({ textureId, x: 0, y: 0, w: 8, h: 8 });
/** Target, space and textures of each pass of the last frame. */
const passes = () => headless!.lastFrame!.passes.map(({ target, space, sprites }) =>
  [target, space, [...new Uint32Array(sprites.buffer)].filter((_, i) => i % 21 === 0)]);

describe("render targets", () => {
  it("have IDs of their own among the textures", () => {
    const texture = createSolidTexture("render target test", { r: 1, g: 1, b: 1, a: 1 });
    const id = createRenderTarget(256, 128);
    assert.ok(id !== texture && id > 0);
    assert.equal(getRenderTargetTextureId(id), id);
    assert.notEqual(createRenderTarget(256, 128), id);
  });

  it("receive sprites, text and shapes between begin and end", () => {
    const id = createRenderTarget(64, 64);
    const frame = recordFrame(() => {
      sprite(1);
      beginRenderTarget(id);
      drawText("a", 0, 0);
      drawCircle(32, 32, 10);
      endRenderTarget();
      drawCircle(100, 100, 10);
    });
    assert.deepEqual(frame.sprites.map((s) => s.target), [id, null]);
    assert.deepEqual(frame.texts.map((t) => t.target), [id]);
    assert.deepEqual(frame.shapes.map((s) => s.target), [...Array(64).fill(id), ...Array(64).fill(null)]);
  });

  it("are drawn before the window, in the order they were begun", () => {
    const [a, b] = [createRenderTarget(8, 8), createRenderTarget(8, 8)];
    recordFrame(() => {
      sprite(1);
      beginRenderTarget(b);
      sprite(2);
      endRenderTarget();
      beginRenderTarget(a);
      sprite(b);
      endRenderTarget();
      beginRenderTarget(b); // Adds to what is there
      sprite(3);
      drawSprite({ textureId: 4, x: 0, y: 0, w: 8, h: 8, screenSpace: true });
      endRenderTarget();
      sprite(a);
    });
    assert.deepEqual(passes(), [[b, "world", [2, 3]], [b, "screen", [4]], [a, "world", [b]], [null, "world", [1, a]]]);
  });

  it("are cleared by an empty begin and end, and left alone otherwise", () => {
    const id = createRenderTarget(8, 8);
    recordFrame(() => { beginRenderTarget(id); endRenderTarget(); });
    assert.deepEqual(passes(), [[id, "world", []]]);
    recordFrame(() => sprite(id));
    assert.deepEqual(passes(), [[null, "world", [id]]]);
  });

  it("end with the frame, even if the game forgot to", () => {
    const id = createRenderTarget(8, 8);
    recordFrame(() => beginRenderTarget(id));
    recordFrame(() => sprite(1));
    assert.deepEqual(passes(), [[null, "world", [1]]]);
  });

  it("cannot be used once destroyed", () => {
    const id = createRenderTarget(64, 64);
    recordFrame(() => {
      beginRenderTarget(id);
      sprite(1);
      destroyRenderTarget(id); // Also ends it
      sprite(2);
    });
    assert.deepEqual(passes(), [[null, "world", [2]]]);
    assert.equal(headless!.texture(id), undefined);
    assert.throws(() => beginRenderTarget(id), /There is no render target/);
  });

  it("are soft at another size, unless they are asked to be crisp", () => {
    const looks = [undefined, {}, { filtering: "nearest" as const }].map((options) => createRenderTarget(8, 8, options));
    assert.deepEqual(looks.map((id) => (headless!.texture(id) as { filtering?: string }).filtering), ["linear", "linear", "nearest"]);
  });
});
