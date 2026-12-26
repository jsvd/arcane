import type { pinball, PinballState } from "../../demos/pinball/pinball.ts";
import type { ActionOf, World } from "../../runtime/sim/index.ts";

export const LAST = 600;

/** Pull the spring for most of a second, and beat with both flippers in turn. */
export function play({ tick, state: { phase } }: World<PinballState>): ActionOf<typeof pinball>[] {
  if (phase === "over") return [];
  return [
    { type: "flip", side: tick % 40 < 20 ? "left" : "right" } as const,
    ...(phase === "ready" && tick % 60 < 50 ? [{ type: "pull" } as const] : []),
  ];
}
