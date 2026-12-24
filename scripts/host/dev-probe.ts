// Records frame intervals inside a real `arcane dev` window, for scripts/bench-host.mjs.
import "../../demos/roguelike/roguelike-visual.ts";
import { getDeltaTime } from "../../runtime/rendering/index.ts";

const intervals: number[] = [];
const game = (globalThis as any).__frameCallback;
(globalThis as any).__frameCallback = () => {
  game();
  intervals.push(getDeltaTime());
};
(globalThis as any).__arcaneAgent = { getState: () => intervals };
