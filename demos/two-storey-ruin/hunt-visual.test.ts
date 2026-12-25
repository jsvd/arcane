import { describe, it, assert } from "../../runtime/testing/harness.ts";
import { assertTextDrawn, playFrame } from "../../runtime/testing/index.ts";
import type { AgentProtocol } from "../../runtime/agent/index.ts";
import { createWorld } from "../../runtime/sim/index.ts";
import { spaceToPixels } from "../../runtime/spatial/index.ts";
import type { Spot } from "../../runtime/spatial/index.ts";
import { hunt } from "./hunt.ts";
import type { Hunt } from "./hunt.ts";
import { openRuin } from "./ruin-view.ts";
import { RUIN_VIEW } from "./ruin.ts";

await import("./hunt-visual.ts");
const { __arcaneAgent: agent } = globalThis as unknown as { __arcaneAgent: AgentProtocol<Hunt> };

const HEIGHTS: Record<string, number> = { ground: 0, "stairs.1": 48, "stairs.2": 96, "stairs.3": 144, upper: 192 };
/** The mouse over the middle of a tile, as it is drawn at the height of a surface. */
function mouse({ surface, gx, gy }: Spot, pressed: number[] = []) {
  const { x, y } = spaceToPixels(gx * 64 + 32, gy * 64 + 32, HEIGHTS[surface], RUIN_VIEW);
  const { camera } = playFrame({});
  return { mouse: { x: (x - camera.x) * camera.zoom, y: (y - camera.y) * camera.zoom, down: [], pressed } };
}
const on = (surface: string, gx: number, gy: number): Spot => ({ surface, gx, gy });
const key = (name: string) => playFrame({ keysPressed: [name] });
const click = (spot: Spot) => playFrame(mouse(spot, [0]));
/** The largest mark is under the mouse. It is 56 pixels wide. */
const marked = (at: Spot) => playFrame(mouse(at)).sprites.filter(({ w, h }) => w === 56 && h === 28).map(({ x, y }) => [x + 28, y + 14]);
const middle = ({ surface, gx, gy }: Spot) => {
  const { x, y } = spaceToPixels(gx * 64 + 32, gy * 64 + 32, HEIGHTS[surface], RUIN_VIEW);
  return [[x, y]];
};

describe("the hunt in a window", () => {
  it("walks with the arrow keys, and changes the foliage without touching the hunt", () => {
    key("ArrowUp");
    assert.deepEqual(agent.inspect("hero"), on("ground", 0, 3));

    const before = agent.getState();
    const some = playFrame({});
    const more = key("f");
    assertTextDrawn(more, "Foliage 1", { screenSpace: true });
    assert.ok(more.sprites.length > some.sprites.length);
    assert.equal(agent.getState(), before);

    key("f");
    key("f");
    key("r");
    assert.deepEqual(agent.inspect("hero"), on("ground", 0, 4));
  });

  it("marks the ground through the opening, the solid floor elsewhere, and the floor that the player chose", () => {
    // The hole at (3, 3) is drawn over ground tile (0, 0), and the solid tile (3, 4) over (0, 1).
    assert.deepEqual(marked(on("upper", 3, 3)), middle(on("ground", 0, 0)));
    assert.deepEqual(marked(on("upper", 3, 4)), middle(on("upper", 3, 4)));
    assertTextDrawn(key("Tab"), "Floor: ground");
    assert.deepEqual(marked(on("upper", 3, 4)), middle(on("ground", 0, 1)));
    assertTextDrawn(key("Tab"), "Floor: upper");
    assert.deepEqual(marked(on("upper", 3, 4)), middle(on("upper", 3, 4)));
    assertTextDrawn(key("Tab"), "Floor: auto");
  });

  it("opens the floor before the ghoul, but not under the hero", () => {
    // From one tile up to three further south and east, the upper floor hides a part of someone 112 high on the ground.
    const { state } = createWorld(hunt, { seed: 1 });
    const open = (hero: Spot) => openRuin({ ...state, hero, ghoul: on("ground", 0, 2) }, "auto").cut
      .filter(({ id }) => id === "upper").map(({ area }) => `${area.x0 / 64},${area.y0 / 64}`);
    const all = open(on("upper", 4, 4));
    assert.ok(all.includes("1,3") && all.includes("2,4"), all.join(" "));
    assert.deepEqual(open(on("upper", 1, 3)), all.filter((tile) => tile !== "1,3"));
  });

  it("goes on from a save", () => {
    assertTextDrawn(key("l"), "is empty", { screenSpace: true });
    key("ArrowUp");
    const saved = agent.getState();
    assertTextDrawn(key("s"), "Saved", { screenSpace: true });
    key("Space");
    key("r");
    assert.deepEqual(agent.inspect("hero"), on("ground", 0, 4));
    assertTextDrawn(key("l"), "Loaded", { screenSpace: true });
    assert.deepEqual(agent.getState(), saved);
    key("r");
  });

  it("can be won with the mouse", () => {
    const ground = (...tiles: [number, number][]) => tiles.map(([gx, gy]) => on("ground", gx, gy));
    // The way from hunt.test.ts, down and around the low wall. Each click has to give the very spot that was drawn.
    const below = [
      ...ground([0, 3], [1, 3], [2, 3], [3, 3], [3, 4], [4, 4], [3, 4], [2, 4], [2, 3], [1, 3]),
      ...ground([1, 2], [1, 1], [1, 0], [2, 0], [3, 0], [3, 1], [3, 2], [3, 3], [3, 4], [4, 4]),
      on("stairs.1", 4, 3), on("stairs.2", 4, 2), on("stairs.3", 4, 1),
    ];
    const above = [on("upper", 4, 0), on("upper", 3, 0), on("upper", 2, 0), on("upper", 1, 0), on("upper", 0, 0)];
    key("Tab");
    for (const spot of below) {
      click(spot);
      assert.deepEqual(agent.inspect("hero"), spot);
    }
    key("Tab");
    key("Tab");
    for (const spot of above) {
      click(spot);
      assert.deepEqual(agent.inspect("hero"), spot);
    }
    assert.equal(agent.inspect("phase"), "escaped");
    click(on("upper", 0, 0)); // There is no R on a phone
    assert.equal(agent.inspect("phase"), "playing");
    assert.deepEqual(agent.inspect("hero"), on("ground", 0, 4));
  });

  it("walks one step of the way to a far spot, and says when there is none", () => {
    click(on("upper", 0, 4));
    // The raven stands at (1, 4), so the way to the stairs begins to the north.
    assert.deepEqual(agent.inspect("hero"), on("ground", 0, 3));
    click(on("ground", 1, 4));
    assertTextDrawn(playFrame({}), 'No way to "ground" at (1, 4)');
    playFrame(mouse(on("upper", 3, 4), [1]));
    assertTextDrawn(playFrame({}), "The hero is not on the upper floor");
    key("r");
  });
});
