/** Light, shadows, dust, tail and camera: they show what is so, they cost little, and nothing of them reaches the rules. */
import { assert, describe, it, recordFrame } from "../../../runtime/testing/index.ts";
import { createWorld } from "../../../runtime/sim/index.ts";
import type { World } from "../../../runtime/sim/index.ts";
import { catOnScreen, easeLean, leanOf, nearerFor } from "./attention.ts";
import { cameraOf, seenIn } from "./camera.ts";
import { GUARD, T, VIEW } from "./config.ts";
import { createEffects, noteEvents, updateEffects } from "./effects.ts";
import { catPicture, isBlinking, tailOf } from "./figures.ts";
import { playRun } from "./evidence.ts";
import { FRAMES } from "./frames.ts";
import { game } from "./game.ts";
import { litPieces } from "./lamplight.ts";
import { roomArea } from "./layout.ts";
import { LEVEL_IDS, levelOf } from "./level.ts";
import { drawMuseum, roomBounds } from "./render.ts";
import type { Stage } from "./render.ts";
import { spaceToPixels } from "../../../runtime/spatial/index.ts";
import { castBy, castsAt, cutTo } from "./shadows.ts";
import { startOf } from "./state.ts";
import type { State } from "./state.ts";
import { WAYS } from "./pilot.ts";
import { playOn, withCat } from "./play.ts";
import { sightOf } from "./sight.ts";

const newStage = (): Stage => ({ effects: createEffects(), walked: new Map(), bright: new Map(), faded: new Map(), rooms: new Map(), time: 0 });
const worldOf = (state: State): World<State> => ({ ...createWorld(game, { seed: 1 }), state });
const frameOf = (state: State, stage = newStage(), dt = 1 / 60) => { const world = worldOf(state); return recordFrame(() => drawMuseum(stage, world, world, 1, dt, roomBounds(levelOf(state)))); };

describe("the picture", () => {
  it("changes nothing in the room, and a game with it goes on as one without", () => {
    for (const level of LEVEL_IDS) {
      const start = playOn(startOf(level), 90, () => [{ type: "walk", x: 100, y: 0, pace: "walk" }]).state, text = JSON.stringify(start);
      const stage = newStage();
      for (let i = 0; i < 5; i++) frameOf(start, stage);
      assert.equal(JSON.stringify(start), text, level);
    }
  });

  it("is there along a whole way through every room, whatever happens on it", () => {
    for (const level of LEVEL_IDS) {
      const stage = newStage();
      let ticks = 0, before: State | null = null;
      playRun(WAYS[level][0], level, (state) => {
        if (ticks++ % 40 === 0) {
          const { sprites, shapes } = recordFrame(() => drawMuseum(stage, worldOf(before ?? state), worldOf(state), 1, 40 / 60, roomBounds(levelOf(state))));
          const masks = new Set([...sprites, ...shapes].map(({ mask }) => mask).filter((mask) => mask !== null)).size;
          assert.ok(sprites.length > 15 && masks <= 8, `${level} at ${ticks}: ${sprites.length} sprites, ${masks} masks`);
          for (const { x, y, w, h, opacity } of sprites) assert.ok([x, y, w, h, opacity].every(Number.isFinite), `${level} at ${ticks}`);
        }
        before = state;
      });
    }
  });

  it("costs little: few passes, and not many things in one frame, in every room and also when both guards are awake", () => {
    for (const level of LEVEL_IDS) for (const notice of [0, 600]) {
      const quiet = playOn(startOf(level), 200).state;
      const { sprites, shapes } = frameOf({ ...quiet, guards: quiet.guards.map((guard) => ({ ...guard, notice })) });
      const masks = new Set([...sprites, ...shapes].map(({ mask }) => mask).filter((mask) => mask !== null)).size;
      assert.ok(masks <= 8 && sprites.length <= 150 && shapes.length <= 1000, `${level}: ${masks} masks, ${sprites.length} sprites, ${shapes.length} shapes`);
    }
  });
});

describe("the lamp of a guard", () => {
  const state = startOf(), level = levelOf(state), guard = { ...state.guards[0], x: 5 * T, y: 3 * T, dx: 0, dy: -1 };

  it("lights the painted room inside of the light that the rules know, and the wall behind it", () => {
    const lit = frameOf({ ...state, guards: [guard] }).sprites.filter(({ shaderId }) => shaderId !== 0);
    assert.equal(lit.length, 1);
    const points = (lit[0].mask?.shapes ?? []).map((shape) => JSON.stringify(shape.type === "triangle" ? shape.points : []));
    const floor = litPieces(level, guard);
    for (const [a, b, c] of floor) {
      const triangle = recordFrame(() => {}).shapes.length === 0 && [a, b, c].map(([x, y]) => [Math.fround(x), Math.fround(y)]);
      assert.ok(points.includes(JSON.stringify(triangle)), "a piece of the floor is missing");
    }
    assert.ok(points.length > floor.length * 2, "and the wall in front of him");
  });

  it("is not on a wall that is too far away", () => {
    const far = { ...guard, y: T + GUARD.sight + 20 }, { sprites } = frameOf({ ...state, guards: [far] });
    assert.equal(sprites.find(({ shaderId }) => shaderId !== 0)?.mask?.shapes.length, litPieces(level, far).length * 2);
  });
});

