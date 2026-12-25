/** Every room can be won, how hard it is, and that the second one needs a noise. */
import { assert, describe, it } from "../../../runtime/testing/index.ts";
import type { Action } from "./controls.ts";
import { GUARD, NOTICE, T, TICK_RATE } from "./config.ts";
import { playRun } from "./evidence.ts";
import { canStand } from "./footing.ts";
import { landingOf } from "./jump.ts";
import { LEVEL_IDS, levelOf } from "./level.ts";
import { PLAYERS } from "./measure.ts";
import { slowly, WAYS } from "./pilot.ts";
import { playOn, withCat } from "./play.ts";
import { sees } from "./sight.ts";
import { startOf } from "./state.ts";
import type { State } from "./state.ts";
import { vaseInReach } from "./cat.ts";
import { CAT } from "./config.ts";

/**
 * How many ticks each way takes, and a number made of the state after every one of them. They are from the game before it came
 * into this repository, with the engine of that time. A change of the engine has to keep them, in every host. After a change
 * of a rule or a room that is meant, write down the new ones.
 */
const PLAYED: Readonly<Record<string, readonly [ticks: number, states: string]>> = {
  robFirstRoom: [2990, "232e7edc"],
  robTheShelves: [1913, "b7900688"],
  callFromTheShelf: [2664, "924bedcf"],
  switchOffTheLight: [5212, "14a2b904"],
  restOnTheIsland: [2852, "fea67025"],
  letTheDogSleep: [7143, "9861ebc9"],
};

describe("every level", () => {
  for (const id of LEVEL_IDS) {
    it(`${id} can be won, from beginning to end`, () => {
      assert.ok(WAYS[id]?.length > 0, "write a way through it in pilot.ts");
      for (const way of WAYS[id]) {
        let ticks = 0, states = 0x811c9dc5;
        const { state } = playRun(way, id, (now) => {
          ticks++;
          const text = JSON.stringify(now);
          for (let i = 0; i < text.length; i++) states = Math.imul(states ^ text.charCodeAt(i), 0x01000193) >>> 0;
        }).world;
        assert.deepEqual([ticks, states.toString(16).padStart(8, "0")], PLAYED[way.name], way.name);
        assert.equal(state.phase, "won", way.name);
        assert.equal(state.tries, 0);
        assert.ok(state.vases.every(({ phase }) => phase === "broken"));
      }
    });
  }
});

describe("the players of measure.ts", () => {
  // Few games, because they take long. `players.long.ts` has some more, and tools/measure.ts the real numbers.
  for (const id of LEVEL_IDS) {
    it(`${id}: whoever knows it is done in half a minute to two minutes, also when he thinks before every step`, () => {
      const games = PLAYERS.good(id, [1, 2, 3]).filter(({ won }) => won);
      assert.ok(games.length >= 2, `${games.length} of 3 won`);
      for (const { ticks } of games) assert.ok(ticks > 28 * TICK_RATE && ticks < 130 * TICK_RATE, `${ticks} ticks`);
    });
  }

  it("catch who does not care: few get through the last three rooms who walk straight to the vases", () => {
    for (const id of LEVEL_IDS.slice(2)) assert.ok(PLAYERS.careless(id, [1, 2, 3, 4, 5, 6, 7, 8]).filter(({ won }) => won).length <= 5, id);
  });

  it("are kind to a newcomer, who sees everything half a second late", () => {
    const [{ won, caught }] = PLAYERS.newcomer("first-vase", [1]);
    assert.ok(won && caught <= 1, `${won ? "won" : "lost"}, caught ${caught} times`);
  });

  it("let somebody through who has never seen the room, but looks where the light falls", () => {
    assert.ok(PLAYERS.watchful("first-vase", [1])[0].won);
  });
});

