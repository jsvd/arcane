/** Every page on every size of window: nothing lies on something else, and a finger can hit all of it. */
import { assert, describe, it } from "../../../runtime/testing/index.ts";
import { cameraOf, seenIn } from "./camera.ts";
import { menuLayout, neighbour, pauseButton, roomArea, roomBeside, scaleBar, scaleValue, touchLayout } from "./layout.ts";
import type { Size } from "./layout.ts";
import { LEVEL_IDS, levelOf } from "./level.ts";
import { firstShell, itemsOf, open } from "./menu.ts";
import type { Box } from "./pen.ts";
import { newProgress } from "./progress.ts";
import { roomBounds } from "./render.ts";

/** What is left for the picture on phones, without the notch, and windows. */
const SIZES: Readonly<Record<string, Size>> = {
  "iPhone upright": { width: 390, height: 763 }, "iPhone sideways": { width: 750, height: 369 },
  "small phone upright": { width: 360, height: 560 }, "small phone sideways": { width: 568, height: 320 },
  tablet: { width: 820, height: 1130 }, window: { width: 800, height: 600 }, screen: { width: 1920, height: 1080 },
};
const PAGES = ["title", "rooms", "options", "pause", "won", "end"] as const;
const inside = ({ x, y, w, h }: Box, { width, height }: Size): boolean => x >= 0 && y >= 0 && x + w <= width + 0.01 && y + h <= height + 0.01;
const apart = (a: Box, b: Box): boolean => a.x + a.w <= b.x + 0.01 || b.x + b.w <= a.x + 0.01 || a.y + a.h <= b.y + 0.01 || b.y + b.h <= a.y + 0.01;

const facts = { progress: newProgress(), level: LEVEL_IDS[0], playing: false };
const countOf = (page: (typeof PAGES)[number]): number => itemsOf(open(firstShell(false), page, facts), facts).length;

for (const [name, size] of Object.entries(SIZES)) describe(`${name}, ${size.width} by ${size.height}`, () => {
  for (const page of PAGES) it(`has room for ${page}`, () => {
    const { head, items, panel } = menuLayout(page, countOf(page), size);
    items.forEach((item, i) => {
      assert.ok(inside(item, size), `item ${i} is outside: ${JSON.stringify(item)}`);
      assert.ok(item.w >= 44 && item.h >= 44, `item ${i} is ${item.w} by ${item.h}. A finger needs 44`);
      assert.ok(apart(item, head), `item ${i} lies on the title`);
      for (const other of items.slice(i + 1)) assert.ok(apart(item, other), `item ${i} lies on another`);
      if (panel) assert.ok(item.x >= panel.x && item.x + item.w <= panel.x + panel.w && item.y + item.h <= panel.y + panel.h);
    });
    assert.ok(inside(head, size) && head.w > 100 && head.h > 40, JSON.stringify(head));
  });

  it("has every item in reach of the arrows", () => {
    for (const page of PAGES) {
      const { items } = menuLayout(page, countOf(page), size);
      const seen = new Set([0]);
      for (const at of seen) for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) seen.add(neighbour(items, at, dx, dy));
      assert.equal(seen.size, items.length, page);
    }
  });

  it("shows the whole room after a win, beside the label", () => {
    const area = roomBeside(size, menuLayout("won", 3, size).panel!);
    for (const id of LEVEL_IDS) {
      const room = roomBounds(levelOf({ level: id })), seen = seenIn(cameraOf(room, { x: 0, y: 0 }, area, { all: true }), area);
      assert.ok(seen.x0 <= room.x0 && seen.x1 >= room.x1 && seen.y0 <= room.y0 && seen.y1 >= room.y1, id);
    }
  });
});

