// Node 24. Compare a character that was split from one flattened picture with the layers that were drawn by hand (#105).
// node scripts/layers/evaluate.mjs [folder]    print the tables. With a folder, write the pictures of the report there
//
// The rule, written before the courier was measured. The splitter is worth using only if, after corrections by hand:
//   1. at rest no pixel differs from the flattened picture by more than 8 of 255,
//   2. in the pose that reveals the arm there is no gap and no pixel where the wrong layer is in front,
//   3. there under 5% of the visible pixels are wrong,
//   4. no tracked point is more than 2 pixels from its place,
//   5. a person who looks at the crops finds nothing broken. The script cannot check this one.
// The second edit is cheaper only if, for both revisions, it needs fewer things made by hand than the same edit in the
// hand-layered character: files drawn, marks set and pixels corrected. The corrected arm must keep every byte.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createImage, crop, paste, pixel } from "../../runtime/assets/image.ts";
import { decodePng, encodePng } from "../../runtime/assets/png.mjs";
import { compileMesh, compileSkeleton, deformMesh, placeBones } from "../../runtime/rig/index.ts";
import { buildCharacter, courierFolder } from "./build.mjs";
import { bindMesh, meshFromAlpha } from "./meshes.ts";
import { paintMesh, stack } from "./painter.ts";
import { splitLayers } from "./split.ts";

export const RULE = { rest: 8, wrong: 0.05, drift: 2 };
/** A pixel is wrong if it differs by more than this over a dark or a light background, in any channel. */
const VISIBLE_DIFFERENCE = 32;
/** A layer covers a pixel from this alpha, and a gap is a loss of more than this. */
const [COVERS, GAP] = [128, 64];
/** How far from the edge of a layer a wrong pixel counts as fringe. */
const EDGE = 2;
export const BACKGROUNDS = { dark: [24, 26, 36], light: [236, 236, 228] };

const read = (path) => readFileSync(join(courierFolder, path));
const image = (path) => decodePng(read(path));
const json = (path) => JSON.parse(read(path));
export const ORDER = ["legs", "torso", "arm", "cloak", "head"];
export const poses = json("poses.json");
export const rigs = { hand: json("hand/rig.json"), candidate: json("rig.json") };
export const flats = { first: image("flat/first.png"), striped: image("flat/striped.png"), cut: image("flat/cut.png") };
const handLayers = Object.fromEntries([...ORDER, "cloak-striped", "cloak-cut"].map((id) => [id, image(`hand/${id}.png`)]));
export const reference = Object.fromEntries(Object.entries({ first: "cloak", striped: "cloak-striped", cut: "cloak-cut" })
  .map(([revision, cloak]) => [revision, ORDER.map((id) => ({ id, image: handLayers[id === "cloak" ? cloak : id] }))]));
export const named = (images) => images.map((one, i) => ({ id: ORDER[i], image: one }));

/** Room at the right for the arm, which reaches over the edge of the frame. */
const MARGIN = 16;
const wider = (one) => {
  const result = createImage(one.width + MARGIN, one.height);
  paste(result, one, 0, 0);
  return result;
};

/** Every layer of a character in a pose, each in a picture of its own, from back to front. */
export function show(layers, rig, pose) {
  const skeleton = compileSkeleton(rig.skeleton);
  const bones = placeBones(skeleton, poses[pose]);
  return layers.map((layer) => {
    const mesh = compileMesh(bindMesh(meshFromAlpha(layer), rig, skeleton), { skeleton });
    // The texture has the margin too, so its UVs shrink
    const uvs = mesh.uvs.map((value, i) => (i % 2 ? value : (value * layer.image.width) / (layer.image.width + MARGIN)));
    return paintMesh(wider(layer.image), { ...mesh, uvs }, deformMesh(mesh, bones));
  });
}

