import { bonesAtRest } from "./pose.ts";
import type {
  BoneOffset, Clip, ClipSource, Joint, Mesh, MeshSource, RigProblem, Skeleton, SkeletonSource, Skin,
} from "./types.ts";

/** Triangles name vertices by 16-bit numbers. */
const MAX_VERTICES = 65_536;
/** How far the weights of a vertex may be from 1 together. Files round them. */
const WEIGHT_TOLERANCE = 0.001;
const CHANNELS: readonly string[] = ["x", "y", "rotation", "scaleX", "scaleY"] satisfies (keyof BoneOffset)[];

type Report = (at: string, message: string) => void;

/** Sources are often JSON, so nothing about their types is certain. */
const isNumber = (value: unknown): value is number => Number.isFinite(value);
const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const show = (value: unknown) => typeof value === "number" ? String(value) : JSON.stringify(value) ?? String(value);
const noBone = (id: unknown, known: Iterable<string>) => `there is no bone ${show(id)}. Known: ${[...known].join(", ") || "none"}`;

function collect(check: (report: Report) => void): RigProblem[] {
  const problems: RigProblem[] = [];
  check((at, message) => { problems.push({ at, message }); });
  return problems;
}

function refuse(kind: string, id: unknown, file: string | undefined, problems: readonly RigProblem[]): void {
  if (problems.length === 0) return;
  const lines = problems.map(({ at, message }) => `\n  ${file === undefined ? "" : `${file}: `}${at}: ${message}`);
  throw new Error(`The ${kind} ${show(id)} has ${problems.length} problem${problems.length === 1 ? "" : "s"}:${lines.join("")}`);
}

/** Give each entry its place in the list, and report IDs that are missing or repeated. */
function eachNamed(list: unknown, name: string, report: Report, check: (entry: Record<string, unknown>, at: string) => void): void {
  if (!Array.isArray(list)) return report(name, "has to be a list");
  const seen = new Map<unknown, string>();
  list.forEach((entry: unknown, i) => {
    const at = `${name}[${i}]`;
    if (!isRecord(entry)) return report(at, `has to be an object, not ${show(entry)}`);
    if (typeof entry.id !== "string" || entry.id === "") report(at, `needs an id, not ${show(entry.id)}`);
    else if (seen.has(entry.id)) report(at, `the id "${entry.id}" is taken by ${seen.get(entry.id)}`);
    else seen.set(entry.id, at);
    for (const key of ["x", "y", "rotation"] satisfies (keyof Joint)[]) {
      if (!isNumber(entry[key] ?? (key === "rotation" ? 0 : undefined))) {
        report(`${at}.${key}`, `has to be a number, not ${show(entry[key])}`);
      }
    }
    check(entry, at);
  });
}

/** Everything wrong with a skeleton: repeated IDs, missing parents, circles and sockets without a bone. */
export function skeletonProblems(source: SkeletonSource): RigProblem[] {
  return collect((report) => {
    const parents = new Map<unknown, unknown>();
    if (Array.isArray(source.bones)) for (const bone of source.bones) parents.set(bone?.id, bone?.parent);
    if (parents.size === 0) report("bones", "there has to be at least one bone");
    const names = [...parents.keys()].map(String);
    const inCircle = new Set<unknown>();
    eachNamed(source.bones, "bones", report, ({ id, parent }, at) => {
      if (parent === undefined) return;
      if (!parents.has(parent)) return report(`${at}.parent`, noBone(parent, names));
      const path: unknown[] = [id];
      for (let next: unknown = parent; next !== undefined && !path.includes(next); next = parents.get(next)) path.push(next);
      if (parents.get(path.at(-1)) !== id || inCircle.has(id)) return;
      path.forEach((bone) => inCircle.add(bone));
      report(`${at}.parent`, `the bones hang on each other in a circle: ${[...path, id].join(" -> ")}`);
    });
    if (source.sockets !== undefined) {
      eachNamed(source.sockets, "sockets", report, ({ bone }, at) => {
        if (!parents.has(bone)) report(`${at}.bone`, noBone(bone, names));
      });
    }
  });
}

