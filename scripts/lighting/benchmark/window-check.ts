/** A small picture with known proportions in a native window, for check-benchmark.mjs. It prints milliseconds. */
import { onFrame } from "../../../runtime/rendering/index.ts";
import { median, timeOne } from "./measure.ts";
import type { Light } from "./scene.ts";
import { createWindowMeter } from "./window-meter.ts";

const meter = createWindowMeter({ width: 240, height: 135 });
let sleeping = false;
onFrame(() => {
  for (const start = Date.now(); sleeping && Date.now() - start < 15;);
  meter.frame();
});

async function check(): Promise<void> {
  const [without, once, twice] = [0, 32, 64].map((boxes): Light => ({ kind: "rays", lamps: 2, boxes }));
  const work = { without: [without, 4], once: [once, 1], twice: [twice, 1], sleeping: [once, 1] } as const;
  const lists: Record<string, number[]> = { without: [], once: [], twice: [], sleeping: [] };
  for (let round = 0; round < 15; round++) {
    for (const [name, [light, copies]] of Object.entries(work)) {
      sleeping = name === "sleeping";
      lists[name].push(await timeOne(meter, { size: 0, light }, copies));
    }
  }
  // Within a round, because the renderer may share the processor with other programs
  const added = (name: string, round: number) => lists[name][round] - lists.without[round];
  const ratio = (name: string) => median(lists.once.map((_, round) => added(name, round) / added("once", round)));
  console.log(`window-check: ${JSON.stringify({ lists, twice: ratio("twice"), sleeping: ratio("sleeping") })}`);
}
void check();
