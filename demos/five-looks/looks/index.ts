/** The looks, in the order of their buttons. */
import type { Look } from "../look.ts";
import { clay } from "./clay.ts";
import { ink } from "./ink.ts";
import { paper } from "./paper.ts";
import { pixels } from "./pixels.ts";
import { tube } from "./tube.ts";

export const LOOKS: readonly Look[] = [ink, tube, pixels, clay, paper];
