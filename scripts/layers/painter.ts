/** Draw meshes without a window or a GPU, for measurements. One pixel of a layer is one pixel of the result at rest. */
import { createImage, pixel } from "../../runtime/assets/image.ts";
import type { Image } from "../../runtime/assets/image.ts";
import type { MeshGeometry } from "../../runtime/rig/index.ts";

/** Premultiplied color between four pixels, as a GPU samples a texture with linear filtering. */
function sample(image: Image, x: number, y: number): [number, number, number, number] {
  const [left, top] = [Math.floor(x - 0.5), Math.floor(y - 0.5)];
  const [fx, fy] = [x - 0.5 - left, y - 0.5 - top];
  const sum: [number, number, number, number] = [0, 0, 0, 0];
  for (const [dx, dy, weight] of [[0, 0, (1 - fx) * (1 - fy)], [1, 0, fx * (1 - fy)], [0, 1, (1 - fx) * fy], [1, 1, fx * fy]]) {
    if (weight === 0) continue;
    const [r, g, b, a] = pixel(image, left + dx, top + dy);
    sum[0] += (r * a * weight) / 255;
    sum[1] += (g * a * weight) / 255;
    sum[2] += (b * a * weight) / 255;
    sum[3] += a * weight;
  }
  return sum;
}

/** Draw one mesh with its texture into a new image. A pixel that two triangles share is drawn once. */
export function paintMesh(texture: Image, { positions, uvs, indices }: MeshGeometry, vertices: Float32Array = positions): Image {
  const result = createImage(texture.width, texture.height);
  const done = new Uint8Array(result.width * result.height);
  for (let first = 0; first < indices.length; first += 3) {
    const corners = [0, 1, 2].map((i) => indices[first + i]);
    const [[ax, ay], [bx, by], [cx, cy]] = corners.map((v) => [vertices[v * 2], vertices[v * 2 + 1]]);
    const area = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
    if (area === 0) continue;
    const range = (values: number[], size: number) => [Math.max(0, Math.floor(Math.min(...values))), Math.min(size, Math.ceil(Math.max(...values)) + 1)];
    const [[left, right], [top, bottom]] = [range([ax, bx, cx], result.width), range([ay, by, cy], result.height)];
    for (let y = top; y < bottom; y++) {
      for (let x = left; x < right; x++) {
        const [px, py] = [x + 0.5, y + 0.5];
        const b = ((px - ax) * (cy - ay) - (py - ay) * (cx - ax)) / area;
        const c = ((bx - ax) * (py - ay) - (by - ay) * (px - ax)) / area;
        const a = 1 - b - c;
        if (Math.min(a, b, c) < -1e-6 || done[y * result.width + x]) continue;
        done[y * result.width + x] = 1;
        const at = (which: 0 | 1) => a * uvs[corners[0] * 2 + which] + b * uvs[corners[1] * 2 + which] + c * uvs[corners[2] * 2 + which];
        const [red, green, blue, alpha] = sample(texture, at(0) * texture.width, at(1) * texture.height);
        if (alpha < 0.5) continue;
        result.data.set([red, green, blue].map((value) => Math.min(255, Math.round((value * 255) / alpha))).concat(Math.round(alpha)), (y * result.width + x) * 4);
      }
    }
  }
  return result;
}

/** Put pictures of the same size on top of each other, the first at the back. */
export function stack(images: readonly Image[]): Image {
  const result = createImage(images[0].width, images[0].height);
  for (const { data } of images) {
    for (let at = 0; at < data.length; at += 4) {
      const [a, b] = [data[at + 3] / 255, result.data[at + 3] / 255];
      const total = a + b * (1 - a);
      if (a === 0) continue;
      for (let i = 0; i < 3; i++) result.data[at + i] = Math.round((data[at + i] * a + result.data[at + i] * b * (1 - a)) / total);
      result.data[at + 3] = Math.round(total * 255);
    }
  }
  return result;
}
