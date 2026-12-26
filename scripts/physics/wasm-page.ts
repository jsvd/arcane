/** Times the solver in a browser. `study.mjs wasm` puts it on a page and calls it. */
import { onFrame } from "../../runtime/rendering/index.ts";
import { timeSolver } from "./wasm.ts";
import type { ways } from "./wasm.ts";

declare const fetch: (path: string) => Promise<{ text(): Promise<string>; arrayBuffer(): Promise<ArrayBuffer> }>;
declare const performance: { now(): number };

(globalThis as any).__time = async (way: (typeof ways)[number], bodies: number, ticks: number): Promise<number[]> => {
  const bytes = new Uint8Array(await (await fetch("/solver/solver.wasm")).arrayBuffer());
  const script = await (await fetch(`/solver/${bodies}.script`)).text();
  return timeSolver(way, bytes, script, bodies, ticks, () => performance.now());
};
// A build wants a game
onFrame(() => {});
