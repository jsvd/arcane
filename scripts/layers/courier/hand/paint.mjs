// Node 24. The hand-layered reference for #105. An agent placed every shape below by hand, layer by layer, and drew the
// parts that other layers hide as well. node scripts/layers/courier/hand/paint.mjs writes the pictures again.
//
// The candidate never sees this folder. It gets the flattened pictures in ../flat, which are these layers on top of each other.
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createImage } from "../../../../runtime/assets/image.ts";
import { encodePng } from "../../../../runtime/assets/png.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const [WIDTH, HEIGHT] = [112, 128];
const INK = [36, 28, 44];
const LINE = 1.8;

// Distance to the edge of a shape, below 0 inside
const limb = (ax, ay, ra, bx, by, rb) => (x, y) => {
  const [dx, dy] = [bx - ax, by - ay];
  const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy)));
  return Math.sqrt((x - ax - dx * t) ** 2 + (y - ay - dy * t) ** 2) - ra - (rb - ra) * t;
};
const disc = (cx, cy, r) => (x, y) => Math.sqrt((x - cx) ** 2 + (y - cy) ** 2) - r;
const polygon = (...points) => (x, y) => {
  let [nearest, inside] = [Infinity, false];
  points.forEach(([ax, ay], i) => {
    const [bx, by] = points[(i + 1) % points.length];
    nearest = Math.min(nearest, limb(ax, ay, 0, bx, by, 0)(x, y));
    if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) inside = !inside;
  });
  return inside ? -nearest : nearest;
};
const join2 = (a, b) => (x, y) => Math.min(a(x, y), b(x, y));
const only = (a, b) => (x, y) => Math.max(a(x, y), b(x, y));
const below = (at) => (_, y) => at - y;
const above = (at) => (_, y) => y - at;

const share = (value) => Math.max(0, Math.min(1, value));
/** Paint a shape with soft edges and an ink line inside its edge, lighter towards the upper left. `color` may be a function. */
function fill(image, shape, color, line = LINE) {
  for (let y = 0; y < HEIGHT; y++) {
    for (let x = 0; x < WIDTH; x++) {
      const [px, py] = [x + 0.5, y + 0.5];
      const distance = shape(px, py);
      const alpha = share(0.5 - distance);
      if (alpha === 0) continue;
      const light = 0.9 + 0.05 * (shape(px - 2, py - 1.5) - distance);
      const ink = line === 0 ? 0 : share(distance + line + 0.5);
      const base = typeof color === "function" ? color(px, py) : color;
      const rgb = base.map((value, i) => Math.min(255, value * light) * (1 - ink) + INK[i] * ink);
      const at = (y * WIDTH + x) * 4;
      const under = image.data[at + 3] / 255;
      const total = alpha + under * (1 - alpha);
      rgb.forEach((value, i) => { image.data[at + i] = Math.round((value * alpha + image.data[at + i] * under * (1 - alpha)) / total); });
      image.data[at + 3] = Math.round(total * 255);
    }
  }
}

const [SKIN, HAIR, TUNIC, LEATHER, LINEN, WOOL, BOOT, RED, GOLD, CREAM] = [
  [238, 192, 152], [122, 72, 44], [206, 158, 74], [110, 70, 50], [206, 214, 196], [70, 88, 132], [92, 62, 56], [176, 52, 60], [232, 190, 92], [236, 222, 190],
];

