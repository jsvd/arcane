import type { Rng } from "../../runtime/state/index.ts";

const SAFE_DISTANCE = 150;
const ATTEMPTS = 100;

/** A random point away from the ship. A small field may have no such point. */
export function asteroidSpawnPosition(
  rng: Pick<Rng, "float">,
  fieldW: number,
  fieldH: number,
  shipX: number,
  shipY: number,
): { x: number; y: number } {
  for (let i = 0; i < ATTEMPTS; i++) {
    const x = rng.float() * fieldW;
    const y = rng.float() * fieldH;
    if (Math.sqrt((x - shipX) ** 2 + (y - shipY) ** 2) >= SAFE_DISTANCE) return { x, y };
  }
  // The field wraps, so half a field away on each axis is as far as it gets.
  return {
    x: shipX < fieldW / 2 ? shipX + fieldW / 2 : shipX - fieldW / 2,
    y: shipY < fieldH / 2 ? shipY + fieldH / 2 : shipY - fieldH / 2,
  };
}
