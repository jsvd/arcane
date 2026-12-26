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
  "layer" | "depth" | "tint" | "opacity" | "blendMode" | "screenSpace" | "shaderId" | "materialId"
> & {
  textureId: TextureId;
  /** Where the vertices are now, for example from `deformMesh()`. Default: at rest, which uploads nothing. */
  vertices?: Float32Array;
  /**
   * Draw only this many triangles, from the first. Then `vertices` and `colors` may end behind the last vertex that
   * these need. So one mesh with room for a thousand sparks draws as many as there are. Default: all.
   */
  triangles?: number;
  /** Red, green, blue and alpha of each vertex, from 0 to 1. They blend over a triangle and multiply `tint`. Default: white. */
  colors?: Float32Array;
};

/** IDs of the meshes that were drawn before. Their triangles and UVs are on the GPU. */
const loaded = new WeakMap<MeshGeometry, number>();

/**
 * Draw textured triangles this frame. They take part in layers, depth, masks, lights and materials like a sprite, and
 * are drawn in the order of the calls with the sprites of their layer.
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
  const { vertices, triangles, colors, scale = 1, flipX = false, ...sprite } = opts;
  if (triangles !== undefined && !(Number.isInteger(triangles) && triangles >= 0 && triangles * 3 <= indices.length)) {
    throw new Error(`drawMesh(): triangles is ${triangles}, for a mesh with ${indices.length / 3}`);
  }
  if (triangles === 0) return;
  const count = positions.length / 2;
  if (vertices || colors) {
    // Only what is drawn has to be there
    const isWhole = (vertices?.length ?? count * 2) === count * 2 && (colors?.length ?? count * 4) === count * 4;
    const needed = isWhole || triangles === undefined ? count : 1 + greatest(indices, triangles * 3);
    const refuse = (what: string, given: number) => {
      if (given < needed || given > count || !Number.isInteger(given)) {
        throw new Error(`drawMesh(): there are ${given} ${what} for a mesh with ${count}${needed < count ? `, of which ${needed} are drawn` : ""}`);
      }
    };
    if (vertices) refuse("vertices", vertices.length / 2);
    if (colors) refuse("colors", colors.length / 4);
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
  /** Where they begin among the pairs of numbers of this pass, from 1. */
  const append = (values: Float32Array | undefined): number => {
    if (!values) return 0;
    const start = moved.add(values.length / 2);
    moved.floats.set(values, start);
    return start / 2 + 1;
  };
  const first = append(vertices), firstColor = append(colors);
  sprites.ints[base + 6] = id;
  sprites.ints[base + 7] = first;
  sprites.ints[base + 8] = firstColor;
  sprites.ints[base + 9] = triangles ?? 0;
  sprites.ints[base + 17] |= HAS_MESH;
}

function greatest(indices: Uint16Array, end: number): number {
  let most = 0;
  for (let i = 0; i < end; i++) if (indices[i] > most) most = indices[i];
  return most;
}
