/** How the fox moves over the ground, and how it stands while it does that. No drawing, so tests can ask where a foot is. */
import { REST, followStance, stepFoot } from "../../runtime/rig/index.ts";
import type { Motion, Stance } from "../../runtime/rig/index.ts";

export type Keys = Readonly<{ right: number; run: boolean; jump: boolean; down: boolean }>;
export type Fox = Readonly<{
  x: number;
  /** Above the ground. */
  up: number;
  vx: number;
  vy: number;
  /** 1 looks to the right, as the painting does. */
  faces: 1 | -1;
  /** How far it has walked, for its feet. */
  way: number;
  /** Seconds since it began, and since somebody last pressed something. */
  time: number;
  idle: number;
  /** 1 right after landing, and then less. */
  landed: number;
  motion: Motion;
}>;

export const newFox = (x: number): Fox => ({ x, up: 0, vx: 0, vy: 0, faces: 1, way: 0, time: 0, idle: 0, landed: 0, motion: REST });

const WALK = 150, RUN = 430, JUMP = 560, FALL = 1500;

export function moveFox(fox: Fox, keys: Keys, dt: number): Fox {
  const onGround = fox.up === 0;
  const goal = keys.down && onGround ? 0 : keys.right * (keys.run ? RUN : WALK);
  const vx = fox.vx + (goal - fox.vx) * Math.min(1, dt * (onGround ? 9 : 3));
  let vy = onGround ? (keys.jump ? JUMP : 0) : fox.vy - FALL * dt;
  let up = Math.max(0, fox.up + vy * dt);
  const lands = !onGround && up === 0;
  if (up === 0) vy = 0;
  const faces = keys.right ? keys.right as 1 | -1 : fox.faces;
  const moved = {
    ...fox, x: fox.x + vx * dt, up, vx, vy, faces, way: fox.way + vx * faces * dt, time: fox.time + dt,
    idle: keys.right || keys.jump || keys.down ? 0 : fox.idle + dt,
    landed: lands ? 1 : Math.max(0, fox.landed - dt * 5),
  };
  const fast = Math.abs(vx) > WALK * 1.4;
  const planted = up === 0 && Math.abs(vx) > 12 ? { time: 0.02 } : { time: 0.12 };
  return {
    ...moved,
    motion: followStance(fox.motion, stanceOf(moved, keys), dt, {
      time: fast ? 0.09 : 0.16,
      bones: {
        tail1: { time: 0.3, bounce: 0.5 }, tail2: { time: 0.36, bounce: 0.6 }, tail3: { time: 0.42, bounce: 0.65 },
        "near-front-foot": planted, "far-front-foot": planted, "near-hind-foot": planted, "far-hind-foot": planted,
      },
    }),
  };
}

const wave = (time: number, long: number, begin = 0) => Math.sin((time / long + begin) * Math.PI * 2);

/** Only the goal. followStance() goes there, so nothing here has to fit to what came before. */
export function stanceOf({ up, vx, vy, way, time, idle, landed }: Fox, keys: Keys): Stance {
  const speed = Math.abs(vx);
  const breath = wave(time, 3.2);
  const tail = (much: number, long: number, lift = 0): Stance => ({
    tail1: { rotation: lift + wave(time, long) * much }, tail2: { rotation: wave(time, long, -0.14) * much * 1.3 }, tail3: { rotation: wave(time, long, -0.28) * much * 1.6 },
  });

  if (up > 0) { // Long on the way up, and the front feet reach for the ground on the way down
    const rises = Math.max(-1, Math.min(1, vy / JUMP));
    return {
      root: { rotation: -0.3 * rises, scaleX: 1.05 }, neck: { rotation: -0.1 + 0.25 * rises }, head: { rotation: 0.12 * rises },
      ...tail(0.05, 0.6, 0.35 * rises),
      "near-front-foot": { x: 34, y: -18 - 26 * rises, rotation: 0.5 * rises, hangs: 1 }, "far-front-foot": { x: 46, y: -24 - 26 * rises, rotation: 0.5 * rises, hangs: 1 },
      "near-hind-foot": { x: -34 * rises, y: -16, rotation: 0.7, hangs: 1 }, "far-hind-foot": { x: -22 * rises, y: -20, rotation: 0.7, hangs: 1 },
    };
  }
  if (keys.down) { // Ready to pounce: down in front, and the hips wiggle
    const wiggle = wave(time, 0.22);
    return {
      root: { y: 26 }, chest: { rotation: 0.16 }, hips: { y: -8, rotation: 0.1 + wiggle * 0.05 }, neck: { rotation: 0.35 }, head: { rotation: -0.42 },
      ...tail(0.25, 0.44, 0.35), "near-front-foot": { x: 20 }, "far-front-foot": { x: 30 }, "near-hind-foot": { x: 6 + wiggle * 2 },
    };
  }
  if (speed > 24) {
    const run = Math.max(0, Math.min(1, (speed - WALK) / (RUN - WALK)));
    const step = { stride: 110 + 150 * run, lift: 20 + 22 * run, stands: 0.62 - 0.3 * run };
    const foot = (walk: number, gallop: number) => stepFoot(way, { ...step, begin: walk + (gallop - walk) * Math.round(run) });
    const beat = way / step.stride;
    // Walking, the body goes up and down twice in each stride. Running, it folds and stretches once
    return {
      root: { y: 5 + 2.5 * wave(beat, 0.5) * (1 - run) + run * (6 + 9 * wave(beat, 1, 0.1)), rotation: 0.09 * run * wave(beat, 1, 0.35), scaleX: 1 + 0.05 * run * wave(beat, 1, 0.55) },
      chest: { rotation: 0.025 * wave(beat, 1) - 0.1 * run * wave(beat, 1, 0.55) }, hips: { rotation: 0.03 * wave(beat, 1, 0.5) + 0.12 * run * wave(beat, 1, 0.55) },
      neck: { rotation: 0.1 + 0.25 * run }, head: { rotation: -0.06 - 0.2 * run + 0.03 * wave(beat, 0.5) },
      ...tail(0.08 + 0.06 * run, step.stride / speed, 0.28 * run),
      "near-front-foot": foot(0.24, 0.5), "far-front-foot": foot(0.74, 0.6), "near-hind-foot": foot(0, 0), "far-hind-foot": foot(0.5, 0.1),
    };
  }
  if (idle > 5) { // It sits down: the hips go to the ground, and the hind feet come under it
    return {
      root: { y: 20, rotation: -0.42 }, hips: { rotation: -0.25 }, chest: { rotation: -0.1, scaleY: 1 + 0.01 * breath }, neck: { rotation: 0.35 }, head: { rotation: 0.12 + 0.05 * wave(time, 5) },
      ...tail(0.08, 2.6, 0.3), "near-hind-foot": { x: 44 }, "far-hind-foot": { x: 40 }, "near-front-foot": { x: -14 }, "far-front-foot": { x: -10 },
    };
  }
  const sniffs = idle > 1.6 && idle < 3.6 ? Math.sin((idle - 1.6) / 2 * Math.PI) : 0;
  return {
    root: { y: 2 + breath * 1.5 + 22 * landed + 8 * sniffs, scaleY: 1 - 0.06 * landed }, chest: { scaleY: 1 + 0.012 * breath, rotation: 0.12 * sniffs },
    neck: { rotation: 0.03 * breath + 0.95 * sniffs }, head: { rotation: 0.05 * wave(time, 4.1) - 0.05 * sniffs + 0.05 * sniffs * wave(time, 0.24) },
    ...tail(0.09, 2.2), "near-front-foot": { x: 14 * sniffs },
  };
}
