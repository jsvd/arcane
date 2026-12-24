import { assert, describe, it } from "../testing/harness.ts";
import { assertSpriteDrawn, recordFrame } from "../testing/index.ts";
import { _asRule } from "../sim/rule-scope.ts";
import type { Volume } from "../spatial/index.ts";
import { addPointLight, clearLights, createSolidTexture, drawSprite, lightSpace, _resetSpaceLightWarning, withMask } from "./index.ts";
import type { SpaceLight, SpaceLightReport } from "./index.ts";

const view = { tileW: 64, tileH: 32, tileZ: 32 };
const ambient = { r: 0.1, g: 0.2, b: 0.3 };
const white = createSolidTexture("white", { r: 1, g: 1, b: 1, a: 1 });
const lamp: SpaceLight = { x: 100, y: 100, z: 280, radius: 1000 };
const box = (id: string, x0: number, y0: number, x1: number, y1: number, bottom: number, top: number, holes?: Volume["holes"]): Volume =>
  ({ id, area: { x0, y0, x1, y1 }, bottom, top, holes });
const floor = box("floor", 0, 0, 320, 320, 176, 192);
const wall = box("wall", 72, 246, 248, 250, 0, 112);

const light = (solids: readonly Volume[], lights: readonly SpaceLight[] = [lamp], shadows: "rays" | "floors" = "rays") => {
  let report: SpaceLightReport;
  const { lighting } = recordFrame(() => { report = lightSpace({ solids, view, ambient, lights, shadows }); });
  const { boxes } = lighting.space!;
  return { report: report!, space: lighting.space!, boxes: Array.from({ length: boxes.length / 6 }, (_, i) => [...boxes.subarray(i * 6, i * 6 + 6)]) };
};

describe("lightSpace", () => {
  /** What goes to the console while `run` runs. */
  function warnings(run: () => void): string[] {
    const { warn } = console;
    const said: string[] = [];
    console.warn = (text: string) => { said.push(text); };
    _resetSpaceLightWarning();
    try {
      run();
    } finally {
      console.warn = warn;
    }
    return said;
  }

  it("belongs to the frame that calls it, and is absent without a call", () => {
    const { space, report } = light([floor]);
    assert.deepEqual({ ...space, boxes: [...space.boxes] }, {
      shadows: "rays", view, ambient, boxes: [0, 0, 176, 320, 320, 192],
      lights: [{ x: 100, y: 100, z: 280, radius: 1000, r: 1, g: 1, b: 1, intensity: 1 }],
    });
    assert.deepEqual(report, { shadows: "rays", lights: 1, boxes: 1, leftOut: { lights: 0, boxes: 0 } });
    assert.equal("space" in recordFrame(() => addPointLight(1, 2, 3)).lighting, false);
    const cleared = recordFrame(() => {
      lightSpace({ solids: [], view, ambient, lights: [lamp], shadows: "rays" });
      clearLights();
    });
    assert.equal(cleared.lighting.space, undefined);
  });

  it("cuts a floor with openings into boxes without any", () => {
    const { boxes } = light([{ ...floor, holes: [{ x0: 128, y0: 64, x1: 192, y1: 128 }, { x0: 192, y0: 64, x1: 256, y1: 128 }] }]);
    // Points in the middle of every tile. The two openings are the tiles (2, 1) and (3, 1).
    const covered = (gx: number, gy: number) =>
      boxes.filter(([x0, y0, , x1, y1]) => gx * 64 + 32 > x0 && gx * 64 + 32 < x1 && gy * 64 + 32 > y0 && gy * 64 + 32 < y1).length;
    const rows = [0, 1, 2, 3, 4].map((gy) => [0, 1, 2, 3, 4].map((gx) => covered(gx, gy)).join(""));
    assert.deepEqual(rows, ["11111", "11001", "11111", "11111", "11111"]);
  });

  it("without rays keeps the floors and leaves out what is higher than it is wide", () => {
    assert.deepEqual(light([floor, wall]).boxes.length, 2);
    const { report, boxes, space } = light([wall, floor], [lamp], "floors");
    assert.deepEqual([report.shadows, space.shadows], ["floors", "floors"]);
    assert.deepEqual(boxes, [[0, 0, 176, 320, 320, 192]]);
  });

  it("leaves out boxes that no light reaches, because they cannot cast a shadow", () => {
    // The box is 88 below the lamp, and the other one 220 to the side
    const near = box("near", 90, 90, 110, 110, 180, 192), side = box("side", 320, 90, 330, 110, 270, 290);
    const boxesAt = (radius: number) => light([near, side], [{ ...lamp, radius }]).report.boxes;
    assert.deepEqual(warnings(() => assert.deepEqual([88, 89, 220, 221].map(boxesAt), [0, 1, 1, 2])), []);
  });

  it("says once how many lights and boxes do not fit", () => {
    const pillars = Array.from({ length: 260 }, (_, i) => box(`pillar.${i}`, i, 0, i + 1, 1, 0, 8));
    const lamps = Array.from({ length: 10 }, (_, i) => ({ ...lamp, z: 200 + i }));
    const said = warnings(() => {
      const { report, boxes, space } = light(pillars, lamps);
      assert.deepEqual(report, { shadows: "rays", lights: 8, boxes: 256, leftOut: { lights: 2, boxes: 4 } });
      assert.deepEqual([space.lights.length, space.lights[7].z, boxes.length, boxes[255][0]], [8, 207, 256, 255]);
      light(pillars);
    });
    assert.deepEqual(said, ["[arcane] lightSpace(): 2 of 10 lights and 4 of 260 boxes are left out. A frame takes 8 lights and 256 boxes"]);
  });

  it("is refused in a rule, because light decides nothing", () => {
    assert.throws(() => _asRule(() => lightSpace({ solids: [], view, ambient, lights: [], shadows: "rays" })), /lightSpace\(\) cannot be used in a rule/);
  });
});

describe("inSpace", () => {
  const at = { textureId: white, y: 0, w: 1, h: 1 };

  it("goes with its sprite, also in a mask, and takes nothing from the others", () => {
    const { sprites } = recordFrame(() => {
      drawSprite({ ...at, x: 1 });
      drawSprite({ ...at, x: 2, inSpace: floor });
      withMask(() => drawSprite({ ...at, x: 0 }), () => {
        drawSprite({ ...at, x: 3, inSpace: { ...wall, upright: true } });
      });
    });
    const place = ({ area, bottom, top }: Volume, upright: boolean) => ({ area, bottom, top, upright });
    assert.deepEqual(sprites.map(({ x, inSpace }) => [x, inSpace]), [
      [1, undefined], [2, place(floor, false)], [3, place(wall, true)],
    ]);
  });

  it("is not used on the screen or by a custom shader, which are not lit", () => {
    const frame = recordFrame(() => {
      drawSprite({ ...at, x: 1, inSpace: floor, screenSpace: true });
      drawSprite({ ...at, x: 2, inSpace: floor, shaderId: 1 });
    });
    assertSpriteDrawn(frame, { x: 1 });
    assert.ok(frame.sprites.every(({ inSpace }) => inSpace === undefined));
  });
});
