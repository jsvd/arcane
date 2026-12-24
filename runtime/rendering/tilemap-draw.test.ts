import { assert, describe, it } from "../testing/harness.ts";

// The modules look for the ops when they load, so the stand-ins must exist first.
type Tile = { target: number | null; texture: number; x: number; y: number; layer: number; uv: number[] };
let sent: Tile[] = [];
let target: number | null = null;
const deno = ((globalThis as any).Deno ??= {});
Object.assign(((deno.core ??= {}).ops ??= {}), {
  op_submit_sprite_batch(bytes: Uint8Array) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    for (let at = 0; at < bytes.byteLength; at += 84) {
      const f32 = (slot: number) => view.getFloat32(at + slot * 4, true);
      sent.push({
        target, texture: view.getUint32(at, true), x: f32(1), y: f32(2),
        layer: view.getInt32(at + 20, true), uv: [f32(6), f32(7), f32(8), f32(9)],
      });
    }
  },
  op_get_viewport_size: () => [1000, 700],
  op_create_render_target: () => 7,
  op_begin_render_target: (id: number) => { target = id; },
  op_end_render_target: () => { target = null; },
});
const T = await import("./tilemap.ts");
const { setCamera, setCameraBounds } = await import("./camera.ts");
const { _flushSpriteBatch, drawSprite } = await import("./sprites.ts");
const { beginRenderTarget, createRenderTarget, endRenderTarget } = await import("./rendertarget.ts");

function draw(fn: () => void): Tile[] {
  sent = [];
  fn();
  _flushSpriteBatch();
  return sent;
}

const createMap = (width: number, height: number) =>
  T.createTilemap({ textureId: 3, width, height, tileSize: 16, atlasColumns: 4, atlasRows: 2 });

/** First and last column, first and last row, and the number of tiles. */
function extent(tiles: Tile[]): number[] {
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

describe("drawTilemap", () => {
  it("cuts each tile out of the atlas and skips empty ones", () => {
    const map = createMap(2, 2);
    T.setTile(map, 0, 0, 1);
    T.setTile(map, 1, 0, 2);
    T.setTile(map, 0, 1, 7); // third column of the second row
    assert.deepEqual(draw(() => T.drawTilemap(map, 100, 50, -3)), [
      { target: null, texture: 3, x: 100, y: 50, layer: -3, uv: [0, 0, 0.25, 0.5] },
      { target: null, texture: 3, x: 116, y: 50, layer: -3, uv: [0.25, 0, 0.25, 0.5] },
      { target: null, texture: 3, x: 100, y: 66, layer: -3, uv: [0.5, 0.5, 0.25, 0.5] },
    ]);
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
    assert.deepEqual(extent(all.filter((t) => t.texture === 3 && t.target === minimap)), [0, 3, 0, 2, 4 * 3]);
    const sprites = all.filter((t) => t.texture !== 3).map((t) => [t.texture, t.target]);
    assert.deepEqual(sprites, [[1, null], [2, minimap], [4, null]]);
  });

  it("shows the current frame of an animated tile, and keeps the tile that was set", () => {
    const map = createMap(1, 1);
    T.setTile(map, 0, 0, 5);
    const column = () => draw(() => T.drawTilemap(map))[0].uv[0] * 4;
    T.registerAnimatedTile(5, [5, 6, 7], 0.25);
    assert.equal(column(), 0);
    T.updateAnimatedTiles(0.3);
    assert.equal(column(), 1);
    assert.equal(T.getTile(map, 0, 0), 5);
    T.clearAnimatedTiles();
    assert.equal(column(), 0);
  });
});