describe("a long shadow", () => {
  const level = levelOf({ level: "two-guards" });
  const casts = (x: number, y: number) => castsAt(level, { x, y }, GUARD.height);

  it("falls away from the lamp, and is longer further away", () => {
    const { solid: { area } } = level.things["stand-lower"], lamp = { x: (area.x0 + area.x1) / 2, y: (area.y0 + area.y1) / 2 };
    const [near, far] = [80, 140].map((way) => casts(lamp.x - way, lamp.y).reduce((most, cast) => (cast.dark > most.dark ? cast : most)));
    assert.ok(near.dx < -0.99 && far.dx < -0.99, "to the other side");
    assert.ok(far.long > near.long + 20);
  });

  it("moves smoothly as he walks, and there is always one that can be seen", () => {
    for (let x = 1.5 * T; x < 12.5 * T; x += 2) {
      const here = casts(x, 7 * T), there = casts(x + 2, 7 * T);
      const darkest = Math.max(...here.map(({ dark }) => dark));
      assert.ok(darkest > 0.7 && darkest < 0.9, `${darkest}`);
      for (const cast of here.filter(({ dark }) => dark > 0.25)) {
        const same = there.find(({ dx, dy }) => dx * cast.dx + dy * cast.dy > 0.98);
        assert.ok(same && Math.abs(same.dark - cast.dark) < 0.08 && Math.abs(same.long - cast.long) < 8, `at ${x}`);
      }
    }
  });

  it("is not there in a room without light, where only a lantern shines", () => {
    assert.deepEqual(castsAt(levelOf({ level: "lights-out", lights: [false] }), { x: 9 * T, y: 5 * T }, GUARD.height), []);
  });

  it("of the cat ends where the light of the guard does, and that of all where the floor does", () => {
    for (const far of [40, 120, 200]) assert.ok(far + castBy({ x: 0, y: 0 }, { x: far, y: 0 }, 46, 78).long <= sightOf() + 8);
    const room = { x0: 0, y0: 0, x1: 100, y1: 100 }, cut = cutTo([[50, 50], [150, 50], [150, 150], [50, 150]], room);
    assert.ok(cut.length === 4 && cut.every(([x, y]) => x >= 50 && x <= 100 && y >= 50 && y <= 100));
    assert.deepEqual(cutTo([[200, 200], [300, 200], [300, 300]], room), []);
  });
});

describe("the cat is alive", () => {
  it("blinks every few seconds, and never for long", () => {
    let shut = 0, last = 0, blinks = 0;
    for (let clock = 0; clock < 60 * 60; clock++) {
      shut = isBlinking(clock) ? shut + 1 : 0;
      if (shut === 1) { assert.ok(clock - last < 6 * 60, `${clock - last} ticks without`); last = clock; blinks++; }
      assert.ok(shut <= 8);
    }
    assert.ok(blinks > 12);
  });

  it("moves its tail a little when it waits, and much when there is a vase before it", () => {
    const way = (excited: boolean): number => { let sum = 0; for (let i = 1; i < 600; i++) { const [a, b] = [tailOf((i - 1) / 60, excited), tailOf(i / 60, excited)]; assert.ok(b >= 0 && b <= 1); sum += Math.abs(b - a); } return sum; };
    assert.ok(way(false) > 2 && way(true) > 4 * way(false));
    const sitting = withCat(startOf(), { idle: 100, x: 300, y: 300 });
    const pictures = new Set(Array.from({ length: 300 }, (_, i) => catPicture(sitting, i / 60)));
    assert.ok(pictures.size >= 4);
    for (const picture of pictures) assert.ok(FRAMES[picture], picture);
  });

  it("has eyes that shine in the dark, and not in the light", () => {
    const away = { x: 1.5 * T, y: 1.5 * T, dx: 0, dy: -1 };
    const eyes = (lights: boolean): number => {
      const state = startOf("lights-out"), dark = withCat({ ...state, lights: [lights], guards: state.guards.map((guard) => ({ ...guard, ...away })) }, { x: 9.5 * T, y: 5.5 * T, idle: 0, dx: 0.7, dy: 0.7 });
      return Math.max(0, ...frameOf(dark).sprites.filter(({ w, blendMode }) => w === 10 && blendMode === "additive").map(({ opacity }) => opacity));
    };
    assert.ok(eyes(false) > 0.8, `${eyes(false)}`);
    assert.ok(eyes(true) < 0.2, `${eyes(true)}`);
  });
});