const paintings = {
  legs(image) {
    for (const [hip, foot] of [[43, 40], [57, 60]]) {
      fill(image, limb(hip, 88, 8, foot, 112, 6), WOOL);
      fill(image, limb(foot, 106, 7, foot, 116, 6.5), BOOT);
      fill(image, only(limb(foot, 118, 7, foot + (foot < 50 ? -4 : 4), 118, 6), above(122)), BOOT);
    }
  },
  torso(image) {
    fill(image, join2(limb(50, 63, 17, 50, 86, 15), polygon([35, 84], [65, 84], [69, 99], [31, 99])), TUNIC);
    fill(image, polygon([34, 81], [66, 81], [66.5, 88], [33.5, 88]), LEATHER);
    fill(image, polygon([46, 80], [54, 80], [54, 89], [46, 89]), GOLD);
  },
  arm(image) {
    fill(image, disc(70, 101, 6), SKIN);
    fill(image, limb(66, 58, 8.5, 70, 80, 7), LINEN);
    fill(image, limb(70, 80, 7, 70, 92, 6), LINEN);
    fill(image, only(limb(66, 58, 6.6, 70, 80, 5.2), below(70)), LINEN, 0); // No line across the elbow
    fill(image, polygon([63, 90], [77, 90], [76.5, 96], [63.5, 96]), LEATHER);
  },
  cloak: (image) => cloak(image, POINTS.long, () => RED),
  "cloak-striped": (image) => cloak(image, POINTS.long, (x, y) => ((((x + y * 0.6) % 14) + 14) % 14 < 6 ? CREAM : [52, 104, 110])),
  "cloak-cut": (image) => cloak(image, POINTS.cut, () => RED),
  head(image) {
    fill(image, polygon([44, 38], [56, 38], [57, 50], [43, 50]), SKIN);
    fill(image, limb(50, 24, 15.5, 50, 30, 14), SKIN);
    fill(image, only(limb(50, 22, 17.5, 50, 25, 17), polygon([28, 0], [72, 0], [72, 30], [62, 22], [52, 19], [42, 23], [36, 32], [28, 34])), HAIR);
    for (const x of [44, 56]) fill(image, limb(x, 29, 1.8, x, 31, 1.8), INK, 0);
    fill(image, limb(47, 38, 0.9, 53, 37.5, 0.9), INK, 0);
  },
};
const POINTS = {
  long: [[40, 45], [60, 45], [72, 51], [77, 62], [81, 79], [66, 83], [50, 85], [34, 83], [20, 79], [24, 62], [29, 51]],
  // Short over the arm, with a tail on the other side
  cut: [[40, 45], [60, 45], [72, 51], [76, 60], [62, 68], [48, 80], [36, 96], [22, 104], [16, 98], [22, 64], [29, 51]],
};
/** A cloak with a golden hem along its lower points. */
function cloak(image, points, color) {
  const shape = polygon(...points);
  const hem = points.slice(4, -2);
  const nearHem = (x, y) => Math.min(...hem.slice(1).map(([bx, by], i) => limb(...hem[i], 0, bx, by, 0)(x, y)));
  fill(image, shape, (x, y) => (nearHem(x, y) < 5 ? GOLD : color(x, y)));
}

/** From back to front. */
export const ORDER = ["legs", "torso", "arm", "cloak", "head"];
export const REVISIONS = { first: "cloak", striped: "cloak-striped", cut: "cloak-cut" };

/** Put `image` over `target`. */
function over(target, image) {
  for (let at = 0; at < target.data.length; at += 4) {
    const [a, b] = [image.data[at + 3] / 255, target.data[at + 3] / 255];
    const total = a + b * (1 - a);
    if (total === 0) continue;
    for (let i = 0; i < 3; i++) target.data[at + i] = Math.round((image.data[at + i] * a + target.data[at + i] * b * (1 - a)) / total);
    target.data[at + 3] = Math.round(total * 255);
  }
}

if (import.meta.main) {
  const layers = Object.fromEntries(Object.entries(paintings).map(([name, paint]) => {
    const image = createImage(WIDTH, HEIGHT);
    paint(image);
    writeFileSync(join(here, `${name}.png`), encodePng(image));
    return [name, image];
  }));
  mkdirSync(join(here, "../flat"), { recursive: true });
  for (const [revision, garment] of Object.entries(REVISIONS)) {
    const flat = createImage(WIDTH, HEIGHT);
    for (const name of ORDER) over(flat, layers[name === "cloak" ? garment : name]);
    writeFileSync(join(here, `../flat/${revision}.png`), encodePng(flat));
  }
}
