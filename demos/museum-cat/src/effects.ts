/** What the player sees of events: rings of sound, broken pieces, shaking. It lives beside the game and decides nothing. */
import type { EventOf } from "../../../runtime/sim/index.ts";
import { spaceToPixels } from "../../../runtime/spatial/index.ts";
import { shakeCamera } from "../../../runtime/tweening/index.ts";
import { drawLine, drawTriangle, rgb, withAlpha } from "../../../runtime/ui/index.ts";
import type { Color } from "../../../runtime/ui/index.ts";
import { VIEW } from "./config.ts";
import { drawPuff } from "./dust.ts";
import type { game } from "./game.ts";
import type { Noise } from "./state.ts";

type Ring = Readonly<{ x: number; y: number; reach: number; what: Noise }>;
type Bit = { x: number; y: number; z: number; floor: number; vx: number; vy: number; vz: number; spin: number; turn: number; color: Color; size: number };

export type Effects = {
  rings: (Ring & { age: number })[];
  bits: (Bit & { age: number })[];
  /** Clouds of dust, from paws and from porcelain. */
  puffs: { x: number; y: number; z: number; vx: number; vy: number; size: number; age: number }[];
  /** Seconds since each guard last heard something or saw the cat, for a bubble that pops up. */
  surprised: Map<string, number>;
  /** Seconds since the last pat, and which vase wobbles from it. */
  wobble: { vase: string; age: number };
};

export const createEffects = (): Effects => ({ rings: [], bits: [], puffs: [], surprised: new Map(), wobble: { vase: "", age: 9 } });

const RINGS: Readonly<Record<Noise, { color: Color; thick: number; alpha: number; time: number }>> = {
  steps: { color: rgb(196, 214, 255), thick: 1.4, alpha: 0.4, time: 0.45 },
  scrape: { color: rgb(196, 214, 255), thick: 1.8, alpha: 0.65, time: 0.45 },
  meow: { color: rgb(255, 178, 206), thick: 2.6, alpha: 0.9, time: 0.75 },
  crash: { color: rgb(255, 238, 190), thick: 4, alpha: 0.95, time: 0.8 },
  click: { color: rgb(255, 226, 140), thick: 2, alpha: 0.8, time: 0.6 },
  bark: { color: rgb(255, 186, 120), thick: 3, alpha: 0.9, time: 0.65 },
};
const PORCELAIN = [rgb(244, 244, 250), rgb(206, 214, 238), rgb(66, 100, 190)];
/** Seconds until a piece has slid to rest and is one of those in the picture of the shards. */
const BIT_LIFE = 1.5;
const PUFF_LIFE = 0.7;

/** Takes in the events of a tick. */
export function noteEvents(effects: Effects, events: readonly EventOf<typeof game>[]): void {
  for (const event of events) {
    switch (event.type) {
      case "noise":
        effects.rings.push({ x: event.x, y: event.y, reach: event.reach, what: event.what, age: 0 });
        break;
      case "heard":
      case "spotted":
        effects.surprised.set(event.guard, 0);
        break;
      case "patted":
        effects.wobble = { vase: event.vase, age: 0 };
        break;
      case "broke":
        shakeCamera(5, 0.3);
        for (let i = 0; i < 26; i++) {
          const angle = i * 2.4, speed = 40 + ((i * 37) % 90);
          effects.bits.push({
            x: event.x, y: event.y, z: event.z + 6, floor: event.z, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed, vz: 90 + ((i * 53) % 110),
            spin: ((i % 5) - 2) * 7, turn: i, color: PORCELAIN[i % 3], size: 2.2 + (i % 4) * 0.8, age: (i % 6) * -0.01,
          });
        }
        puffs(effects, event, 7, 13);
        break;
      case "landed":
        puffs(effects, event, 4, 7);
        break;
      case "restarted":
      case "entered":
        Object.assign(effects, createEffects());
        break;
    }
  }
}

