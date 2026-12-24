// What a game observes from the same calls in each host. Read by scripts/audit-host.mjs.
import { createBody, createPhysicsWorld, getBodyState, raycast, stepPhysics } from "../../runtime/physics/index.ts";
import { createFileStorage } from "../../runtime/persistence/index.ts";
import {
  createSolidTexture, createTilemap, getCamera, getTile, measureText, screenToWorld, setCamera, setTile,
  onFrame, getDeltaTime,
} from "../../runtime/rendering/index.ts";

let dt = 0, frames = 0;
onFrame(() => {
  frames++;
  dt = getDeltaTime();
});

function probe() {
  setCamera(100, 50, 2);
  const camera = getCamera();

  let physics: unknown;
  try {
    createPhysicsWorld({ gravityY: 100 });
    const shape = { type: "circle", radius: 1 } as const;
    const bodies = [0, 50].map((x) => createBody({ type: "dynamic", shape, x, y: 10 }));
    for (let i = 0; i < 60; i++) stepPhysics(1 / 60);
    const [first, second] = bodies.map(getBodyState);
    physics = { bodies, fell: second.y > 11, x: second.x, hit: raycast(-10, first.y, 1, 0)?.bodyId ?? null };
  } catch (error) {
    physics = (error as Error).message;
  }

  const white = { r: 1, g: 1, b: 1, a: 1 };
  const textures = [createSolidTexture("probe-a", white), createSolidTexture("probe-b", white)];
  const map = createTilemap({ textureId: 1, width: 4, height: 4, tileSize: 16, atlasColumns: 1, atlasRows: 1 });
  setTile(map, 1, 1, 7);

  const storage = createFileStorage();
  const save = (key: string) => {
    try {
      storage.write(key, "saved");
      return storage.read(key);
    } catch {
      return "rejected";
    }
  };
  const saves = { dotted: save("probe.1"), dashed: save("probe-1"), missing: storage.read("probe-none") };
  storage.remove("probe-1");

  return {
    frames, dt: Number(dt.toFixed(4)), camera, corner: screenToWorld(0, 0),
    physics,
    textures, tile: getTile(map, 1, 1), saves,
    text: measureText("Hello"),
    globals: ["performance", "setTimeout", "structuredClone", "TextEncoder", "URL", "fetch"]
      .filter((name) => (globalThis as any)[name] !== undefined),
  };
}

(globalThis as any).__probe = probe;
(globalThis as any).__report = probe;
// `arcane describe` prints this.
(globalThis as any).__arcaneAgent = { describe: () => JSON.stringify(probe()) };
