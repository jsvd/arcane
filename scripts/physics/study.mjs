// Times of physics. Node 24, from the repository root:
//   node scripts/physics/study.mjs times       a tick with 10, 100 and 500 bodies: the solver, the whole step, and with a recorder
//   node scripts/physics/study.mjs playground  a tick of the physics playground with 115 awake bodies
//
// The comparisons with Rust and WebAssembly are in the revision that docs/audits/physics-guarantees.md names.
import { cpus, loadavg } from "node:os";
import { solve } from "../../runtime/physics/solve.ts";
import { playground as playgroundRules } from "../../demos/physics-playground/playground.ts";
import { createRecorder, createWorld, step } from "../../runtime/sim/index.ts";
import { played, yard } from "./yard.ts";

/** Bodies, measured ticks and runs. */
const SIZES = [[10, 3_000, 5], [100, 300, 5], [500, 100, 5]];
/** Ticks before the measured ones. */
const WARM = 200;
const PARTS = 10;
/** Other programs only ever make it slower, so each part of a run counts with its fastest time. */
const fastest = (runs) => runs[0].reduce((sum, _, i) => sum + Math.min(...runs.map((parts) => parts[i])), 0) / runs[0].length;

/** Mean milliseconds of a tick in each tenth of a run. */
function measure(ticks, run) {
  for (let tick = 1; tick <= WARM; tick++) run(tick);
  return Array.from({ length: PARTS }, (_, part) => {
    const from = performance.now();
    for (let i = 1; i <= ticks / PARTS; i++) run(WARM + part * ticks / PARTS + i);
    return (performance.now() - from) / (ticks / PARTS);
  });
}

function times() {
  console.log(`${cpus().length} × ${cpus()[0].model}, Node ${process.version}, load ${loadavg()[0].toFixed(1)}. Milliseconds per tick, from tick ${WARM + 1} on`);
  for (const [bodies, ticks, runs] of SIZES) {
    const start = { seed: 1, options: { bodies } };
    let world = createWorld(yard, start);
    const worlds = Array.from({ length: WARM + ticks }, (_, i) => world = step(yard, world, played(i + 1, bodies)).world);
    const ways = {
      solver: () => (tick) => solve(worlds[tick - 1].state.physics, 1 / 60),
      step: () => {
        let world = createWorld(yard, start);
        return (tick) => { world = step(yard, world, played(tick, bodies)).world; };
      },
      "step, recorded": () => {
        const recorder = createRecorder(yard, start);
        return (tick) => recorder.record(step(yard, recorder.world, played(tick, bodies)));
      },
    };
    // The ways take turns, so that a busy moment does not hit only one
    const all = Array.from({ length: runs }, () => Object.values(ways).map((way) => measure(ticks, way())));
    console.log(`${bodies} bodies: ${Object.keys(ways).map((name, i) => `${name} ${fastest(all.map((run) => run[i])).toFixed(2)}`).join(", ")}`);
  }
}

/** What has to stay below 4 ms on the maintainer's computer: a whole tick with at least 100 awake bodies. */
function playground() {
  const [width, height] = [1200, 800];
  let world = createWorld(playgroundRules, { seed: 7, options: { width, height } });
  const times = [], counts = [];
  for (let tick = 0; tick < 3_000; tick++) {
    const things = world.state.physics.bodies.filter(({ kind }) => kind.type === "free");
    const awake = things.filter(({ asleep }) => !asleep).length;
    const actions = [];
    // Fill the room, and then kick at one spot after the other, so that nothing falls asleep
    if (things.length < 115 && tick % 3 === 0) {
      actions.push({ type: "spawn", thing: tick % 2 ? "box" : "ball", x: 60 + (tick * 97) % (width - 120), y: 60 + (tick * 31) % 200 });
    } else if (tick % 8 === 0) actions.push({ type: "kick", x: 60 + (tick * 53) % (width - 120), y: height - 60 - (tick * 17) % 120 });
    const from = performance.now();
    world = step(playgroundRules, world, actions).world;
    if (tick > 600 && awake >= 100) {
      times.push(performance.now() - from);
      counts.push(awake);
    }
  }
  times.sort((a, b) => a - b);
  const at = (part) => times[Math.floor((times.length - 1) * part)].toFixed(2);
  console.log(`${cpus()[0].model}, Node ${process.version} for ${process.platform} ${process.arch}. ${times.length} ticks with ` +
    `${Math.min(...counts)} to ${Math.max(...counts)} awake bodies: median ${at(0.5)} ms, 95% below ${at(0.95)} ms, slowest ${at(1)} ms, ` +
    `${times.filter((time) => time > 4).length} above 4 ms`);
}

const mode = { times, playground }[process.argv[2]];
if (!mode) {
  console.error("usage: node scripts/physics/study.mjs times|playground");
  process.exit(2);
}
mode();
