import { complete } from "./complete.ts";
import { firstVase } from "./first-vase.ts";
import { lightsOut } from "./lights-out.ts";
import { shelves } from "./shelves.ts";
import { sleepingDog } from "./sleeping-dog.ts";
import { twoGuards } from "./two-guards.ts";
import type { LevelData } from "./types.ts";

/**
 * All levels in the order they are played. A new level is a file beside this one and a line here, see README.md.
 * The order comes from numbers: `tools/measure.ts` lets scripted players loose in them.
 */
export const LEVEL_DATA: readonly LevelData[] = [firstVase, shelves, lightsOut, twoGuards, sleepingDog].map(complete);