function puffs(effects: Effects, { x, y, z }: { x: number; y: number; z: number }, many: number, size: number): void {
  for (let i = 0; i < many; i++) {
    const angle = (i / many) * 2 * Math.PI + 0.4;
    effects.puffs.push({ x: x + Math.cos(angle) * 5, y: y + Math.sin(angle) * 5, z: z + 3, vx: Math.cos(angle) * size * 3, vy: Math.sin(angle) * size * 3, size, age: 0 });
  }
}

export function updateEffects(effects: Effects, dt: number): void {
  for (const ring of effects.rings) ring.age += dt;
  effects.rings = effects.rings.filter(({ age, what }) => age < RINGS[what].time);
  for (const bit of effects.bits) {
    bit.age += dt;
    bit.turn += bit.spin * dt;
    if (bit.vz === 0) continue;
    bit.x += bit.vx * dt;
    bit.y += bit.vy * dt;
    bit.z = Math.max(bit.floor, bit.z + bit.vz * dt);
    bit.vz -= 520 * dt;
    if (bit.z > bit.floor || bit.vz > 0) continue;
    // It hops, lower each time, until it lies still.
    bit.vz = bit.vz < -60 ? bit.vz * -0.38 : 0;
    bit.vx *= 0.5; bit.vy *= 0.5; bit.spin *= bit.vz === 0 ? 0 : 0.6;
  }
  for (const puff of effects.puffs) {
    puff.age += dt;
    const slower = Math.exp(-4 * dt);
    puff.x += puff.vx * dt; puff.y += puff.vy * dt; puff.z += 9 * dt;
    puff.vx *= slower; puff.vy *= slower;
  }
  effects.puffs = effects.puffs.filter(({ age }) => age < PUFF_LIFE);
  effects.bits = effects.bits.filter(({ age }) => age < BIT_LIFE);
  for (const [guard, age] of effects.surprised) effects.surprised.set(guard, age + dt);
  effects.wobble.age += dt;
}

/** A ring grows to where the noise can be heard. A guard who stands outside of it has heard nothing. */
export function drawRings({ rings }: Effects, layer: number): void {
  for (const { x, y, reach, what, age } of rings) {
    const { color, thick, alpha, time } = RINGS[what];
    const t = age / time;
    const radius = reach * (1 - (1 - t) ** 2.2);
    const paint = withAlpha(color, alpha * Math.min(1, (1 - t) * 2.2));
    const sides = 72;
    let from = spaceToPixels(x + radius, y, 0, VIEW);
    for (let i = 1; i <= sides; i++) {
      const angle = (i / sides) * 2 * Math.PI;
      const to = spaceToPixels(x + Math.cos(angle) * radius, y + Math.sin(angle) * radius, 0, VIEW);
      drawLine(from.x, from.y, to.x, to.y, { color: paint, thickness: thick, layer });
      from = to;
    }
  }
}

export function drawPuffs({ puffs }: Effects, layer: number): void {
  for (const puff of puffs) drawPuff(puff, puff.size, puff.age / PUFF_LIFE, layer);
}

/** Splinters: each a small triangle with a shape of its own. */
export function drawBits({ bits }: Effects, layer: number): void {
  bits.forEach(({ x, y, z, size, color, turn, age }, i) => {
    const at = spaceToPixels(x, y, z, VIEW);
    const corner = (k: number): [number, number] => {
      const angle = turn + k * 2.1 + (i % 3) * 0.3 * k, far = size * (k === 0 ? 1.25 : 0.75 + ((i * 7 + k) % 4) * 0.12);
      return [at.x + Math.cos(angle) * far, at.y + Math.sin(angle) * far * 0.8];
    };
    drawTriangle(...corner(0), ...corner(1), ...corner(2), { color: withAlpha(color, Math.min(1, (BIT_LIFE - age) * 3)), layer });
  });
}
