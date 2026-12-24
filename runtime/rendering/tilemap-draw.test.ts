import { assert, describe, it } from "../testing/harness.ts";
import { playFrame, type DrawnSprite } from "../testing/frames.ts";
import * as T from "./tilemap.ts";
import { setCamera, setCameraBounds } from "./camera.ts";
import { onFrame } from "./loop.ts";
import { drawSprite } from "./sprites.ts";
import { beginRenderTarget, createRenderTarget, endRenderTarget } from "./rendertarget.ts";

/** Draw in a window of 1000 by 700. */
function draw(fn: () => void): DrawnSprite[] {
  onFrame(fn);
  return playFrame({ viewport: { width: 1000, height: 700, scale: 1 } }).sprites;
}

const createMap = (width: number, height: number) =>
  T.createTilemap({ textureId: 3, width, height, tileSize: 16, atlasColumns: 4, atlasRows: 2 });

/** First and last column, first and last row, and the number of tiles. */
function extent(tiles: DrawnSprite[]): number[] {
  const columns = tiles.map((t) => t.x / 16);
  const rows = tiles.map((t) => t.y / 16);
  return [Math.min(...columns), Math.max(...columns), Math.min(...rows), Math.max(...rows), tiles.length];
}

describe("tile data", () => {
  it("returns what was set and ignores positions outside the grid", () => {
    const map = createMap(4, 3);
    const other = createMap(4, 3);
    T.setTile(map, 1, 2, 5);
    for (const [x, y] of [[-1, 0], [4, 0], [0, 3], [0, -1]]) {
      T.setTile(map, x, y, 9);
      assert.equal(T.getTile(map, x, y), 0);
    }
    T.fillTiles(map, 2, 0, 4, 1, 7);
    const rows = [0, 1, 2].map((y) => [0, 1, 2, 3].map((x) => T.getTile(map, x, y)));
    assert.deepEqual(rows, [[0, 0, 7, 7], [0, 0, 0, 0], [0, 5, 0, 0]]);
    assert.equal(T.getTile(other, 1, 2), 0);
  });

  it("names an ID that is not a tilemap", () => {
    assert.throws(() => T.getTile(0, 0, 0), /There is no tilemap 0/);
    assert.throws(() => T.drawTilemap(999), /There is no tilemap 999/);
  });
});

describe("drawLayeredTilemap", () => {
  it("draws each visible layer with its opacity, in the order of zOrder", () => {
    const map = T.createLayeredTilemap(
      { textureId: 3, width: 2, height: 1, tileSize: 16, atlasColumns: 4, atlasRows: 2 },
      [["fog", { zOrder: 2, opacity: 0.4 }], ["ground", { zOrder: 0 }], ["hidden", { zOrder: 1, visible: false }]],
    );
    for (const name of ["fog", "ground", "hidden"]) T.setLayerTile(map, name, 1, 0, 1);
    const drawn = () => draw(() => T.drawLayeredTilemap(map)).map(({ layer, opacity }) => [layer, Number(opacity.toFixed(4))]);
    assert.deepEqual(drawn(), [[0, 1], [2, 0.4]]);
    T.setLayerOpacity(map, "ground", 0.25);
    assert.deepEqual(drawn(), [[0, 0.25], [2, 0.4]]);
  });
});

describe("drawTilemap", () => {
  it("cuts each tile out of the atlas and skips empty ones", () => {
    const map = createMap(2, 2);
    T.setTile(map, 0, 0, 1);
    T.setTile(map, 1, 0, 2);
    T.setTile(map, 0, 1, 7); // third column of the second row
    const tiles = draw(() => T.drawTilemap(map, 100, 50, -3));
    assert.deepEqual(tiles.map(({ x, y, uv }) => [x, y, uv.x, uv.y]), [
      [100, 50, 0, 0],
      [116, 50, 0.25, 0],
      [100, 66, 0.5, 0.5],
    ]);
    for (const { textureId, w, h, layer, uv, opacity, screenSpace } of tiles) {
      assert.deepEqual([textureId, w, h, layer, uv.w, uv.h, opacity, screenSpace], [3, 16, 16, -3, 0.25, 0.5, 1, false]);
    }
  });

  const large = createMap(100, 100);
  T.fillTiles(large, 0, 0, 100, 100, 1);

  it("covers the whole window and no more", () => {
    // 1000 / 16 = 62.5 and 700 / 16 = 43.75
    assert.deepEqual(extent(draw(() => T.drawTilemap(large))), [0, 62, 0, 43, 63 * 44]);
    setCamera(160, 80, 2); // shows x 160 to 660 and y 80 to 430
    assert.deepEqual(extent(draw(() => T.drawTilemap(large))), [10, 41, 5, 26, 32 * 22]);
    setCamera(0, 0);
  });

  it("follows a camera that its bounds hold back", () => {
    setCameraBounds({ minX: 0, minY: 0, maxX: 1600, maxY: 1600 });
    setCamera(1500, -300); // held at (600, 0), so x 600 to 1600 shows
    assert.deepEqual(extent(draw(() => T.drawTilemap(large))), [37, 99, 0, 43, 63 * 44]);
    setCameraBounds(null);
    setCamera(0, 0);
  });

  it("keeps the order in which tiles and sprites were drawn", () => {
    const map = createMap(1, 1);
    T.setTile(map, 0, 0, 1);
    const sprite = (x: number) => drawSprite({ textureId: 3, x, y: 0, w: 8, h: 8 });
    const order = draw(() => { sprite(1); T.drawTilemap(map, 2); sprite(3); T.drawTilemap(map, 4); });
    assert.deepEqual(order.map((s) => s.x), [1, 2, 3, 4]);
  });

  it("draws into a render target what fits there, and sprites with it", () => {
    const minimap = createRenderTarget(64, 40);
    setCamera(800, 800);
    const all = draw(() => {
      drawSprite({ textureId: 1, x: 0, y: 0, w: 8, h: 8 });
      beginRenderTarget(minimap);
      T.drawTilemap(large);
      drawSprite({ textureId: 2, x: 0, y: 0, w: 8, h: 8 });
      endRenderTarget();
      drawSprite({ textureId: 4, x: 0, y: 0, w: 8, h: 8 });
    });
    setCamera(0, 0);
    assert.deepEqual(extent(all.filter((t) => t.textureId === 3 && t.target === minimap)), [0, 3, 0, 2, 4 * 3]);
    const sprites = all.filter((t) => t.textureId !== 3).map((t) => [t.textureId, t.target]);
    // Targets come first, because the window may show them
    assert.deepEqual(sprites, [[2, minimap], [1, null], [4, null]]);
  });

  it("shows the current frame of an animated tile, and keeps the tile that was set", () => {
    const map = createMap(1, 1);
    T.setTile(map, 0, 0, 5);
    const column = () => draw(() => T.drawTilemap(map))[0].uv.x * 4;
    T.registerAnimatedTile(5, [5, 6, 7], 0.25);
    assert.equal(column(), 0);
    T.updateAnimatedTiles(0.3);
    assert.equal(column(), 1);
    assert.equal(T.getTile(map, 0, 0), 5);
    T.clearAnimatedTiles();
    assert.equal(column(), 0);
  });
});
