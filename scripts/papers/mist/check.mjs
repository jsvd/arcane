// Node 24. Plays the mist demo in Chromium with software rendering: does it react, do fingers work, does its cost grow
// as it should, and how does it look?
//
//   node scripts/papers/mist/check.mjs [folder for pictures]
//
// Its times say nothing about a real graphics chip. Needs Chromium, as check-browser.mjs. Three to six minutes.
import assert from "node:assert/strict";
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { buildBrowser } from "../../../runtime/browser/build.mjs";
import { launch, serve, SOFTWARE_GPU } from "../../../runtime/browser/chrome.mjs";

const folder = process.argv[2];
if (folder) mkdirSync(folder, { recursive: true });
const { files } = buildBrowser({ entry: join(import.meta.dirname, "index.ts"), title: "Mist in the gatehouse" });
const site = await serve({ "/mist/": files });
const chrome = await launch(SOFTWARE_GPU);

/** Open the page with its clock stopped. */
async function open(options) {
  const tab = await chrome.open(options);
  await tab.go(`${site.url}/mist/`);
  await tab.until("window.mistDemo || document.querySelector('.error')");
  assert.deepEqual(tab.log.filter((line) => !line.startsWith("warning")), []);
  await tab.evaluate("mistDemo.byHand()");
  const play = (steps) => tab.evaluate(`mistDemo.play(${steps}); mistDemo.device.queue.onSubmittedWorkDone().then(() => 1)`);
  const save = async (name, clip) => {
    if (!folder) return;
    await tab.frames(2);
    const { data } = await tab.call("Page.captureScreenshot", { format: "png", ...(clip && { clip: { ...clip, scale: 1 } }) });
    writeFileSync(join(folder, `${name}.png`), Buffer.from(data, "base64"));
  };
  return { ...tab, play, save };
}

/** Read the grid in the page: the mean amount of mist and the mean speed of the air around a point of the floor. */
const READ = `
  const read = async (mist = mistDemo.mist) => {
    const { device } = mistDemo, row = Math.ceil(mist.cells * 8 / 256) * 256;
    const buffer = device.createBuffer({ size: row * mist.cells, usage: 9 });
    const encoder = device.createCommandEncoder();
    encoder.copyTextureToBuffer({ texture: mist.flow }, { buffer, bytesPerRow: row }, [mist.cells, mist.cells]);
    device.queue.submit([encoder.finish()]);
    await buffer.mapAsync(1);
    const numbers = new Float16Array(buffer.getMappedRange().slice(0));
    return (x, y, radius) => {
      let count = 0, amount = 0, speed = 0;
      for (let cy = 0; cy < mist.cells; cy++) for (let cx = 0; cx < mist.cells; cx++) {
        const size = 320 / mist.cells;
        if (Math.hypot((cx + 0.5) * size - x, (cy + 0.5) * size - y) > radius) continue;
        const at = cy * row / 2 + cx * 4;
        count++, amount += numbers[at + 2], speed += Math.hypot(numbers[at], numbers[at + 1]);
      }
      return { amount: amount / count, speed: speed / count };
    };
  };`;
/** The process of our browser that draws. Others may run browsers on the same computer. Linux only. */
function findGpu() {
  const parentOf = (pid) => Number(/^PPid:\s*(\d+)/m.exec(readFileSync(`/proc/${pid}/status`, "utf8"))[1]);
  for (const pid of readdirSync("/proc").filter((name) => /^\d+$/.test(name))) {
    try {
      if (!readFileSync(`/proc/${pid}/cmdline`, "utf8").includes("--type=gpu-process")) continue;
      for (let at = Number(pid); at > 1; at = parentOf(at)) if (at === process.pid) return pid;
    } catch {
      // It ended while we looked
    }
  }
  throw new Error("The graphics process of Chromium was not found");
}
/** Milliseconds of the processor that a process has used, in steps of 10. */
const processorTime = (pid) => {
  const numbers = readFileSync(`/proc/${pid}/stat`, "utf8").replace(/^.*\) /, "").split(" ");
  return (Number(numbers[11]) + Number(numbers[12])) * 10;
};
const near = (value, low, high, what) => {
  console.log(`${what}: ${value.toFixed(2)}, expected ${low} to ${high}`);
  assert.ok(value >= low && value <= high, what);
};

