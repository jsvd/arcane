/**
 * Triangles with a place in a texture. The arrays never change after a mesh is made. An animation moves a copy of the
 * positions, so the rest is uploaded once. Any object with these arrays can be drawn with `drawMesh()`.
 */
export type MeshGeometry = Readonly<{
  /** x and y of each vertex at rest, relative to the origin of the mesh. Y points down. */
  positions: Float32Array;
  /** u and v of each vertex: 0, 0 is the top left corner of the texture and 1, 1 the bottom right one. */
  uvs: Float32Array;
  /** Three vertices for each triangle, in any direction. */
  indices: Uint16Array;
}>;

/** A mesh as it is written down, for example in a JSON file. {@link compileMesh} checks it. */
export type MeshSource = Readonly<{
  id: string;
  positions: readonly (readonly [x: number, y: number])[];
  /** One for each position. See {@link MeshGeometry}. */
  uvs: readonly (readonly [u: number, v: number])[];
  /** Positions by their number, from 0. */
  triangles: readonly (readonly [number, number, number])[];
  /** For each position, the bones that move it. Their weights add up to 1. Left out for a stiff mesh. */
  weights?: readonly Readonly<Record<string, number>>[];
}>;

/** A mesh that was checked. */
export type Mesh = MeshGeometry & Readonly<{
  id: string;
  /** What {@link deformMesh} needs, or null for a stiff mesh. */
  skin: Skin | null;
}>;

/** Which bones move which vertex. */
export type Skin = Readonly<{
  skeleton: Skeleton;
  /** For each vertex: bones by their number in the skeleton, their weights, and the place of the vertex as each sees it. */
  influences: readonly (readonly Readonly<{ bone: number; weight: number; x: number; y: number }>[])[];
}>;

/** A place and an angle relative to a bone. Angles are in radians and turn clockwise. */
export type Joint = Readonly<{ x: number; y: number; rotation?: number }>;

/** Bones and sockets as they are written down. {@link compileSkeleton} checks them. No textures and no animation. */
export type SkeletonSource = Readonly<{
  id: string;
  /** In any order. A bone without a parent is placed relative to the origin of the character. */
  bones: readonly (Joint & Readonly<{ id: string; parent?: string }>)[];
  /** Named places on bones, for things that can be exchanged. */
  sockets?: readonly (Joint & Readonly<{ id: string; bone: string }>)[];
}>;

/** A skeleton that was checked. */
export type Skeleton = Readonly<{
  id: string;
  /** Parents come before their children. `parent` is a number in this list, or -1. */
  bones: readonly Readonly<{ id: string; parent: number; x: number; y: number; rotation: number }>[];
  sockets: Readonly<Record<string, Readonly<{ bone: number; x: number; y: number; rotation: number }>>>;
}>;

/** How one bone differs from its place at rest. Offsets are added and scales multiplied. */
export type BoneOffset = Readonly<{
  x?: number;
  y?: number;
  rotation?: number;
  /** Above 0. Along the bone's own axes, for everything that hangs on it. */
  scaleX?: number;
  scaleY?: number;
}>;

/**
 * How a character stands: an offset for each bone that is not at rest. It is plain data without a texture or a mesh, so
 * characters whose bones have the same names can share poses, and tests and rules can compare them.
 */
export type Pose = Readonly<Record<string, BoneOffset>>;

/** Seconds and values, in order. Between two of them the value changes evenly. */
export type Keys = readonly (readonly [time: number, value: number])[];

/** An animation as it is written down. {@link compileClip} checks it. */
export type ClipSource = Readonly<{
  id: string;
  /** Seconds. */
  duration: number;
  /** Start again after the end. End with the values of the beginning, or it jumps. Default: false. */
  loop?: boolean;
  /** For each bone, the parts of its {@link BoneOffset} that change. */
  bones: Readonly<Record<string, Readonly<Partial<Record<keyof BoneOffset, Keys>>>>>;
}>;

/** An animation that was checked. */
export type Clip = ClipSource & Readonly<{ loop: boolean }>;

/** Where a bone is, relative to the origin of the character. */
export type PlacedBone = Readonly<{
  x: number;
  y: number;
  /** Sum of the angles up to this bone. Stretched bones do not change it. */
  rotation: number;
  /** One unit along the bone's x axis, and one along its y axis. */
  xAxis: readonly [number, number];
  yAxis: readonly [number, number];
}>;

/** All bones of a character in one pose, in the order of the skeleton. */
export type PlacedBones = Readonly<{ skeleton: Skeleton; bones: readonly PlacedBone[] }>;

/** Where a character, or something in its socket, is in the world. `drawMesh()` and `atlas.draw()` take the same fields. */
export type Placement = Readonly<{
  x: number;
  y: number;
  /** Default: 0. */
  rotation?: number;
  /** Default: 1. */
  scale?: number;
  /** Mirror around the origin, before the rotation. Default: false. */
  flipX?: boolean;
}>;

/** Something wrong with a source. `at` is the place in it, such as `triangles[4]`. */
export type RigProblem = Readonly<{ at: string; message: string }>;
