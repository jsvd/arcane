import { assert, describe, it } from "../testing/harness.ts";
import { recordFrame } from "../testing/frames.ts";
import { headless } from "../host/index.ts";
import {
  createMaterial, createTilemap, createAnimation, drawAnimatedSprite, drawSprite, drawTilemap, loadAtlasFromDef,
  loadTexture, playAnimation, setTile, uploadRgbaTexture,
} from "./index.ts";

const box = { x: 0, y: 0, w: 8, h: 8 };
const pixels = (length: number) => new Uint8Array(length);

describe("createMaterial", () => {
  it("loads normals as values and emission as colors", () => {
    const id = createMaterial({
      normal: "wall-n.png", emissive: { name: "runes", width: 2, height: 1, pixels: pixels(8) }, emissiveIntensity: 2,
    });
    const { normal, emissive, emissiveIntensity } = headless!.material(id)!;
    assert.deepEqual(headless!.texture(normal), { type: "image", path: "wall-n.png", filtering: "nearest", raw: true });
    const { type, raw } = headless!.texture(emissive) as { type: string; raw?: boolean };
    assert.deepEqual([type, raw, emissiveIntensity], ["pixels", false, 2]);
  });

  it("does not mix up the values and the colors of one image", () => {
    const { normal, emissive } = headless!.material(createMaterial({ normal: "same.png", emissive: "same.png" }))!;
    assert.notEqual(normal, emissive);
    assert.equal(emissive, loadTexture("same.png"));
    const image = { name: "same", width: 1, height: 1, pixels: pixels(4) };
    const fromPixels = headless!.material(createMaterial({ normal: image, emissive: image }))!;
    assert.notEqual(fromPixels.normal, fromPixels.emissive);
    assert.equal(fromPixels.emissive, uploadRgbaTexture("same", 1, 1, image.pixels));
  });

  it("gives equal options one handle, and leaves out channels that are not given", () => {
    const stone = createMaterial({ normal: "stone-n.png" });
    assert.equal(createMaterial({ normal: "stone-n.png", emissiveIntensity: 1 }), stone);
    assert.notEqual(createMaterial({ normal: "stone-n.png", emissiveIntensity: 3 }), stone);
    assert.equal(headless!.material(stone)!.emissive, 0);
    assert.equal(headless!.material(createMaterial({ emissive: "stone-e.png" }))!.normal, 0);
  });

  it("refuses images that no GPU could take, and says which", () => {
    const image = (width: number, height: number, bytes = width * height * 4) =>
      () => createMaterial({ normal: { name: "bad", width, height, pixels: pixels(bytes) } });
    assert.throws(image(0, 4, 0), /normal "bad" is 0x4.*from 1 to 8192/);
    assert.throws(image(2.5, 4), /2\.5x4/);
    assert.throws(image(8193, 1), /8193x1/);
    assert.throws(image(2, 2, 12), /has 12 bytes. 2x2 pixels of RGBA take 16/);
    image(8192, 1)();
    assert.throws(() => createMaterial({ emissiveIntensity: -1 }), /emissiveIntensity is -1/);
    assert.throws(() => createMaterial({ emissiveIntensity: NaN }), /emissiveIntensity is NaN/);
  });
});

describe("a drawn material", () => {
  it("is in the frame next to the flips, with its channels", () => {
    const materialId = createMaterial({ normal: "a-n.png", emissive: "a-e.png", emissiveIntensity: 0.5 });
    const { sprites } = recordFrame(() => {
      drawSprite({ ...box, textureId: 1 });
      drawSprite({ ...box, textureId: 1, materialId });
      drawSprite({ ...box, textureId: 1, materialId, flipX: true, flipY: true });
      drawSprite({ ...box, textureId: 1, materialId, flipY: true });
    });
    assert.deepEqual(
      sprites.map((s) => [s.materialId, s.flipX, s.flipY]),
      [[0, false, false], [materialId, false, false], [materialId, true, true], [materialId, false, true]],
    );
    assert.equal(sprites[0].material, undefined);
    const { normal, emissive, emissiveIntensity } = sprites[1].material!;
    assert.deepEqual(
      [headless!.texture(normal), headless!.texture(emissive), emissiveIntensity],
      [
        { type: "image", path: "a-n.png", filtering: "nearest", raw: true },
        { type: "image", path: "a-e.png", filtering: "nearest", raw: false },
        0.5,
      ],
    );
  });

  it("is left out where a shader decides the look, and for the shadow", () => {
    const materialId = createMaterial({ emissive: "a-e.png" });
    const { sprites } = recordFrame(() => {
      drawSprite({ ...box, textureId: 1, materialId, shaderId: 7 });
      drawSprite({ ...box, textureId: 1, materialId, shadow: {} });
    });
    assert.deepEqual(sprites.map((s) => s.materialId), [0, 0, materialId]);
  });

  it("is shared by atlas frames, animations and tiles, with their own UVs", () => {
    const materialId = createMaterial({ normal: "sheet-n.png" });
    const atlas = loadAtlasFromDef({
      id: "t", primarySheet: "sheet.png", sheetWidth: 64, sheetHeight: 32, tileSize: 16,
      sprites: { a: { x: 0, y: 0 }, b: { x: 48, y: 16 } },
    });
    const map = createTilemap({
      textureId: atlas.textureId, width: 1, height: 1, tileSize: 16, atlasColumns: 4, atlasRows: 2, materialId,
    });
    setTile(map, 0, 0, 6);
    const walk = playAnimation(createAnimation(atlas.textureId, 16, 16, 4, 8));
    const { sprites } = recordFrame(() => {
      atlas.draw("a", { x: 0, y: 0, materialId });
      atlas.draw("b", { x: 0, y: 0, materialId });
      drawTilemap(map);
      drawAnimatedSprite(walk, 0, 0, 16, 16, { materialId });
    });
    assert.deepEqual(sprites.map((s) => s.materialId), [materialId, materialId, materialId, materialId]);
    assert.deepEqual(sprites.slice(0, 3).map((s) => [s.uv.x, s.uv.y]), [[0, 0], [0.75, 0.5], [0.25, 0.5]]);
  });
});
