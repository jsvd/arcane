import { T } from "../config.ts";
import type { LevelData } from "./types.ts";

/** A warm pool of light on the floor. It shows the player where to go, and is only a picture: it hides or shows nobody. */
export type Lamp = Readonly<{ x: number; y: number; radius: number; what: "vase" | "cushion" }>;

/** One over every vase and one over the cushion. The painted room and the figures in it take the light from here. */
export function lampsOf({ vases, things, cushion: [column, row] }: LevelData): readonly Lamp[] {
  return [
    ...vases.map(({ on }): Lamp => {
      const { at: [x, y], size: [w, d] } = things.find(({ id }) => id === on)!;
      return { x: (x + w / 2) * T, y: (y + d / 2) * T, radius: 1.35 * T, what: "vase" };
    }),
    { x: (column + 0.5) * T, y: (row + 0.5) * T, radius: 0.95 * T, what: "cushion" },
  ];
}
