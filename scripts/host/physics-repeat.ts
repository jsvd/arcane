// The same pile of boxes, simulated from scratch twice in one isolate. Read by scripts/audit-host.mjs.
import {
  createBody, createPhysicsWorld, destroyPhysicsWorld, getAllBodyStates, stepPhysics,
} from "../../runtime/physics/index.ts";

function pile(): string[] {
  createPhysicsWorld({ gravityY: 400 });
  createBody({ type: "static", shape: { type: "aabb", halfW: 400, halfH: 10 }, x: 0, y: 300 });
  for (let i = 0; i < 60; i++) {
    const shape = i % 2 ? { type: "circle", radius: 9 } as const : { type: "aabb", halfW: 9, halfH: 9 } as const;
    createBody({ type: "dynamic", shape, x: (i % 6) * 17 - 50, y: 280 - Math.floor(i / 6) * 20 });
  }
  const ticks: string[] = [];
  for (let i = 0; i < 300; i++) {
    stepPhysics(1 / 60);
    ticks.push(JSON.stringify(getAllBodyStates()));
  }
  destroyPhysicsWorld();
  return ticks;
}

(globalThis as any).__firstDifference = () => {
  const [first, second] = [pile(), pile()];
  return first.findIndex((state, tick) => state !== second[tick]);
};
