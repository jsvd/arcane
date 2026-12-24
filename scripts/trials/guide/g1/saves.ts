import type { Encounter } from "./encounter.ts";

/** A save from before there were modules gets full armor and one antidote. */
export const addModules = (old: Omit<Encounter, "armor" | "poison">): Encounter =>
  ({ ...old, armor: { points: 4 }, poison: { turns: 0, antidotes: 1 } });
