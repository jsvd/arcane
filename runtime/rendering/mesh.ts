import type { SpriteOptions, TextureId } from "./types.ts";
import type { MeshGeometry, Placement } from "../rig/types.ts";
import { host } from "../host/index.ts";
import { drawPass } from "../host/frame.ts";
import { HAS_MESH } from "../host/layout.ts";
import { resolveScreenSpace } from "./context.ts";
import { drawSprite } from "./sprites.ts";

/** How to draw a mesh. What is not explained here works as in `drawSprite()`. */
export type MeshOptions = Placement & Pick<
  SpriteOptions,
  "layer" | "depth" | "translucent" | "tint" | "opacity" | "blendMode" | "screenSpace" | "shaderId" | "materialId"
> & {
  textureId: TextureId;
  /** Where the vertices are now, for example from `deformMesh()`. Default: at rest, which uploads nothing. */
  vertices?: Float32Array;
};

/** IDs of the meshes that were drawn before. Their triangles and UVs are on the GPU. */
const loaded = new WeakMap<MeshGeometry, number>();

/**
 * Draw textured triangles this frame. They take part in layers, depth, masks, lights and materials like a sprite, and
 * draws with the same texture, material and layer keep their order.
 *
 * The first draw uploads the mesh, and it stays loaded. So make each mesh once and draw the same object every frame.
 *
 * @param mesh - From `compileMesh()`, or any object with the same arrays.
 * @param opts - Position of the origin of the mesh in the world, and how to draw it.
 *
 * @example
 * const bones = placeBones(skeleton, samplePose(walk, time));
 * drawMesh(arm, { textureId: skin, x: hero.x, y: hero.y, flipX: hero.facesLeft, vertices: deformMesh(arm, bones) });
 */
export function drawMesh(mesh: MeshGeometry, opts: MeshOptions): void {
  const { positions, uvs, indices } = mesh;
  const { vertices, scale = 1, flipX = false, ...sprite } = opts;
  if (vertices && vertices.length !== positions.length) {
    throw new Error(`drawMesh(): there are ${vertices.length / 2} vertices for a mesh with ${positions.length / 2}`);
  }
  let id = loaded.get(mesh);
  if (id === undefined) loaded.set(mesh, id = host.load({ type: "mesh", positions, uvs, indices }));

  const { sprites, vertices: moved } = drawPass(resolveScreenSpace(opts.screenSpace));
  const base = sprites.length;
  drawSprite({
    ...sprite, w: flipX ? -scale : scale, h: scale, originX: 0, originY: 0,
  });
  if (sprites.length === base) return; // There was no texture, and drawSprite() said so
  // The mesh takes the slots of the UVs. parse_sprite in frame_ops.rs reads them.
  let first = 0;
  if (vertices) {
    const start = moved.add(vertices.length / 2);
    moved.floats.set(vertices, start);
    first = start / 2 + 1;
  }
  sprites.ints[base + 6] = id;
  sprites.ints[base + 7] = first;
  sprites.ints[base + 17] |= HAS_MESH;
}
