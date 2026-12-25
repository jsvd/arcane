/** What the cat walks on. It changes the sound of its paws for the player, and nothing for a guard: he hears a step as far on wood as on stone. */
import { DOG, T } from "./config.ts";
import { onCushion } from "./cat.ts";
import type { Level, Point } from "./level.ts";
import type { Look } from "./levels/types.ts";
import { middleOf } from "./level.ts";
import { distance } from "./state.ts";

export type Ground = "stone" | "wood" | "soft" | "glass";
const TOPS: Readonly<Record<Look, Ground>> = { stand: "stone", stone: "stone", bench: "soft", stool: "soft", case: "glass", shelf: "wood", plant: "soft", lamp: "wood" };

/** The floor is stone. A bench and a stool have velvet, and a bed is a bed. */
export function groundAt(level: Level, cat: Point & { readonly z: number }): Ground {
  if (cat.z <= 0) {
    const blanket = level.data.dogs.some(({ at }) => distance(cat, middleOf(at)) < DOG.touch + 0.1 * T);
    return blanket || onCushion(level, cat) ? "soft" : "stone";
  }
  const on = Object.values(level.things).find(({ solid: { top, area } }) => Math.abs(top - cat.z) < 1 && cat.x >= area.x0 && cat.x <= area.x1 && cat.y >= area.y0 && cat.y <= area.y1);
  return on ? TOPS[on.look] : "wood";
}