/**
 * Check a skeleton and put it in order. Throws an error that lists everything {@link skeletonProblems} finds.
 *
 * @param file - Where the source comes from, for the messages.
 *
 * @example
 * const guard = compileSkeleton({
 *   id: "guard",
 *   bones: [{ id: "body", x: 0, y: -60 }, { id: "arm", parent: "body", x: 8, y: -20 }],
 *   sockets: [{ id: "hand", bone: "arm", x: 24, y: 0 }],
 * });
 */
export function compileSkeleton(source: SkeletonSource, file?: string): Skeleton {
  refuse("skeleton", source.id, file, skeletonProblems(source));
  const numbers = new Map<string, number>();
  const bones: Skeleton["bones"][number][] = [];
  const byId = new Map(source.bones.map((bone) => [bone.id, bone]));
  const add = ({ id, parent, x, y, rotation = 0 }: SkeletonSource["bones"][number]): number => {
    const parentNumber = parent === undefined ? -1 : numbers.get(parent) ?? add(byId.get(parent)!);
    const number = bones.push({ id, parent: parentNumber, x, y, rotation }) - 1;
    numbers.set(id, number);
    return number;
  };
  for (const bone of source.bones) if (!numbers.has(bone.id)) add(bone);
  const sockets = (source.sockets ?? []).map(({ id, bone, x, y, rotation = 0 }) =>
    [id, { bone: numbers.get(bone)!, x, y, rotation }] as const);
  return { id: source.id, bones, sockets: Object.fromEntries(sockets) };
}

/** Everything wrong with a mesh: numbers of vertices, triangles without a vertex, and weights that do not fit the skeleton. */
export function meshProblems(source: MeshSource, skeleton?: Skeleton): RigProblem[] {
  return collect((report) => {
    const { positions, uvs, triangles, weights } = source;
    const count = Array.isArray(positions) ? positions.length : 0;
    for (const [name, list] of [["positions", positions], ["uvs", uvs]] as const) {
      if (!Array.isArray(list)) report(name, "has to be a list");
      else {
        list.forEach((pair, i) => {
          if (!(Array.isArray(pair) && pair.length === 2 && pair.every(isNumber))) {
            report(`${name}[${i}]`, `has to be two numbers, not ${show(pair)}`);
          }
        });
        if (list.length !== count) report(name, `there are ${list.length} for ${count} positions`);
      }
    }
    if (count > MAX_VERTICES) report("positions", `there are ${count}, and a mesh can have ${MAX_VERTICES}`);

    if (!Array.isArray(triangles) || triangles.length === 0) report("triangles", "there has to be at least one");
    else {
      triangles.forEach((triangle: unknown, i) => {
        const at = `triangles[${i}]`;
        if (!Array.isArray(triangle) || triangle.length !== 3) return report(at, `has to be three positions, not ${show(triangle)}`);
        const wrong = triangle.find((vertex) => !(Number.isInteger(vertex) && vertex >= 0 && vertex < count));
        if (wrong !== undefined) report(at, `there is no position ${show(wrong)}. The last one is ${count - 1}`);
        else if (new Set(triangle).size < 3) report(at, `has the same position twice: ${triangle.join(", ")}`);
      });
    }

    if (weights === undefined) return;
    if (!skeleton) return report("weights", "need a skeleton");
    if (!Array.isArray(weights)) return report("weights", "has to be a list");
    if (weights.length !== count) report("weights", `there are ${weights.length} for ${count} positions`);
    const known = new Set(skeleton.bones.map(({ id }) => id));
    weights.forEach((influences: unknown, i) => {
      const at = `weights[${i}]`;
      if (!isRecord(influences)) return report(at, `has to be weights by bone, not ${show(influences)}`);
      let sum = 0;
      let valid = true;
      for (const [bone, weight] of Object.entries(influences)) {
        if (!known.has(bone)) report(at, noBone(bone, known));
        if (isNumber(weight) && weight >= 0) sum += weight;
        else {
          valid = false;
          report(at, `the weight of "${bone}" has to be 0 or more, not ${show(weight)}`);
        }
      }
      if (valid && Math.abs(sum - 1) > WEIGHT_TOLERANCE) report(at, `the weights add up to ${Number(sum.toFixed(4))}, not 1`);
    });
  });
}

/**
 * Check a mesh and pack it for drawing. With `weights` it needs the skeleton, whose bones at rest fit the positions.
 * Throws an error that lists everything {@link meshProblems} finds. Do this once, when the game loads.
 *
 * @param options.file - Where the source comes from, for the messages.
 *
 * @example
 * const cape = compileMesh(capeSource, { skeleton: guard, file: "assets/cape.json" });
 * // Error: The mesh "cape" has 1 problem:
 * //   assets/cape.json: weights[7]: there is no bone "sholder". Known: body, arm
 */
