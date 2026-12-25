/** The ways of src/pilot.ts as keys, with a picture at chosen ticks. For tools/look.ts. */
import { playRun } from "../src/evidence.ts";
import * as pilot from "../src/pilot.ts";

/** A picture is taken on a frame of its own, with these keys down. */
export type Item = string | { picture: string; keys: string[] } | { level: string } | { frames: number; keys?: string[] };
type Steps = readonly { frames: number; keys: readonly string[] }[];

/** Plays a way on the rules, and cuts its keys at the ticks where a picture is wanted, such as `robTheShelves-255`. */
export function wayAsKeys(name: string, level: string, ticks: readonly number[]): Item[] {
  const ways = pilot as unknown as Record<string, (pilot: { steps(): Steps }) => void>;
  if (!ways[name]) throw new Error(`There is no way "${name}" in src/pilot.ts. It has ${Object.keys(ways).filter((key) => key !== "createPilot").join(", ")}`);
  let steps: Steps = [];
  playRun((pilot) => { ways[name](pilot); steps = pilot.steps(); }, level);
  const items: Item[] = [{ level }];
  const wanted = [...ticks].sort((a, b) => a - b);
  let at = 0;
  for (const { frames, keys } of steps) {
    for (let left = frames; left > 0;) {
      const stop = wanted[0] !== undefined && wanted[0] <= at + left ? wanted.shift()! : null;
      const now = stop === null ? left : Math.max(1, stop - at);
      const before = stop === null ? now : now - 1;
      if (before > 0) items.push({ frames: before, keys: [...keys] });
      if (stop !== null) items.push({ picture: `${name}-${stop}`, keys: [...keys] });
      at += now;
      left -= now;
    }
  }
  return items;
}