/** Points of the picture at rest that belong to a layer, and how far a rig puts each from where the hand-made one does. */
const TRACKED = { hand: ["arm", 70, 101], elbow: ["arm", 70, 80], head: ["head", 50, 28], "hem left": ["cloak", 22, 78], "hem right": ["cloak", 79, 78] };
export function drift(rig, pose) {
  const place = (from, id, x, y) => {
    const skeleton = compileSkeleton(from.skeleton);
    const dot = { id, positions: [[x, y], [x + 1, y], [x, y + 1]], uvs: [[0, 0], [0, 0], [0, 0]], triangles: [[0, 1, 2]] };
    return deformMesh(compileMesh(bindMesh(dot, from, skeleton), { skeleton }), placeBones(skeleton, poses[pose]));
  };
  return Object.fromEntries(Object.entries(TRACKED).map(([name, [id, x, y]]) => {
    const [mine, theirs] = [rig, rigs.hand].map((one) => place(one, id, x, y));
    return [name, Math.hypot(mine[0] - theirs[0], mine[1] - theirs[1])];
  }));
}

const over = ([r, g, b, a], background) => [r, g, b].map((value, i) => (value * a + background[i] * (255 - a)) / 255);
const apart = (a, b) => Math.max(...Object.values(BACKGROUNDS).flatMap((background) => {
  const [one, other] = [over(a, background), over(b, background)];
  return one.map((value, i) => Math.abs(value - other[i]));
}));

/** Compare two characters in the same pose. Both are lists of pictures from back to front. All counts are pixels. */
export function compare(made, drawn) {
  const { width, height } = drawn[0];
  const [mine, theirs] = [stack(made), stack(drawn)];
  const covers = (list, i, x, y) => pixel(list[i], x, y)[3] >= COVERS;
  const top = (list, x, y) => list.findLastIndex((_, i) => covers(list, i, x, y));
  const isEdge = (x, y) => {
    const here = top(drawn, x, y);
    for (let dy = -EDGE; dy <= EDGE; dy++) for (let dx = -EDGE; dx <= EDGE; dx++) if (top(drawn, x + dx, y + dy) !== here) return true;
    return false;
  };
  const counts = { visible: 0, wrong: 0, gaps: 0, extra: 0, fringe: 0, inside: 0, order: 0 };
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const [a, b] = [pixel(mine, x, y), pixel(theirs, x, y)];
      if (b[3] > 0) counts.visible++;
      const [front, right] = [top(made, x, y), top(drawn, x, y)];
      // Both have both layers here, and another one is in front
      if (front !== right && front >= 0 && right >= 0 && covers(made, right, x, y) && covers(drawn, front, x, y)) counts.order++;
      if (apart(a, b) <= VISIBLE_DIFFERENCE) continue;
      counts.wrong++;
      if (b[3] - a[3] > GAP) counts.gaps++;
      else if (a[3] - b[3] > GAP) counts.extra++;
      else if (isEdge(x, y)) counts.fringe++;
      else counts.inside++;
    }
  }
  return counts;
}

/** How many pixels at rest differ from the flattened picture by more than the rule allows. */
export function restErrors(layers, rig, flat) {
  const shown = stack(show(layers, rig, "rest"));
  let count = 0;
  for (let y = 0; y < flat.height; y++) for (let x = 0; x < flat.width; x++) if (apart(pixel(shown, x, y), pixel(flat, x, y)) > RULE.rest) count++;
  return count;
}

export function measure(revision, layers, rig = rigs.candidate) {
  const reach = compare(show(layers, rig, "reach"), show(reference[revision], rigs.hand, "reach"));
  const drifts = drift(rig, "reach");
  const rest = restErrors(layers, rig, flats[revision]);
  const farthest = Math.max(...Object.values(drifts));
  const reasons = [
    rest > 0 && `${rest} pixels differ at rest`, reach.gaps > 0 && `${reach.gaps} pixels of gaps`, reach.order > 0 && `${reach.order} pixels in the wrong order`,
    reach.wrong >= RULE.wrong * reach.visible && `${((reach.wrong / reach.visible) * 100).toFixed(1)}% wrong`, farthest > RULE.drift && `${farthest.toFixed(1)} pixels of drift`,
  ].filter(Boolean);
  return { rest, ...reach, drift: farthest, drifts, reasons };
}