try {
  // --- Does the air react? A body walks along y = 260 on a grid of its own ---
  {
    const tab = await open({ width: 660, height: 700 });
    const { before, cleared, later, ignored, gust, control } = await tab.evaluate(`(async () => { ${READ}
      const walk = async (push) => {
        const mist = mistDemo.createMist({});
        const body = (x, vx) => [{ x, y: 260, vx, vy: 0, radius: 21, push }];
        for (let i = 0; i < 30; i++) mist.step([], null);
        const before = (await read(mist))(150, 260, 10).amount;
        for (let x = 60; x < 200; x += 2) mist.step(body(x, 120), null);
        const cleared = (await read(mist))(170, 260, 10).amount;
        for (let i = 0; i < 480; i++) mist.step([], null);
        return { before, cleared, later: (await read(mist))(170, 260, 10).amount };
      };
      // A gust in front of the low wall, which is 16 units thick, and the same one where no wall is
      const blow = async (y) => {
        const mist = mistDemo.createMist({});
        for (let i = 0; i < 9; i++) mist.step([], { x: 112, y, reach: 20, power: 16 });
        return (await read(mist))(152, y, 6).speed;
      };
      const push = await walk(1), none = await walk(0);
      return { ...push, ignored: none.cleared, gust: await blow(128), control: await blow(262) };
    })()`);
    near(before, 0.9, 1.05, "mist before anyone walks");
    near(cleared, 0, 0.35, "mist just behind the body");
    near(later, 0.7, 1.05, "mist there after 8 more seconds");
    near(ignored, 0.9, 1.05, "mist behind a body that does not push");
    near(gust / control, 0, 0.45, "speed of a gust behind the wall, as part of that without a wall");

    // --- What it costs, in proportion ---
    // The page takes the time that passes, which means little while others use this computer. Software rendering is
    // work of the processor, so here its own time counts
    const pid = findGpu();
    const cost = {};
    for (const [name, options, work, copies] of [
      ["air", {}, "run", 40], ["air, four times the cells", { cells: 240 }, "run", 10], ["air, twice the rounds", { rounds: 32 }, "run", 20],
      ["picture", {}, "paint", 20], ["picture, four times the dots", { dot: 1 }, "paint", 5], ["air again", {}, "run", 40],
    ]) {
      await tab.evaluate(`(async () => {
        const mist = mistDemo.prepare(mistDemo.createMist(${JSON.stringify(options)}));
        window.go = async (copies) => {
          const encoder = mistDemo.device.createCommandEncoder();
          for (let i = 0; i < copies; i++) mist.${work}(encoder);
          mistDemo.device.queue.submit([encoder.finish()]);
          await mistDemo.device.queue.onSubmittedWorkDone();
        };
        await go(2); // Compiles the shaders
      })()`);
      const start = processorTime(pid);
      for (let i = 0; i < 3; i++) await tab.evaluate(`go(${copies})`);
      cost[name] = (processorTime(pid) - start) / (copies * 3);
    }
    console.log("milliseconds of this processor, which say nothing about a phone:", cost);
    near(cost["air, four times the cells"] / cost.air, 3, 5, "four times the cells");
    near(cost["air, twice the rounds"] / cost.air, 1.2, 1.95, "twice the rounds, which are 16 of 19 passes");
    near(cost["picture, four times the dots"] / cost.picture, 3, 5, "four times the dots");
    near(cost["air again"] / cost.air, 0.8, 1.25, "the same again");
    assert.deepEqual(tab.log.filter((line) => !line.startsWith("warning")), []);
    await tab.close();
  }

  // --- The difference, in pictures ---
  {
    const tab = await open({ width: 700, height: 660 });
    const { width, height } = await tab.evaluate("(({ width, height }) => ({ width, height }))(document.querySelector('.stage').getBoundingClientRect())");
    const clip = { x: 0, y: 0, width, height };
    await tab.play(150);
    for (const name of ["a", "b", "c"]) {
      await tab.play(36);
      for (const kind of ["none", "plain", "flows"]) {
        await tab.evaluate(`mistDemo.choose("${kind}"); mistDemo.play(0)`);
        await tab.save(`${name}-${kind}`, clip);
      }
    }
    await tab.close();
  }

  // --- A phone: fingers walk, and the switch is large enough ---
  {
    const phone = await open({ width: 390, height: 844, scale: 3, touch: true });
    await phone.play(60);
    const { left, top, width, height } = await phone.evaluate("(({ left, top, width, height }) => ({ left, top, width, height }))(document.querySelector('.stage').getBoundingClientRect())");
    const finger = { x: left + width * 0.72, y: top + height * 0.53 };
    const hero = () => phone.evaluate("({ x: mistDemo.scene.hero.x, y: mistDemo.scene.hero.y, playing: mistDemo.scene.playing })");
    const start = await hero();
    assert.equal(start.playing, false);
    await phone.touches("touchStart", [finger]);
    await phone.play(90);
    const there = await hero();
    await phone.touches("touchEnd", []);
    console.log("a finger moves the hero", start, there);
    assert.ok(there.playing && Math.hypot(there.x - start.x, there.y - start.y) > 60);
    await phone.save("phone");
    const buttons = await phone.evaluate("[...document.querySelectorAll('#mist button')].map((b) => (({ x, y, width, height }) => ({ text: b.textContent, x: x + width / 2, y: y + height / 2, width, height }))(b.getBoundingClientRect()))");
    for (const { text, width, height } of buttons) assert.ok(width >= 48 && height >= 48, `"${text}" is ${width} x ${height}`);
    const plain = buttons.find(({ text }) => text === "Ignores you");
    await phone.touches("touchStart", [plain]);
    await phone.touches("touchEnd", []);
    await phone.until("document.querySelector('#mist button[aria-pressed=true]').textContent === 'Ignores you'");
    const [wide, high] = await phone.evaluate("[document.documentElement.scrollWidth, document.documentElement.scrollHeight]");
    assert.ok(wide <= 390 && high <= 844, `the page is ${wide} x ${high}`);
    assert.deepEqual(phone.log.filter((line) => !line.startsWith("warning")), []);
    await phone.close();
  }
  {
    const sideways = await open({ width: 844, height: 390, scale: 3, touch: true });
    await sideways.play(90);
    await sideways.save("phone-sideways");
    await sideways.close();
  }

  // --- As a player gets it: the clock runs, and the page can time this device ---
  {
    const tab = await chrome.open({ width: 390, height: 844 });
    await tab.go(`${site.url}/mist/`);
    await tab.until("window.mistDemo?.mist.steps > 20", "the mist to move alone", 120);
    await tab.evaluate("[...document.querySelectorAll('#mist button')].find(({ textContent }) => textContent === 'Time it').click()");
    console.log(await tab.until("/^On this device: [\\d.]+ ms .* [\\d.]+ ms/.test(document.querySelector('#mist .small').textContent) && document.querySelector('#mist .small').textContent", "a time", 180));
    const { steps } = await tab.evaluate("({ steps: mistDemo.mist.steps })");
    await tab.until(`mistDemo.mist.steps > ${steps}`, "the mist to go on", 60);
    assert.deepEqual(tab.log.filter((line) => !line.startsWith("warning")), []);
    await tab.close();
  }
  console.log("ok", chrome.version);
} finally {
  await chrome.close();
  await site.close();
}
