import type { BoneOffset } from "./types.ts";
import type { Stance } from "./puppet.ts";

/** Where a puppet is on the way to a stance, and how fast each part moves. Plain data. Begin with `REST`. */
export type Motion = Readonly<{ stance: Stance; speeds: Readonly<Record<string, Readonly<Record<string, number>>>> }>;
export const REST: Motion = { stance: {}, speeds: {} };

/** How something follows. */
export type Follow = Readonly<{
  /** Seconds until most of the way is done. 0 is there at once, such as a foot on the ground. Default: 0.12. */
  time?: number;
  /** 0 stops at its goal. 0.7 swings around it for a while, such as a tail or a hat. Default: 0. */
  bounce?: number;
}>;

/** Where a part is that a stance does not mention. */
const restOf = (channel: string) => (channel === "scaleX" || channel === "scaleY" ? 1 : 0);

/**
 * Go toward a stance. Every part is drawn to its goal like something on a spring, so a character goes over from anything
 * into anything else, and nothing has to be blended by hand. The same steps give the same motion.
 *
 * @param motion - From the last call, or `REST`.
 * @param goal - Where it should stand now. It can be another one in every frame.
 * @param dt - Seconds since the last call.
 * @param options - `bones` is for those that follow in another way.
 *
 * @example
 * motion = followStance(motion, crouch, dt, { time: 0.1, bones: { tail: { bounce: 0.7, time: 0.3 } } });
 */
export function followStance(motion: Motion, goal: Stance, dt: number, options: Follow & Readonly<{ bones?: Readonly<Record<string, Follow>> }> = {}): Motion {
  const stance: Record<string, Record<string, number>> = {};
  const speeds: Record<string, Record<string, number>> = {};
  for (const id of new Set([...Object.keys(motion.stance), ...Object.keys(goal)])) {
    const own = options.bones?.[id];
    const { time = options.time ?? 0.12, bounce = options.bounce ?? 0 } = own ?? {};
    // With this, 95 % of the way is done after `time`
    const pull = 4.75 / Math.max(time, 1e-6);
    const damping = 1 - Math.min(0.95, Math.max(0, bounce));
    const [now, to] = [(motion.stance[id] ?? {}) as Record<string, number>, (goal[id] ?? {}) as Record<string, number>];
    const [values, moving]: Record<string, number>[] = [{}, {}];
    for (const channel of new Set([...Object.keys(now), ...Object.keys(to)])) {
      const target = to[channel] ?? restOf(channel);
      const value = now[channel] ?? restOf(channel);
      if (time <= 0) {
        values[channel] = target;
        continue;
      }
      // Solved for the end of the step, so it cannot fly apart when a frame takes long
      const speed = ((motion.speeds[id]?.[channel] ?? 0) + dt * pull * pull * (target - value)) / (1 + 2 * damping * pull * dt + pull * pull * dt * dt);
      const next = value + speed * dt;
      // What is back at rest is forgotten, or every channel ever used would be calculated for good
      if (to[channel] === undefined && Math.abs(next - target) < 1e-4 && Math.abs(speed) < 1e-3) continue;
      values[channel] = next;
      moving[channel] = speed;
    }
    if (Object.keys(values).length) [stance[id], speeds[id]] = [values, moving];
  }
  return { stance: stance as Record<string, BoneOffset>, speeds };
}

/**
 * Where a foot is in a walk, for the last bone of a limb in a {@link Stance}. While it stands, it goes back exactly as fast
 * as the body goes forward, so it does not slide over the ground.
 *
 * @param way - How far the character has come, in units. Count what it really moved, not the time.
 * @param step.stride - How far it comes until the same foot is where it was.
 * @param step.begin - Which part of the stride this foot is ahead, from 0 to 1: 0 and 0.5 for two legs.
 * @param step.lift - How high the foot goes.
 * @param step.stands - Which part of the time it is on the ground. A walk has more than half, and a run less. Default: 0.6.
 * @param step.faces - 1 for a painting that looks to the right, and -1 to the left. Default: 1.
 *
 * @example
 * const step = { stride: 120, lift: 18 };
 * const goal = { near: stepFoot(hero.walked, step), far: stepFoot(hero.walked, { ...step, begin: 0.5 }) };
 */
export function stepFoot(way: number, step: Readonly<{ stride: number; lift: number; begin?: number; stands?: number; faces?: 1 | -1 }>): { x: number; y: number; rotation: number } {
  const { stride, lift, begin = 0, stands = 0.6, faces = 1 } = step;
  const turns = way / stride + begin;
  const part = turns - Math.floor(turns);
  const half = stride * stands / 2;
  if (part < stands) return { x: (half - 2 * half * part / stands) * faces, y: 0, rotation: 0 };
  const air = (part - stands) / (1 - stands);
  const up = Math.sin(air * Math.PI);
  // The heel leaves first, and the toes come up before it lands
  return { x: (-half + 2 * half * air * air * (3 - 2 * air)) * faces, y: -lift * up * (1.25 - 0.5 * air), rotation: up * (0.75 * (1 - air) - 0.25 * air) * faces };
}
