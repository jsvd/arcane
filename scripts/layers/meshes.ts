/**
 * Meshes for painted layers, made from their alpha, and bound to bones by plain distances. For #105.
 *
 * The paper also derives a mesh for each layer from its alpha. How it places the vertices is not known here, so the
 * squares below are our own. It predicts keyposes as movements of vertices. Here a person places bones and turns them.
 */
import { compileMesh, compileSkeleton, placeBones } from "../../runtime/rig/index.ts";
import type { Mesh, MeshSource, Skeleton, SkeletonSource } from "../../runtime/rig/index.ts";
import { pixel } from "../../runtime/assets/image.ts";
import type { Image } from "../../runtime/assets/image.ts";

/** Bones that a person placed on the picture, in its pixels, and which layer hangs on which. */
export type Rig = Readonly<{
  skeleton: SkeletonSource;
  /** One bone, or a bone and its child. Around the joint of the child the weights change over `soft` pixels to each side. */
  layers: Readonly<Record<string, Readonly<{ bones: readonly [string] | readonly [string, string]; soft?: number }>>>;
}>;

export type Layer = Readonly<{ id: string; image: Image }>;

/** Side of the squares in pixels. */
export const CELL = 8;

/** Two triangles for each square that has a visible pixel or touches one. Colors play no part. */
export function meshFromAlpha({ id, image }: Layer, cell = CELL): MeshSource {
  const { width, height } = image;
  const numbers = new Map<string, number>();
  const positions: [number, number][] = [];
  const vertex = (column: number, row: number): number => {
    const key = `${column},${row}`;
    let number = numbers.get(key);
    if (number === undefined) {
      numbers.set(key, number = positions.length);
      positions.push([Math.min(column * cell, width), Math.min(row * cell, height)]);
    }
    return number;
  };
  /** One pixel more on each side, because a texture is smoothed over its neighbors. */
  const isUsed = (column: number, row: number) => {
    for (let y = row * cell - 1; y <= (row + 1) * cell; y++) {
      for (let x = column * cell - 1; x <= (column + 1) * cell; x++) if (pixel(image, x, y)[3] > 0) return true;
    }
    return false;
  };
  const triangles: [number, number, number][] = [];
  for (let row = 0; row * cell < height; row++) {
    for (let column = 0; column * cell < width; column++) {
      if (!isUsed(column, row)) continue;
      const [a, b, c, d] = [vertex(column, row), vertex(column + 1, row), vertex(column, row + 1), vertex(column + 1, row + 1)];
      triangles.push([a, b, c], [c, b, d]);
    }
  }
  return { id, positions, uvs: positions.map(([x, y]) => [x / width, y / height]), triangles };
}

/** Give every vertex its bones. The share of the child grows along the line from the first joint to the second. */
export function bindMesh(mesh: MeshSource, { layers }: Rig, skeleton: Skeleton): MeshSource {
  if (!Object.hasOwn(layers, mesh.id)) throw new Error(`The rig does not say which bones move the layer "${mesh.id}"`);
  const { bones: [first, second], soft = 1 } = layers[mesh.id];
  if (second === undefined) return { ...mesh, weights: mesh.positions.map(() => ({ [first]: 1 })) };
  const { bones } = placeBones(skeleton, {});
  const [from, to] = [first, second].map((id) => bones[skeleton.bones.findIndex((bone) => bone.id === id)]);
  // Bones at the same place, such as a cloak and its hem, change downwards
  const length = Math.hypot(to.x - from.x, to.y - from.y);
  const [dx, dy] = length === 0 ? [0, 1] : [(to.x - from.x) / length, (to.y - from.y) / length];
  return {
    ...mesh,
    weights: mesh.positions.map(([x, y]) => {
      const share = Math.max(0, Math.min(1, ((x - to.x) * dx + (y - to.y) * dy + soft) / (2 * soft)));
      return { [first]: 1 - share, [second]: share };
    }),
  };
}

/** What `meshes.json` holds. `geometry` tells whether data for single vertices still fits. */
export type MeshFile = Readonly<{
  format: "arcane.layer-meshes";
  version: 1;
  cell: number;
  layers: Readonly<Record<string, Readonly<{ geometry: string; mesh: MeshSource }>>>;
}>;

/**
 * Meshes of all layers. `last` only says what stayed the same. Making a mesh takes milliseconds, so nothing is cached.
 * What is costly to lose is data that a person or a model made for single vertices, and `geometry` guards that.
 */
export function buildMeshes(layers: readonly Layer[], rig: Rig, hash: (text: string) => string, last: MeshFile | null = null) {
  const skeleton = compileSkeleton(rig.skeleton);
  const file: MeshFile = {
    format: "arcane.layer-meshes", version: 1, cell: CELL,
    layers: Object.fromEntries(layers.map((layer) => {
      const mesh = meshFromAlpha(layer);
      return [layer.id, { geometry: hash(JSON.stringify([mesh.positions, mesh.uvs, mesh.triangles])).slice(0, 12), mesh: bindMesh(mesh, rig, skeleton) }];
    })),
  };
  const changed = Object.keys(file.layers).filter((id) => file.layers[id].geometry !== last?.layers[id]?.geometry);
  return { file, skeleton, changed };
}

export const loadMeshes = ({ layers }: MeshFile, skeleton: Skeleton): Mesh[] =>
  Object.values(layers).map(({ mesh }) => compileMesh(mesh, { skeleton, file: "meshes.json" }));

/**
 * A pose as the paper stores it: how far each vertex moves. It fits one geometry and no other. Poses of bones
 * do not have this limit, because the weights of new vertices follow from their places.
 */
export type VertexPose = Readonly<{ geometry: string; moves: Float32Array }>;

export function vertexPose({ geometry, mesh }: MeshFile["layers"][string], vertices: Float32Array): VertexPose {
  const rest = mesh.positions.flat();
  return { geometry, moves: vertices.map((value, i) => value - rest[i]) };
}

export function applyVertexPose({ geometry, mesh }: MeshFile["layers"][string], pose: VertexPose): Float32Array {
  if (pose.geometry !== geometry) {
    throw new Error(`This pose moves the vertices of another mesh of "${mesh.id}": ${pose.geometry}, not ${geometry}. Make it again`);
  }
  return Float32Array.from(mesh.positions.flat(), (value, i) => value + pose.moves[i]);
}

