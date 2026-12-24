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
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openWorkspace } from "../../runtime/assets/build.mjs";
import { createImage, crop, paste, pixel } from "../../runtime/assets/image.ts";
import { decodePng, encodePng } from "../../runtime/assets/png.mjs";
import { compileMesh, compileSkeleton, deformMesh, placeBones } from "../../runtime/rig/index.ts";
import { buildCharacter, courierFolder } from "./build.mjs";
import { applyVertexPose, bindMesh, buildMeshes, meshFromAlpha, vertexPose } from "./meshes.ts";
import { paintMesh, stack } from "./painter.ts";
import { revise } from "./revise.mjs";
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

/**
 * Compare two characters in the same pose. Both are lists of pictures from back to front. All counts are pixels.
 * `order` counts where both are visible and another layer is in front.
 */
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
      if (front !== right && front >= 0 && right >= 0) counts.order++;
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
  const restOrder = compare(show(layers, rig, "rest"), show(reference[revision], rigs.hand, "rest")).order;
  const farthest = Math.max(...Object.values(drifts));
  const reasons = [
    rest > 0 && `${rest} pixels differ at rest`, reach.gaps > 0 && `${reach.gaps} pixels of gaps`, reach.order > 0 && `${reach.order} pixels with the wrong layer in front`,
    reach.wrong >= RULE.wrong * reach.visible && `${((reach.wrong / reach.visible) * 100).toFixed(1)}% wrong`, farthest > RULE.drift && `${farthest.toFixed(1)} pixels of drift`,
  ].filter(Boolean);
  return { rest, restOrder, ...reach, drift: farthest, drifts, reasons };
}

const marks = json("marks.json");
const split = (revision, options = {}) => named(splitLayers(flats[revision], options.marks ?? marks, options));

/** A folder with only the layers that were drawn by hand, built like the courier. It is the workflow without a splitter. */
export function copyHandLayered(folder) {
  const { sources: { layers: source }, ...manifest } = json("courier.assets.json");
  mkdirSync(join(folder, "hand"), { recursive: true });
  for (const id of [...ORDER, "cloak-striped", "cloak-cut"]) cpSync(join(courierFolder, `hand/${id}.png`), join(folder, `hand/${id}.png`));
  writeFileSync(join(folder, "rig.json"), read("hand/rig.json"));
  writeFileSync(join(folder, "courier.assets.json"), `${JSON.stringify({
    ...manifest,
    sources: Object.fromEntries(ORDER.map((id) => [id, { license: source.license, origin: "Painted for Arcane", file: `hand/${id}.png` }])),
    sprites: Object.fromEntries(ORDER.map((id) => [id, { source: id, cells: [0] }])),
  }, null, 2)}\n`);
}
export const reviseHandLayered = (folder, revision) => {
  const path = join(folder, "courier.assets.json");
  writeFileSync(path, readFileSync(path, "utf8").replace("hand/cloak.png", `hand/cloak-${revision}.png`));
};

const inCopy = (work) => {
  const folder = mkdtempSync(join(tmpdir(), "arcane-layers-"));
  try {
    cpSync(courierFolder, folder, { recursive: true });
    return work(folder);
  } finally {
    rmSync(folder, { recursive: true });
  }
};
/** The courier with another cloak, through the build. */
const revised = (revision) => inCopy((folder) => { revise(folder, revision); return buildCharacter(folder).layers; });

/** All characters that are compared. "again" splits a new flattened picture and has no corrections. */
export function candidates() {
  const layers = named(ORDER.map((id) => image(`fixes/${id}.png`)));
  return [
    { name: "hidden parts left empty", revision: "first", layers: split("first", { fill: false }) },
    { name: "split", revision: "first", layers: split("first") },
    { name: "split, corrected", revision: "first", layers },
    { name: "cloak painted over", revision: "striped", layers: revised("striped") },
    { name: "new picture split again", revision: "striped", layers: split("striped") },
    { name: "cloak drawn again", revision: "cut", layers: revised("cut") },
    { name: "new picture split again, old marks", revision: "cut", layers: split("cut") },
    { name: "new picture split again, new marks", revision: "cut", layers: split("cut", { marks: json("revisions/marks-cut.json") }) },
  ];
}

