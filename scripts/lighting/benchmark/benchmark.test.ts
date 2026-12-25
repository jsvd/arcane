import { describe, it, assert } from "../../../runtime/testing/harness.ts";
import { recordFrame } from "../../../runtime/testing/index.ts";
import { costOf, MAX_ROUNDS, measure, median, MIN_ROUNDS, quantile, slowdown } from "./measure.ts";
import { ALL_LOOPS, LOOP_LIGHTS, LOOPS } from "./loops.ts";
import type { Job, Meter, Run } from "./measure.ts";
import { shaders } from "../../../runtime/browser/native.ts";
import { formatMs, loopSentence, loopText, nameOf, reportText, ROWS, sentence, warnings } from "./report.ts";
import { darkOf, levelOf, LIGHTS, loadScene, NO_LIGHT, sameLight, TYPICAL } from "./scene.ts";
import type { Light } from "./scene.ts";

const VIEW = { width: 800, height: 600 };
const rays = (boxes: number, lamps = 4): Light => ({ kind: "rays", lamps, boxes });
const jobsOf = (...lights: Light[]): Job[] => lights.map((light) => ({ size: 0, light }));

/** A chip whose time is known: 0.4 ms for a picture, and 0.01 ms for each lamp and box. */
function pretend({ overhead = 0, slower = 0, scale = 1 } = {}) {
  let clock = 0;
  let calls = 0;
  const log: string[] = [];
  const meter: Meter = {
    overhead: overhead > 0, maxCopies: 64, target: 15, longest: 500,
    async time({ light }, copies) {
      const ms = copies * scale * (0.4 + 0.01 * light.lamps * light.boxes) * (1 + slower * calls++);
      clock += (ms + overhead) / 1000;
      log.push(nameOf(light));
      return ms + overhead;
    },
  };
  let seed = 7;
  const options = {
    seconds: 5, now: () => clock, random: () => (seed = seed * 16807 % 2147483647) / 2147483647, progress() {}, stopped: () => false,
  };
  return { meter, options, log };
}

