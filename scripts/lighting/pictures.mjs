// The pictures of docs/audits/lighting-elevation.md. evaluate.mjs calls this.
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { encodePng } from "../../runtime/assets/png.mjs";
import { play, VARIANTS } from "./balcony.ts";
import { shown } from "./measure.ts";
import { toPicture, surfacesOf, WIDTH, HEIGHT } from "./view.ts";

const COLORS = { ground: [150, 138, 126], balcony: [176, 128, 84], "north-wall": [128, 134, 150], "west-wall": [128, 134, 150], "thin-wall": [120, 150, 128], hero: [190, 90, 90] };
const TORCH = [1, 0.86, 0.66];
const SPACE = 6;

/** One picture as it would be on the screen. */
function lit(state, light) {
  const view = surfacesOf(state);
  const pixels = new Uint8Array(WIDTH * HEIGHT * 3);
  view.pixels.forEach((pixel, i) => {
    const color = COLORS[view.boxes.ids[view.owners[i]]];
    for (let c = 0; c < 3; c++) pixels[pixel * 3 + c] = shown(light[pixel] * TORCH[c]) * color[c] / 200;
  });
  const at = toPicture(state.torch.x, state.torch.y, state.torch.z);
  for (let y = -3; y <= 3; y++) {
    for (let x = -3; x <= 3; x++) {
      if (x * x + y * y <= 10) pixels.set([255, 240, 180], (Math.floor(at.y + y) * WIDTH + Math.floor(at.x + x)) * 3);
    }
  }
  return pixels;
}

/** Four times the difference in brightness: red is too bright, blue too dark. */
function difference(state, light, right) {
  const pixels = new Uint8Array(WIDTH * HEIGHT * 3);
  for (const pixel of surfacesOf(state).pixels) {
    const off = 4 * (shown(light[pixel]) - shown(right[pixel]));
    pixels.set([Math.min(255, 24 + Math.max(0, off)), 24, Math.min(255, 24 + Math.max(0, -off))], pixel * 3);
  }
  return pixels;
}

/** Put pictures in rows, each cut to a part and enlarged by a whole number. `bits` drops the lowest ones, which makes the file smaller. */
function sheet(file, rows, { x = 4, y = 0, width = WIDTH - 8, height = HEIGHT, scale = 1, bits = 0xff } = {}) {
  const [w, h] = [width * scale + SPACE, height * scale + SPACE];
  const size = { width: w * rows[0].length - SPACE, height: h * rows.length - SPACE };
  const data = new Uint8Array(size.width * size.height * 4).fill(255);
  rows.forEach((row, j) => row.forEach((picture, i) => {
    for (let py = 0; py < height * scale; py++) {
      for (let px = 0; px < width * scale; px++) {
        const from = ((y + Math.floor(py / scale)) * WIDTH + x + Math.floor(px / scale)) * 3;
        const to = ((j * h + py) * size.width + i * w + px) * 4;
        for (let c = 0; c < 3; c++) data[to + c] = picture[from + c] & bits;
      }
    }
  }));
  writeFileSync(file, encodePng({ ...size, data }));
}

export function drawPictures(folder, { METHODS, loadReference }) {
  const shotsOf = Object.fromEntries(VARIANTS.map((variant) => [variant, play(variant)]));
  /** The light of a method in a frame, after it saw the frames before. */
  const at = (name, variant, frame) => {
    const run = METHODS[name]();
    const shots = shotsOf[variant];
    let result;
    for (let i = name.includes("blend") ? 0 : frame; i <= frame; i++) result = run(surfacesOf(shots[i].state), shots[i].state, shots[i].pan).light;
    return result;
  };
  const columns = ["engine", "engine-gi", "floors", "shadow-rays", "split"];
  const frame = 24;

  sheet(join(folder, "frames.png"), VARIANTS.map((variant) => {
    const { state } = shotsOf[variant][frame];
    return [lit(state, loadReference(shotsOf[variant][frame]).light), ...columns.map((name) => lit(state, at(name, variant, frame)))];
  }));
  sheet(join(folder, "differences.png"), VARIANTS.map((variant) => {
    const shot = shotsOf[variant][frame];
    const right = loadReference(shot).light;
    return [...columns, "one-cascade"].map((name) => difference(shot.state, at(name, variant, frame), right));
  }), { bits: 0xf0 });
  const moments = [0, 12, 16, 22, 27, 32];
  sheet(join(folder, "sequence.png"), [null, "floors", "shadow-rays", "split"].map((name) => moments.map((i) => {
    const shot = shotsOf.opening[i];
    return lit(shot.state, name ? at(name, "opening", i) : loadReference(shot).light);
  })), { bits: 0xfc });

  const start = shotsOf.closed[0];
  const calm = loadReference(start).light;
  sheet(join(folder, "relief.png"), [[...["engine", "normals", "relief", "shadow-rays"].map((name) => at(name, "closed", 0)), calm].map((light) => lit(start.state, light))],
    { x: 100, y: 66, width: 110, height: 56, scale: 3 });

  // Only the bounce, eight times as bright, where the prototype does worst
  const wall = shotsOf.wall[frame];
  const right = loadReference(wall);
  const only = (light) => light.map((value, i) => right.direct[i] > 0 ? 0 : value * 8);
  sheet(join(folder, "failure.png"), [[right.light, ...["shadow-rays", "split-one-height", "split", "one-cascade", "split-finds-torch"].map((name) => at(name, "wall", frame))]
    .map((light) => lit(wall.state, only(light)))]);
}