const row = (...cells) => console.log(`| ${cells.join(" | ")} |`);
const differing = (a, b) => {
  let count = 0;
  for (let at = 0; at < a.data.length; at += 4) if ([0, 1, 2, 3].some((i) => a.data[at + i] !== b.data[at + i]) && (a.data[at + 3] || b.data[at + 3])) count++;
  return count;
};

function printErrors(all) {
  row("Revision", "Layers", "Differ at rest", "Wrong", "Share", "Gaps", "Extra", "Fringe", "Inside", "Wrong layer in front", "The same at rest", "Wrong with the joints of the reference");
  row("---", "---", ...Array(10).fill("---:"));
  const verdicts = [];
  for (const { name, revision, layers } of all) {
    const [mine, exact] = [measure(revision, layers), measure(revision, layers, rigs.hand)];
    row(revision, name, mine.rest, mine.wrong, `${((mine.wrong / mine.visible) * 100).toFixed(1)}%`, mine.gaps, mine.extra, mine.fringe, mine.inside, mine.order, mine.restOrder, exact.wrong);
const verdict = ({ reasons }) => reasons.join(", ") || "passes 1 to 4";
    if (/correct|paint|drawn/.test(name)) verdicts.push(`${revision}, ${name}: ${verdict(mine)}\n  with the joints of the reference: ${verdict(exact)}`);
  }
  console.log(`\nWhat fails in points 1 to 4 of the rule:\n${verdicts.join("\n")}`);
  const drifts = drift(rigs.candidate, "reach");
  console.log(`\nDrift in the pose, in pixels: ${Object.entries(drifts).map(([name, value]) => `${name} ${value.toFixed(1)}`).join(", ")}`);
  console.log("\nHand-drawn layers on a rig whose shoulder and elbow are both off to the right by:");
  for (const off of [1, 2, 4]) {
    const rig = structuredClone(rigs.hand);
    rig.skeleton.bones.find(({ id }) => id === "upperArm").x += off;
    const { wrong, visible, gaps } = compare(show(reference.first, rig, "reach"), show(reference.first, rigs.hand, "reach"));
    console.log(`${off} pixels: hand drifts by ${drift(rig, "reach").hand.toFixed(1)}, ${wrong} wrong pixels (${((wrong / visible) * 100).toFixed(1)}%), ${gaps} of them gaps`);
  }
}

function printWork() {
  const raw = split("first");
  const strokes = marks.layers.reduce((sum, layer) => sum + layer.strokes.length, 0);
  const discs = marks.layers.reduce((sum, layer) => sum + (layer.hidden?.length ?? 0), 0);
  console.log(`\nMarks: ${strokes} strokes, ${discs} discs, ${rigs.candidate.skeleton.bones.length} joints. New for the cut cloak: ${
    json("revisions/marks-cut.json").layers.flatMap((layer, i) => layer.strokes.filter((stroke) => !marks.layers[i].strokes.some((old) => JSON.stringify(old) === JSON.stringify(stroke)))).length} strokes`);
  console.log(`Pixels corrected by hand: ${ORDER.map((id, i) => `${id} ${differing(raw[i].image, image(`fixes/${id}.png`))}`).join(", ")}`);
  console.log(`Visible pixels of the hand-drawn layers: ${ORDER.map((id, i) => `${id} ${differing(reference.first[i].image, createImage(112, 128))}`).join(", ")}`);
  console.log(`Pixels of the layers that change when a new picture is split: ${["striped", "cut"].map((revision) => {
    const again = split(revision, revision === "cut" ? { marks: json("revisions/marks-cut.json") } : {});
    return `${revision}: ${ORDER.map((id, i) => `${id} ${differing(raw[i].image, again[i].image)}`).join(", ")}`;
  }).join(". ")}`);
}