describe("the room with the shelves", () => {
  it("can be won with a second of thinking before every step", () => {
    for (const way of WAYS.shelves) assert.equal(playRun(slowly(way, () => 60), "shelves").world.state.phase, "won", way.name);
  });

  const start = startOf("shelves");
  const level = levelOf(start);
  const { area, top } = level.things.pillar.solid;
  /** Beside the vase, where the jump from the shelf ends. */
  const besideDarling = { x: area.x0 + 13, y: (area.y0 + area.y1) / 2, z: top, dx: 1, dy: 0 };
  const paw = (): Action[] => [{ type: "paw" }];
  const over = ({ phase, vases }: State): boolean => phase !== "playing" || vases[1].phase !== "stands";

  it("does not let the cat get at the second vase from the floor", () => {
    let places = 0;
    for (let x = T; x < 11 * T; x += 10) for (let y = T; y < 9 * T; y += 10) {
      if (!canStand(level, start.vases, x, y, 0)) continue;
      places++;
      for (let i = 0; i < 8; i++) {
        const state = withCat(start, { x, y, dx: Math.cos((i * Math.PI) / 4), dy: Math.sin((i * Math.PI) / 4) });
        assert.ok((landingOf(state)?.z ?? 0) < 60, `a jump up from ${x}, ${y}`);
        assert.ok(vaseInReach(state)?.id !== "darling", `its paw from ${x}, ${y}`);
      }
    }
    assert.ok(places > 1000);
  });

  it("has a guard who never leaves the second vase out of his eyes by himself", () => {
    let state = start;
    for (let i = 0; i < 40; i++) {
      state = playOn(state, 60).state;
      assert.ok(sees(level, state.guards[0], { ...besideDarling, z: top + CAT.middle }), `after ${i + 1} seconds`);
    }
  });

  it("is lost by a cat who does not call him away", () => {
    const { state } = playOn(withCat(start, besideDarling), 600, paw, over);
    assert.equal(state.phase, "caught");
  });

  it("is also lost by a cat who only shows itself, even if it could fly to the vase in no time", () => {
    // Everywhere on the floor and on top of things where he sees it from his post. He comes to look, and as soon as he
    // looks elsewhere, or at the worst moment later, the cat is beside the vase and pats as fast as it can.
    const [guard] = start.guards;
    let shown = 0;
    for (const z of [0, top, 120]) for (let x = 7 * T; x < 11 * T; x += 10) for (let y = T; y < 4 * T; y += 10) {
      if (!canStand(level, start.vases, x, y, z) || !sees(level, guard, { x, y, z: z + CAT.middle })) continue;
      shown++;
      for (const enough of [NOTICE.glimpse + 30, NOTICE.sure]) {
        const seen = playOn(withCat(start, { x, y, z }), 200, () => [], ({ guards: [{ notice }], phase }) => notice >= enough || phase !== "playing").state;
        if (seen.phase !== "playing") continue;
        const away = withCat(seen, { x: 1.5 * T, y: 7.5 * T, z: 0 });
        for (const later of [10, 50, 90, 130, 170, 210, 250]) {
          const { state } = playOn(withCat(playOn(away, later).state, besideDarling), 600, paw, over);
          assert.equal(state.phase, "caught", `seen at ${x}, ${y}, ${z} up to ${enough}, back after ${later} ticks`);
        }
      }
    }
    assert.ok(shown > 8, `${shown} places`);
  });

  it("brings him to the crash of the first vase, and to a meow on the shelf, and then back to his post", () => {
    const first = level.things.stand.solid.area;
    const called = playOn(withCat(start, { x: first.x0 - 16, y: (first.y0 + first.y1) / 2, dx: 1, dy: 0 }), 400, paw, ({ guards: [{ doing }] }) => doing === "listen").state;
    assert.equal(called.guards[0].clue?.what, "crash");
    const hidden = withCat(called, { ...level.cushion, z: 0, asleep: true });
    const there = playOn(hidden, 900, () => [], ({ guards: [{ doing, path }] }) => doing === "search" && path.length === 0).state;
    assert.ok(there.guards[0].x < 5.5 * T, "he is far away from the other vase");
    const back = playOn(there, 1500, () => [], ({ guards: [{ doing, x, dy }] }) => doing === "round" && x === 9.5 * T && dy === -1);
    assert.ok(back.ticks < 1500);
  });

  it("hides a cat on the shelves from a guard who walks below", () => {
    const { area: shelf } = level.things.shelf.solid;
    for (let x = shelf.x0 + 8; x < shelf.x1 - 8; x += 8) for (let gx = 1.5; gx < 11; gx += 0.5) for (const gy of [2.5, 3.5, 4.5]) {
      const cat = { x, y: 1.4 * T, z: 120 + CAT.middle };
      const far = Math.sqrt((cat.x - gx * T) ** 2 + (cat.y - gy * T) ** 2);
      const guard = { ...start.guards[0], x: gx * T, y: gy * T, dx: (cat.x - gx * T) / far, dy: (cat.y - gy * T) / far };
      assert.ok(!sees(level, guard, cat), `from ${gx}, ${gy}`);
    }
    assert.ok(GUARD.sightUp > 0);
  });
});