describe("the light benchmark", () => {
  it("draws every pixel once, with all lamps and boxes", () => {
    const draw = loadScene();
    for (const light of LIGHTS.filter(({ kind }) => kind !== "level")) {
      const { sprites, lighting } = recordFrame(() => draw(light, VIEW));
      assert.equal(sprites.length, 1);
      const { x, y, w, h } = sprites[0];
      assert.deepEqual([x, y, w, h], [0, 0, 800, 600]);
      const inSpace = light.boxes > 0;
      assert.equal(lighting.space?.lights.length ?? 0, inSpace ? light.lamps : 0);
      assert.equal(lighting.space?.boxes.length ?? 0, light.boxes * 6);
      assert.equal(lighting.pointLights.length, inSpace ? 0 : light.lamps);
      assert.equal(lighting.gi.enabled, light.kind === "gi");
    }
    assert.equal(recordFrame(() => draw(NO_LIGHT, VIEW, 3)).sprites.length, 3);
  });

  it("draws a level tile by tile, with the same boxes and pictures in any light", () => {
    const draw = loadScene();
    for (const view of [VIEW, { width: 800, height: 1460 }, { width: 1280, height: 720 }]) {
      for (const boxes of [16, 64]) {
        const solids = levelOf(boxes, view);
        assert.equal(solids.length, boxes);
        const places = ({ sprites }: ReturnType<typeof recordFrame>) => sprites.map(({ x, y, w, h, depth, textureId }) => ({ x, y, w, h, depth, textureId }));
        const dark = recordFrame(() => draw({ kind: "level", lamps: 0, boxes }, view));
        assert.equal(dark.lighting.space, undefined);
        // Ground everywhere: the middle of a tile of 128 by 64 pixels belongs to every place
        const ground = dark.sprites.filter(({ w, h }) => w === 128 && h === 80);
        for (let i = 0; i < 400; i++) {
          const [x, y] = [(i % 20 + 0.5) / 20 * view.width, (Math.floor(i / 20) + 0.5) / 20 * view.height];
          assert.ok(ground.some((s) => Math.abs(x - s.x - 64) / 64 + Math.abs(y - s.y - 32) / 32 <= 1), `nothing at ${x}, ${y}`);
        }
        for (const lamps of [1, 4, 8]) {
          const lit = recordFrame(() => draw({ kind: "level", lamps, boxes }, view));
          assert.deepEqual(places(lit), places(dark));
          assert.ok(lit.sprites.every(({ inSpace, materialId }) => inSpace && materialId));
          const { lights } = lit.lighting.space!;
          assert.equal(lights.length, lamps);
          const inside = lights.filter(({ x, y, z }) => solids.some(({ area, bottom, top }) =>
            x > area.x0 && x < area.x1 && y > area.y0 && y < area.y1 && z > bottom && z < top));
          assert.deepEqual(inside, [], "a lamp in a box lights nothing");
        }
      }
    }
  });

  it("has every kind of light in the table once, besides what they are compared with", () => {
    const shown = ROWS.flatMap(({ lights }) => lights);
    const dark = LIGHTS.filter((light) => sameLight(light, darkOf(light)));
    assert.deepEqual(dark.map(nameOf), ["No light", "Level, 16 boxes", "Level, 64 boxes"]);
    assert.deepEqual([...dark, ...shown].map(nameOf).sort(), LIGHTS.map(nameOf).sort());
    assert.equal(new Set(LIGHTS.map(nameOf)).size, 40);
  });

  it("keeps the kinds of version 1, so that results can be compared", () => {
    assert.equal(LIGHTS.findIndex(({ kind }) => kind === "level"), 32);
    const { sprites, lighting } = recordFrame(() => loadScene()(TYPICAL, VIEW));
    // As written down from version 1
    assert.deepEqual([sprites.length, lighting.space!.lights[1].x, lighting.space!.boxes[0], lighting.space!.lights[0].intensity], [1, 675, 195, 4]);
  });

  it("compares a level with the same level in the dark", () => {
    const level = (lamps: number): Light => ({ kind: "level", lamps, boxes: 16 });
    const run: Run = { jobs: jobsOf(NO_LIGHT, level(0), level(4)), rounds: [[1, 3, 5], [1, 3, 5], [1, 3, 5]], growth: 1, seconds: 1 };
    assert.deepEqual([0, 1, 2].map((job) => costOf(run, job).ms), [1, 3, 2]);
  });

  for (const overhead of [0, 9]) {
    it(`finds the known times${overhead ? " behind a delay that is the same for any work" : ""}`, async () => {
      const { meter, options } = pretend({ overhead });
      const run = await measure(jobsOf(NO_LIGHT, rays(16), rays(64)), meter, options);
      const costs = [0, 1, 2].map((job) => costOf(run, job).ms);
      [0.4, 0.64, 2.56].forEach((expected, i) => assert.ok(Math.abs(costs[i] - expected) < 1e-9, `${costs[i]} is not ${expected}`));
      assert.ok(Math.abs(run.growth - 1) < 1e-9);
      assert.ok(Math.abs(slowdown(run) - 1) < 1e-9);
      assert.ok(run.seconds < 5.2);
      assert.deepEqual(warnings(run, { stopped: false, interruptions: 0 }), []);
    });
  }

  it("mixes the order, and plays every picture in every round", async () => {
    const { meter, options, log } = pretend();
    const jobs = jobsOf(...LIGHTS);
    const { rounds } = await measure(jobs, meter, options);
    assert.ok(rounds.length >= MIN_ROUNDS && rounds.length <= MAX_ROUNDS);
    const orders = rounds.map((_, r) => log.slice(log.length - (r + 1) * 40, log.length - r * 40));
    for (const order of orders) assert.equal(new Set(order).size, 40);
    assert.equal(new Set(orders.map((order) => order.join())).size, rounds.length);
  });

  it("leaves out what would keep the chip busy for too long, and still finishes its rounds", async () => {
    const { meter, options, log } = pretend({ scale: 100 }); // 40 ms for a picture, and 1 ms for each lamp and box
    const run = await measure(jobsOf(...LIGHTS), meter, options);
    assert.equal(run.rounds.length, MIN_ROUNDS);
    const timed = (light: Light) => !Number.isNaN(costOf(run, LIGHTS.findIndex((other) => nameOf(other) === nameOf(light))).ms);
    assert.ok(timed(rays(64, 4)) && timed(rays(256, 1)));
    assert.ok(!timed(rays(64, 8)) && !timed(rays(256, 4)));
    assert.ok(!log.includes(nameOf(rays(256, 8))));
  });

  it("does not repeat a picture that was too slow, and tries nothing larger of its kind", async () => {
    const { meter, options, log } = pretend({ scale: 1200 }); // 480 ms for a picture, and 528 with one lamp and four boxes
    const run = await measure(jobsOf(NO_LIGHT, rays(4, 1), rays(4, 4), rays(16, 1)), meter, options);
    assert.ok(Math.abs(costOf(run, 0).ms - 480) < 1e-6);
    assert.ok([1, 2, 3].every((job) => Number.isNaN(costOf(run, job).ms)));
    assert.equal(log.filter((name) => name === nameOf(rays(4, 1))).length, 2);
    assert.ok(!log.includes(nameOf(rays(4, 4))) && !log.includes(nameOf(rays(16, 1))));
  });

  it("notices a chip that gets slower, and compares only within a round", async () => {
    const { meter, options } = pretend({ slower: 0.002 });
    const run = await measure(jobsOf(NO_LIGHT, rays(16)), meter, options);
    assert.ok(slowdown(run) > 1.03, String(slowdown(run)));
    const hot: Run = { jobs: jobsOf(NO_LIGHT, TYPICAL), rounds: [[1, 3], [1.5, 4], [2, 6]], growth: 1, seconds: 1 };
    assert.equal(costOf(hot, 1).ms, 2.5); // 2, 2.5 and 4
    assert.equal(slowdown(hot), 2);
    const lucky: Run = { ...hot, rounds: [[1, NaN], [1.5, 4], [2, NaN]] };
    assert.ok(Number.isNaN(costOf(lucky, 1).ms));
    assert.match(warnings(hot, { stopped: false, interruptions: 0 })[0], /100% slower/);
  });

  it("does not trust time that does not grow with the work", async () => {
    const { options } = pretend();
    let clock = 0;
    const display: Meter = { overhead: false, maxCopies: 8, target: 15, longest: 500, time: async () => { clock += 0.0167; return 16.7; } };
    const run = await measure(jobsOf(NO_LIGHT, TYPICAL), display, { ...options, now: () => clock });
    assert.ok(run.growth < 0.4);
    assert.match(warnings(run, { stopped: false, interruptions: 0 }).join(), /Do not trust/);
  });

  it("stops when it is asked to, and keeps the rounds that it has", async () => {
    const { meter, options } = pretend();
    let left = 60;
    const run = await measure(jobsOf(NO_LIGHT, TYPICAL), meter, { ...options, stopped: () => left-- < 0 });
    assert.ok(run.rounds.length < MAX_ROUNDS);
    assert.match(warnings(run, { stopped: true, interruptions: 0 })[0], /stopped early/);
  });

  it("says it in words and as text", () => {
    const run: Run = { jobs: jobsOf(NO_LIGHT, TYPICAL, rays(256, 8)), rounds: [[0.5, 2.6, NaN], [0.5, 2.8, NaN], [0.5, 2.4, NaN]], growth: 0.99, seconds: 55 };
    assert.equal(sentence(run, 0), "Rays with 16 boxes and 4 lamps cost 2.1 ms of the 16.7 ms that a frame has.");
    const sizes = [{ name: "This screen", width: 1080, height: 2092, viewport: { width: 800, height: 1550 } }];
    const text = reportText(run, { device: "Phone", gpu: "chip", browser: "Browser 1", method: "Timed.", stopped: false, interruptions: 0, sizes });
    assert.match(text, /This screen: 1080x2092 pixels, the game sees 800x1550\nnone 0\.50±0\.00\n/);
    assert.match(text, /\nrays 16 boxes: -  2\.1±0\.10  -\n/);
    assert.match(text, /\nrays 256 boxes: -  -  -\nlevel 16 boxes: -  -  -\nlevel 64 boxes: -  -  -$/);
    assert.match(text, /3 rounds in 55 s\. Three times the pictures took 2\.97 times as long/);
    assert.equal(sentence({ ...run, rounds: [[0.5, 30, NaN]] }, 0), "Rays with 16 boxes and 4 lamps cost 29.5 ms. That is more than the 16.7 ms that a frame has.");
    assert.match(sentence({ ...run, rounds: [[0.5, NaN, NaN]] }, 0), /were not timed/);
    assert.deepEqual([0.004, -0.001, 0.996, 9.96, 123.4, NaN].map(formatMs), ["0.00", "0.00", "1.0", "10.0", "123", "–"]);
  });

  it("compares loops within one run, each with the same picture without light", () => {
    // Each fits the shader of today, and only the first one is that shader
    const codes = ALL_LOOPS.map(({ change }) => change(shaders.space_light));
    assert.equal(codes[0], shaders.space_light);
    assert.equal(new Set(codes).size, ALL_LOOPS.length);
    assert.throws(() => LOOPS[1].change(codes[1]), /has to have this once/);

    const jobs: Job[] = [{ size: 0, light: NO_LIGHT }, ...LOOPS.map(({ name }) => ({ size: 0, light: LOOP_LIGHTS[0], loop: name }))];
    const run: Run = { jobs, rounds: [1, 2, 4].map((heat) => [0.5, 15, 12.3, 12.5, 12].map((ms) => ms * heat)), growth: 1, seconds: 55 };
    assert.equal(loopSentence(run), 'Rays, 16 boxes, 4 lamps: "both" is the fastest with 23.0 ms. The engine takes 29.0, and took 23.6 before.');
    const sizes = [{ name: "This screen", width: 1290, height: 2355, viewport: { width: 800, height: 1460 } }];
    const text = loopText(run, { device: "Phone", gpu: "chip", browser: "Browser 1", method: "Timed.", stopped: false, interruptions: 0, sizes });
    assert.match(text, /\nboxes×lamps: now  before  whole  both\nrays 16×4: 29\.0±10\.9 /);
    assert.match(text, /\nlevel 64×4: -  -  -  -$/);
    // The chip got four times as slow, and the parts are the same in every round
    assert.match(text, /\nrays 16×4: 1\.229±0\.000  1\.000±0\.000  1\.017±0\.000  0\.975±0\.000\n/);
  });

  it("takes the middle of a list", () => {
    assert.equal(median([3, 1, NaN, 2]), 2);
    assert.equal(quantile([0, 10], 0.25), 2.5);
    assert.ok(Number.isNaN(median([])));
  });
});
