/** The stones of the floors: a height map of one texel per unit, the normals made from it, and rays inside it. */

export const RELIEF_SIZE = 64;
/** Depth of the joints. The top of a stone is at 0. */
export const RELIEF_DEPTH = 4;
const MASK = RELIEF_SIZE - 1;

/** Stones of 32 by 16 with round edges, every second row moved by half a stone. */
function stoneHeight(u: number, v: number): number {
  const row = v >> 4;
  const [x, y] = [(u + row % 2 * 16) % 32, v % 16];
  const edge = Math.min(x + 0.5, 31.5 - x, y + 0.5, 15.5 - y);
  const bump = 0.35 * Math.sin(u * 2 * Math.PI / 16) * Math.sin(v * 2 * Math.PI / 8 + row);
  const round = Math.min(1, Math.max(0, (edge - 1) / 3));
  return Math.min(0, -RELIEF_DEPTH * (1 - round) ** 2 + round * (bump - 0.35));
}

export const heights = Float32Array.from({ length: RELIEF_SIZE ** 2 }, (_, i) => stoneHeight(i & MASK, i >> 6));
const heightAt = (u: number, v: number) => heights[(v & MASK) << 6 | u & MASK];

/** Unit normals, three numbers for each texel, in the axes of the floor. */
export const normals = new Float32Array(RELIEF_SIZE ** 2 * 3);
for (let v = 0; v < RELIEF_SIZE; v++) {
  for (let u = 0; u < RELIEF_SIZE; u++) {
    const [x, y] = [(heightAt(u - 1, v) - heightAt(u + 1, v)) / 2, (heightAt(u, v - 1) - heightAt(u, v + 1)) / 2];
    const length = Math.hypot(x, y, 1);
    normals.set([x / length, y / length, 1 / length], (v << 6 | u) * 3);
  }
}

/**
 * Whether a point on the stones sees a light in this direction past the stones around it. `reads` is how many
 * heights are looked up on the way to the top of the stones, or 0 for one every quarter of a unit.
 */
export function reliefLit(x: number, y: number, dx: number, dy: number, dz: number, reads: number): boolean {
  if (dz <= 0) return false;
  const from = heightAt(Math.floor(x), Math.floor(y));
  const across = Math.hypot(dx, dy);
  if (from >= 0 || across === 0) return true;
  const length = -from * across / dz;
  const count = reads || Math.ceil(length * 4);
  for (let i = 1; i <= count; i++) {
    const s = length * i / (count + 1);
    const height = heightAt(Math.floor(x + dx / across * s), Math.floor(y + dy / across * s));
    // A tenth of a unit keeps a stone from shading itself, as heights come in whole texels.
    if (height > from + s * dz / across + 0.1) return false;
  }
  return true;
}