function printReuse() {
  const hash = openWorkspace(courierFolder).hash;
  const skeleton = compileSkeleton(rigs.candidate.skeleton);
  const bones = placeBones(skeleton, poses.reach);
  const before = buildMeshes(named(ORDER.map((id) => image(`fixes/${id}.png`))), rigs.candidate, hash).file;
  console.log();
  row("Revision of the cloak", "Meshes made again", "Vertices of the cloak", "Moves of single vertices", "Vertices at the same place that move in another way");
  row("---", "---", "---:", "---", "---:");
  for (const revision of ["striped", "cut"]) {
    const { file, changed } = buildMeshes(revised(revision), rigs.candidate, hash, before);
    const [old, now] = [before, file].map(({ layers: { cloak } }) => ({ cloak, moved: deformMesh(compileMesh(cloak.mesh, { skeleton }), bones) }));
    let stored = "still fit";
    try {
      applyVertexPose(now.cloak, vertexPose(old.cloak, old.moved));
    } catch (error) {
      stored = `refused: ${error.message}`;
    }
    const places = new Map(old.cloak.mesh.positions.map((at, i) => [at.join(), [old.moved[i * 2], old.moved[i * 2 + 1]].join()]));
    const other = now.cloak.mesh.positions.filter((at, i) => places.has(at.join()) && places.get(at.join()) !== [now.moved[i * 2], now.moved[i * 2 + 1]].join()).length;
    row(revision, changed.join(", ") || "none", `${old.cloak.mesh.positions.length} to ${now.cloak.mesh.positions.length}`, stored, other);
  }
}

/** Scale up over one color, without smoothing. */
function enlarge(one, scale, background) {
  const result = createImage(one.width * scale, one.height * scale);
  for (let y = 0; y < result.height; y++) {
    for (let x = 0; x < result.width; x++) result.data.set([...over(pixel(one, Math.floor(x / scale), Math.floor(y / scale)), background).map(Math.round), 255], (y * result.width + x) * 4);
  }
  return result;
}
function grid(rows) {
  const gap = 4;
  const [w, h] = [rows[0][0].width + gap, rows[0][0].height + gap];
  const result = createImage(rows[0].length * w - gap, rows.length * h - gap);
  rows.forEach((cells, y) => cells.forEach((cell, x) => paste(result, cell, x * w, y * h)));
  return result;
}
const CROP = { x: 40, y: 44, w: 80, h: 64 };

function writePictures(folder, all) {
  mkdirSync(folder, { recursive: true });
  const write = (name, picture) => writeFileSync(join(folder, name), encodePng(picture));
  const by = (revision, name) => all.find((one) => one.revision === revision && one.name === name).layers;
  const shown = (layers, rig, pose) => stack(show(layers, rig, pose));
  const drawn = (revision, pose) => shown(reference[revision], rigs.hand, pose);
  const mine = (revision, name, pose) => shown(by(revision, name), rigs.candidate, pose);

  // Reference above, corrected split below: five layers
  write("layers.png", grid([reference.first, by("first", "split"), by("first", "split, corrected")].map((list) => list.map((layer) => enlarge(layer.image, 2, [120, 160, 150])))));
  const columns = [(pose) => drawn("first", pose), ...["hidden parts left empty", "split", "split, corrected"].map((name) => (pose) => mine("first", name, pose))];
  write("crops.png", grid(["rest", "reach"].flatMap((pose) => Object.values(BACKGROUNDS).map((background) => columns.map((make) => enlarge(crop(make(pose), CROP), 4, background))))));
  const again = { striped: "new picture split again", cut: "new picture split again, new marks" };
  const layer = { striped: "cloak painted over", cut: "cloak drawn again" };
  write("revisions.png", grid(["striped", "cut"].flatMap((revision) => ["dark", "light"].map((tone) => [
    ...["rest", "reach"].flatMap((pose) => [drawn(revision, pose), mine(revision, layer[revision], pose), mine(revision, again[revision], pose)]),
  ].map((one) => enlarge(crop(one, CROP), 3, BACKGROUNDS[tone]))))));
}

if (import.meta.main) {
  const all = candidates();
  printErrors(all);
  printWork();
  printReuse();
  if (process.argv[2]) writePictures(process.argv[2], all);
}