export function compileMesh(source: MeshSource, options: { skeleton?: Skeleton; file?: string } = {}): Mesh {
  const { skeleton, file } = options;
  refuse("mesh", source.id, file, meshProblems(source, skeleton));
  return {
    id: source.id,
    positions: new Float32Array(source.positions.flat()),
    uvs: new Float32Array(source.uvs.flat()),
    indices: new Uint16Array(source.triangles.flat()),
    skin: source.weights && skeleton ? skinOf(source, source.weights, skeleton) : null,
  };
}

function skinOf({ positions }: MeshSource, weights: NonNullable<MeshSource["weights"]>, skeleton: Skeleton): Skin {
  const rest = bonesAtRest(skeleton).bones;
  const numbers = new Map(skeleton.bones.map(({ id }, i) => [id, i]));
  return {
    skeleton,
    influences: weights.map((influences, vertex) => {
      const used = Object.entries(influences).filter(([, weight]) => weight > 0);
      const sum = used.reduce((total, [, weight]) => total + weight, 0);
      return used.map(([id, weight]) => {
        const bone = numbers.get(id)!;
        const { x, y, xAxis, yAxis } = rest[bone];
        const [dx, dy] = [positions[vertex][0] - x, positions[vertex][1] - y];
        // A bone at rest is only turned, so its axes are perpendicular and one unit long
        return { bone, weight: weight / sum, x: dx * xAxis[0] + dy * xAxis[1], y: dx * yAxis[0] + dy * yAxis[1] };
      });
    }),
  };
}

/** Everything wrong with a clip: bones that the skeleton does not have, unknown parts, and keys that are not in order. */
export function clipProblems(source: ClipSource, skeleton: Skeleton): RigProblem[] {
  return collect((report) => {
    const { duration, bones } = source;
    if (!(isNumber(duration) && duration > 0)) report("duration", `has to be more than 0 seconds, not ${show(duration)}`);
    if (!isRecord(bones)) return report("bones", "has to be an object");
    const known = new Set(skeleton.bones.map(({ id }) => id));
    for (const [bone, channels] of Object.entries(bones)) {
      const at = `bones.${bone}`;
      if (!known.has(bone)) report(at, noBone(bone, known));
      if (!isRecord(channels)) {
        report(at, "has to be an object");
        continue;
      }
      for (const [channel, keys] of Object.entries(channels)) checkKeys(`${at}.${channel}`, channel, keys);
    }

    function checkKeys(at: string, channel: string, keys: unknown): void {
      if (!CHANNELS.includes(channel)) return report(at, `is not one of ${CHANNELS.join(", ")}`);
      if (!Array.isArray(keys) || keys.length === 0) return report(at, "there has to be at least one key");
      let before = -Infinity;
      keys.forEach((key: unknown, i) => {
        if (!(Array.isArray(key) && key.length === 2 && key.every(isNumber))) {
          return report(`${at}[${i}]`, `has to be a time and a value, not ${show(key)}`);
        }
        const [time, value] = key as [number, number];
        if (time < 0 || time > duration) report(`${at}[${i}]`, `the time ${time} is not between 0 and ${duration}`);
        else if (time <= before) report(`${at}[${i}]`, `the time ${time} does not come after ${before}`);
        if (channel.startsWith("scale") && value <= 0) report(`${at}[${i}]`, `a scale has to be more than 0, not ${value}`);
        before = time;
      });
    }
  });
}

/**
 * Check an animation. It fits every skeleton that has bones of these names.
 * Throws an error that lists everything {@link clipProblems} finds.
 *
 * @param file - Where the source comes from, for the messages.
 *
 * @example
 * const wave = compileClip({
 *   id: "wave", duration: 0.8, loop: true,
 *   bones: { arm: { rotation: [[0, -1], [0.4, -1.6], [0.8, -1]] } },
 * }, guard);
 */
export function compileClip(source: ClipSource, skeleton: Skeleton, file?: string): Clip {
  refuse("clip", source.id, file, clipProblems(source, skeleton));
  return { ...source, loop: source.loop ?? false };
}