describe("splinters and dust", () => {
  it("come from a vase, hop, lie still on the floor, and are gone after a while", () => {
    const effects = createEffects();
    noteEvents(effects, [{ type: "broke", vase: "a", x: 100, y: 100, z: 0, tick: 1, cause: { type: "system", id: "vases" } }] as never);
    assert.ok(effects.bits.length > 20 && effects.puffs.length > 4);
    let hops = 0;
    for (let i = 0; i < 80; i++) { const before = effects.bits.map(({ vz }) => vz); updateEffects(effects, 1 / 60); effects.bits.forEach((bit, k) => { if (before[k] < 0 && bit.vz > 0) hops++; assert.ok(bit.z >= 0); }); }
    assert.ok(hops > 20, `${hops}`);
    assert.ok(effects.bits.every(({ vz }) => vz === 0));
    for (let i = 0; i < 30; i++) updateEffects(effects, 1 / 60);
    assert.deepEqual([effects.bits.length, effects.puffs.length], [0, 0]);
  });
});

describe("what the camera looks at", () => {
  const size = { width: 390, height: 763 }, area = roomArea(size, true);
  const seenFor = (state: State) => {
    const room = roomBounds(levelOf(state)), { zoom } = cameraOf(room, { x: 0, y: 0 }, area, { phone: true });
    const cat = catOnScreen(state.cat), lean = leanOf(state, { w: area.w / zoom, h: area.h / zoom });
    return seenIn(cameraOf(room, { x: cat.x + lean.x, y: cat.y + lean.y }, area, { phone: true }), area);
  };
  const on = (state: State, at: { x: number; y: number }, z: number) => { const { x, y } = spaceToPixels(at.x, at.y, z, VIEW), seen = seenFor(state); return { x: (x - seen.x0) / (seen.x1 - seen.x0), y: (y - seen.y0) / (seen.y1 - seen.y0) }; };

  it("is ahead of a cat that walks", () => {
    const at = { x: 6 * T, y: 5 * T }, still = withCat(startOf("two-guards"), at);
    const right = withCat(still, { pace: "walk", dx: 0.71, dy: -0.71 }), left = withCat(still, { pace: "walk", dx: -0.71, dy: 0.71 });
    assert.ok(on(right, at, 24).x < on(still, at, 24).x - 0.08 && on(left, at, 24).x > on(still, at, 24).x + 0.08);
  });

  it("leans to a guard who has noticed something, and the cat stays well inside, wherever both are", () => {
    for (const level of LEVEL_IDS) {
      const start = startOf(level), { map } = levelOf(start).data;
      for (let x = 1.5; x < map[0].length - 1; x += 2) for (let y = 1.5; y < map.length - 1; y += 2) for (const gx of [1.5, map[0].length - 1.5]) {
        const cat = { x: x * T, y: y * T }, other = { x: gx * T, y: 4.5 * T };
        const calm = withCat({ ...start, guards: start.guards.map((guard) => ({ ...guard, ...other })) }, cat);
        const alert: State = { ...calm, guards: calm.guards.map((guard) => ({ ...guard, doing: "search", notice: 300 })) };
        const place = on(alert, cat, 24);
        assert.ok(place.x > 0.06 && place.x < 0.94 && place.y > 0.06 && place.y < 0.94, `${level}: cat at ${JSON.stringify(place)}`);
        const off = (state: State): number => { const { x: px } = on(state, other, 52); return Math.max(0, -px, px - 1); };
        assert.ok(off(alert) <= off(calm) + 0.001, `${level}: he is further outside than before`);
      }
    }
  });

  it("does not swing with every step", () => {
    let lean = { x: 0, y: 0 };
    for (let i = 0; i < 10; i++) lean = easeLean(lean, { x: 46, y: 0 }, 1 / 60);
    assert.ok(lean.x < 16, `${lean.x} pixels after ten ticks`);
    for (let i = 0; i < 120; i++) lean = easeLean(lean, { x: 46, y: 0 }, 1 / 60);
    assert.ok(lean.x > 44);
  });

  it("is near for a moment when the cat is held up, and else never", () => {
    const state = startOf(), held: State = { ...state, phase: "caught", guards: state.guards.map((guard) => ({ ...guard, doing: "carry", wait: GUARD.carry - 5 })) };
    assert.equal(nearerFor(state), 1);
    assert.ok(nearerFor(held) > 1.2);
    assert.equal(nearerFor({ ...held, guards: held.guards.map((guard) => ({ ...guard, wait: 20 })) }), 1);
  });
});