describe("the list of rooms", () => {
  for (const count of [6, 8, 10, 12]) it(`has cards for ${count} rooms that a finger can hit, on every size`, () => {
    for (const [name, size] of Object.entries(SIZES)) {
      const { items } = menuLayout("rooms", count + 1, size);
      items.forEach((item, i) => {
        assert.ok(inside(item, size) && item.w >= 44 && item.h >= 44, `${name}: card ${i} is ${JSON.stringify(item)}`);
        for (const other of items.slice(i + 1)) assert.ok(apart(item, other), `${name}: card ${i}`);
      });
    }
  });
});

describe("the controls for fingers", () => {
  for (const [name, size] of Object.entries(SIZES).slice(0, 5)) it(`fit on the ${name} and leave the picture free`, () => {
    const { stick, buttons, pause } = touchLayout(size), discs = [stick, ...Object.values(buttons), pause];
    discs.forEach(({ x, y, r }, i) => {
      assert.ok(x - r >= 0 && y - r >= 0 && x + r <= size.width && y + r <= size.height, `disc ${i} is outside`);
      assert.ok(i === discs.length - 1 || r * 2 >= 44);
      for (const other of discs.slice(i + 1)) assert.ok(Math.hypot(x - other.x, y - other.y) >= r + other.r, `disc ${i} lies on another`);
    });
    const area = roomArea(size, true);
    if (size.height > size.width) for (const { y, r } of [stick, ...Object.values(buttons)]) assert.ok(y - r >= area.y + area.h, "over the room");
  });

  it("stand in the corners of a phone that is held sideways, where the first room has no floor", () => {
    const size = SIZES["iPhone sideways"], { stick, buttons } = touchLayout(size), room = roomBounds(levelOf({ level: LEVEL_IDS[0] }));
    const { x0, x1, y1 } = room, camera = cameraOf(room, { x: 0, y: 0 }, roomArea(size, true), { phone: true });
    // The lower edges of the room lead from its left and right corner to the one in front.
    const front = { x: (x0 + x1) / 2, y: y1 };
    for (const { x, y, r } of [stick, ...Object.values(buttons)]) {
      const at = { x: camera.x + x / camera.zoom, y: camera.y + y / camera.zoom };
      const edge = front.y - Math.abs(at.x - front.x) / 2;
      assert.ok(at.x + r / camera.zoom < x0 || at.x - r / camera.zoom > x1 || at.y - r / camera.zoom > edge - 60, `${x}, ${y} is over the floor`);
    }
  });

  it("has a button for a pause that a finger and a mouse can hit", () => {
    for (const size of Object.values(SIZES)) { const { x, r } = pauseButton(size); assert.ok(r >= 20 && x + r <= size.width); }
  });
});

describe("the camera on a phone that is held upright", () => {
  const size = SIZES["iPhone upright"], area = roomArea(size, true), room = roomBounds(levelOf({ level: LEVEL_IDS[0] }));
  it("shows the whole room while the cat is asleep, and most of the height of the screen when it is up", () => {
    const far = cameraOf(room, { x: 0, y: 0 }, area, { phone: true, all: true }), near = cameraOf(room, { x: 0, y: 0 }, area, { phone: true });
    assert.ok(near.zoom > far.zoom * 1.5);
    assert.ok((room.y1 - room.y0) * near.zoom > area.h * 0.8, "the room is small in the middle of a dark screen");
  });
  it("keeps the cat in the picture, wherever it is", () => {
    for (const x of [room.x0, 0, room.x1]) for (const y of [room.y0, room.y1]) {
      const seen = seenIn(cameraOf(room, { x, y }, area, { phone: true }), area);
      assert.ok(x >= seen.x0 && x <= seen.x1 && y >= seen.y0 && y <= seen.y1);
    }
  });
});

describe("a scale", () => {
  it("takes the value under the finger", () => {
    const box: Box = { x: 100, y: 50, w: 300, h: 54 }, bar = scaleBar(box);
    assert.equal(scaleValue(box, bar.x - 5, 10), 0);
    assert.equal(scaleValue(box, bar.x + bar.w * 0.35, 10), 4);
    assert.equal(scaleValue(box, bar.x + bar.w + 9, 10), 10);
  });
});
