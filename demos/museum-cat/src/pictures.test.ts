/** Everything that the game can show has a picture, for every level. Whether it looks good, only eyes can say. */
import { assert, describe, it, recordFrame } from "../../../runtime/testing/index.ts";
import { cameraOf } from "./camera.ts";
import { T } from "./config.ts";
import { DIRECTIONS, FRAMES, SHEETS } from "./frames.ts";
import { openness, timeText } from "./hud.ts";
import { LEVEL_IDS, levelOf } from "./level.ts";
import { sideOf } from "./pictures.ts";
import { catPicture } from "./figures.ts";
import { roomBounds } from "./render.ts";
import { startOf } from "./state.ts";
import type { Cat } from "./state.ts";

describe("pictures", () => {
  for (const id of LEVEL_IDS) {
    it(`of ${id}: the room and all its things`, () => {
      const { data } = levelOf({ level: id });
      assert.ok(FRAMES[`room.${id}`], "run tools/bake.ts room");
      for (const { look, size: [w, d], height } of data.things) {
        const name = `${look}.${w * T}x${d * T}x${height}`;
        assert.ok(FRAMES[name], `${name} is missing: run tools/bake.ts things`);
      }
    });
  }

  it("lie within their sheets", () => {
    for (const [name, [sheet, x, y, w, h]] of Object.entries(FRAMES)) {
      assert.ok(x >= 0 && y >= 0 && x + w <= SHEETS[sheet][0] && y + h <= SHEETS[sheet][1], name);
    }
  });

  it("show the cat in whatever it does, from every side", () => {
    const state = startOf();
    const flight = { from: { x: 0, y: 0, z: 0 }, to: { x: 40, y: 0, z: 24 }, lift: 10, ticks: 20 };
    const moods: Partial<Cat>[] = [
      { pace: "walk", stride: 0 }, { pace: "walk", stride: 57.9 }, { pace: "sneak", stride: 20 }, { pace: "sneak", stride: 57.9 },
      { pace: "still", idle: 0 }, { pace: "still", idle: 99 }, { paw: 24 }, { voice: 50 }, { asleep: true },
      { jump: { ...flight, tick: 1 } }, { jump: { ...flight, tick: 19 } },
    ];
    for (const mood of moods) for (let i = 0; i < DIRECTIONS; i++) {
      const angle = (i / DIRECTIONS) * 2 * Math.PI;
      const cat: Cat = { ...state.cat, asleep: false, ...mood, dx: Math.cos(angle), dy: Math.sin(angle) };
      assert.equal(sideOf(cat), i);
      for (const phase of ["playing", "caught"] as const) for (const clock of [0, 100]) {
        const name = catPicture({ ...state, cat, phase, clock }, i);
        assert.ok(FRAMES[name], name);
      }
    }
  });
});

describe("the camera", () => {
  const room = roomBounds(levelOf(startOf()));
  it("shows the whole room in the middle of a large window", () => {
    const { x, y, zoom } = cameraOf(room, { x: 0, y: 0 }, { x: 0, y: 0, w: 1600, h: 1000 });
    assert.ok(x <= room.x0 && y <= room.y0 && x + 1600 / zoom >= room.x1 && y + 1000 / zoom >= room.y1);
    assert.equal(Math.round(x + 800 / zoom), Math.round((room.x0 + room.x1) / 2));
  });
  it("follows the cat in a small one and stays at the room", () => {
    const area = { x: 0, y: 0, w: 480, h: 320 };
    const left = cameraOf(room, { x: room.x0, y: 0 }, area), right = cameraOf(room, { x: room.x1, y: 0 }, area);
    assert.ok(left.x < right.x);
    assert.ok(left.x >= room.x0 - 20 && right.x + 480 / right.zoom <= room.x1 + 20);
  });
});

describe("the glass", () => {
  it("writes time as minutes and seconds", () => assert.deepEqual([timeText(0), timeText(59 * 60 + 59), timeText(125 * 60)], ["0:00", "0:59", "2:05"]));
  it("is dark at the first moment of a level and open after a second", () => {
    assert.equal(openness({ ...startOf(), clock: 0 }), 0);
    assert.equal(openness({ ...startOf(), clock: 60 }), 1);
  });
  it("draws nothing outside of a frame", () => assert.equal(recordFrame(() => {}).sprites.length, 0));
});
