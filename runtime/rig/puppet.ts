import { loadJson } from "../rendering/data.ts";
import { drawMesh } from "../rendering/mesh.ts";
import type { MeshOptions } from "../rendering/mesh.ts";
import { loadTexture } from "../rendering/texture.ts";
import { compileMesh, compileSkeleton } from "./compile.ts";
import { deformMesh, placeBones } from "./pose.ts";
import { reachPose } from "./reach.ts";
import type { BoneOffset, Mesh, PlacedBones, Pose, Skeleton, SkeletonSource } from "./types.ts";

/** What `arcane cut` writes. */
export type PuppetFile = Readonly<{
  format: "arcane.puppet";
  version: 1;
  /** The texture, next to this file. */
  picture: string;
  skeleton: SkeletonSource;
  /** The last bones of legs and arms. */
  limbs: readonly string[];
  /** From the back to the front. `weights` has one number for each of `bones`, point after point. */
  layers: readonly Readonly<{
    id: string; bones: readonly string[]; positions: readonly number[]; uvs: readonly number[]; triangles: readonly number[]; weights: readonly number[];
  }>[];
}>;

/** A painting that bends. */
export type Puppet = Readonly<{
  id: string;
  /** Path of the texture, for `preloadTextures()` and `unloadTexture()`. */
  picture: string;
  skeleton: Skeleton;
  limbs: readonly string[];
  /** From the back to the front. */
  layers: readonly Mesh[];
}>;

/**
 * How a puppet stands: for each bone that is not at rest, how far it is from there. Plain data, as a {@link Pose}.
 *
 * For the last bone of a limb, such as a foot, x and y are where it goes, from its place at rest: `{ x: 40, y: 0 }` is a
 * step of 40 units, whatever the body does. The two bones above it follow.
 */
export type Stance = Readonly<Record<string, BoneOffset & Readonly<{
  /** For the last bone of a limb: 0 stays where it is, such as a foot on the ground, and 1 goes with the body, such as a paw in the air. Default: 0. */
  hangs?: number;
}>>>;

const chunk = <T>(list: readonly T[], size: number): T[][] => Array.from({ length: list.length / size }, (_, i) => list.slice(i * size, (i + 1) * size));

/**
 * Load a painting that `arcane cut` has cut. Do this once. The texture is loaded when it is first drawn, or before that
 * with `preloadTextures([puppet.picture])`.
 *
 * @param path - The JSON file, relative to the entry file.
 */
export function loadPuppet(path: string): Puppet {
  const file = loadJson<PuppetFile>(path);
  if (file?.format !== "arcane.puppet" || file.version !== 1) throw new Error(`${path} is no puppet of this version. "arcane cut" makes one`);
  return compilePuppet(file, path);
}

/** Check a puppet that is not in a file. {@link loadPuppet} does this. `path` is where it would be, for its picture. */
export function compilePuppet({ picture, skeleton: source, limbs, layers }: PuppetFile, path = ""): Puppet {
  const skeleton = compileSkeleton(source, path || undefined);
  return {
    id: source.id, picture: path.slice(0, path.lastIndexOf("/") + 1) + picture, skeleton, limbs,
    layers: layers.map(({ id, bones, positions, uvs, triangles, weights }) => compileMesh({
      id, positions: chunk(positions, 2) as [number, number][], uvs: chunk(uvs, 2) as [number, number][], triangles: chunk(triangles, 3) as [number, number, number][],
      weights: chunk(weights, bones.length).map((own) => {
        const sum = own.reduce((a, b) => a + b, 0); // They were rounded
        return Object.fromEntries(own.flatMap((weight, i) => (weight ? [[bones[i], weight / sum]] : [])));
      }),
    }, { skeleton, file: path || undefined })),
  };
}

/** Where all bones of a puppet are, for {@link drawPuppet}, and for `placeSocket()` or a hit in the rules. Needs no window. */
export function placePuppet({ skeleton, limbs }: Puppet, stance: Stance): PlacedBones {
  const goals: Record<string, Stance[string]> = {};
  const pose: Record<string, BoneOffset> = {};
  for (const [id, { hangs = 0, ...offset }] of Object.entries(stance)) {
    if (limbs.includes(id)) goals[id] = { ...offset, hangs };
    else pose[id] = offset;
  }
  for (const id of limbs) goals[id] ??= {};
  return placeBones(skeleton, reachPose(skeleton, pose as Pose, goals));
}

/**
 * Draw a puppet. Its layers cover each other in their order, all in one `layer` of the game.
 *
 * @param bones - From {@link placePuppet}.
 * @param at - Where its origin goes, and the options of `drawMesh()`.
 *
 * @example
 * motion = followStance(motion, walking(hero), dt);
 * drawPuppet(fox, placePuppet(fox, motion.stance), { x: hero.x, y: hero.y, flipX: hero.facesRight, layer: 2 });
 */
export function drawPuppet(puppet: Puppet, bones: PlacedBones, at: Omit<MeshOptions, "textureId" | "vertices" | "triangles" | "colors">): void {
  const textureId = loadTexture(puppet.picture);
  for (const mesh of puppet.layers) drawMesh(mesh, { ...at, textureId, vertices: deformMesh(mesh, bones) });
}
