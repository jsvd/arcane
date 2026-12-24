// Draws meshes for core/tests/frame_ops.rs.
import { drawMesh, drawSprite, loadTexture, onFrame, withMask } from "../../../runtime/rendering/index.ts";

const image = loadTexture("hero.png");
const mesh = {
  positions: new Float32Array([0, 0, 10, 0, 0, 20]), uvs: new Float32Array([0, 0, 1, 0, 0, 0.5]), indices: new Uint16Array([0, 1, 2]),
};
const moved = (x: number) => new Float32Array([x, 1, x, 2, x, 3]);

onFrame(() => {
  const draw = { textureId: image, x: 5, y: 6 };
  drawMesh(mesh, { ...draw, scale: 2, flipX: true, rotation: 0.5, layer: 3, depth: 1.5 });
  drawMesh(mesh, { ...draw, vertices: moved(1) });
  drawSprite({ ...draw, w: 7, h: 8 });
  drawMesh(mesh, { ...draw, vertices: moved(2) });
  withMask(() => {
    drawMesh(mesh, { ...draw, vertices: moved(3), screenSpace: true });
    drawMesh(mesh, { ...draw, vertices: moved(4), screenSpace: true });
  }, () => drawMesh(mesh, { ...draw, vertices: moved(5) }));
});
