/** Which painted picture shows a figure for what it is doing, and the small things that show that it is alive: tail, eyelids, breath. */
import { drawSprite, uploadRgbaTexture } from "../../../runtime/rendering/index.ts";
import { spaceToPixels } from "../../../runtime/spatial/index.ts";
import { rgb } from "../../../runtime/ui/index.ts";
import { vaseInReach } from "./cat.ts";
import { CAT, DOG, MEOW, PAW, VIEW } from "./config.ts";
import { DIRECTIONS, STEPS } from "./frames.ts";
import { sideOf } from "./pictures.ts";
import type { Cat, Dog, Guard, State } from "./state.ts";

/** Pictures of the tail, from one side to the other. */
const TAILS = 4;
/** Shut for so many ticks. */
const LIDS = 8;

/** Not like a clock: every two to four seconds, and now and then twice in a row. */
export function isBlinking(clock: number): boolean {
  const round = Math.floor(clock / 210), at = clock % 210, start = 30 + ((round * 73) % 150);
  return (at >= start && at < start + LIDS) || (round % 3 === 1 && at >= start + 16 && at < start + 16 + LIDS);
}

/** Where the tail is, from 0 to 1. A quiet cat only flicks its tip now and then. One with a vase before it, or with a guard who stares, cannot keep it still. */
export function tailOf(time: number, excited: boolean): number {
  if (excited) return 0.5 + 0.5 * Math.sin(time * 11);
  const at = time % 4.6;
  return at < 1.5 ? Math.sin((at / 1.5) * Math.PI) ** 2 : at > 2.1 && at < 2.7 ? 0.6 * Math.sin(((at - 2.1) / 0.6) * Math.PI) : 0;
}

export function catPicture(state: State, time: number): string {
  const { cat, phase, clock } = state;
  if (cat.asleep) return `cat.sleep.${Math.floor(time * 0.9) % 2}`;
  const side = sideOf(cat);
  if (phase === "caught") return `cat.scared.0.${side}`;
  if (cat.jump) return `cat.jump.${cat.jump.tick < cat.jump.ticks * (cat.jump.to.z > cat.jump.from.z ? 0.7 : 0.4) ? 0 : 1}.${side}`;
  if (cat.pace !== "still") {
    const rounds = cat.pace === "walk" ? 2 : 3;
    return `cat.${cat.pace}.${Math.floor((cat.stride / CAT.stride) * rounds * STEPS) % STEPS}.${side}`;
  }
  if (cat.paw > PAW.rest - 13) return `cat.paw.0.${side}`;
  if (cat.voice > MEOW.rest - 30) return `cat.meow.0.${side}`;
  const excited = vaseInReach(state) !== null || state.guards.some(({ notice }) => notice > 0);
  const tail = (sweep: number): number => Math.min(TAILS - 1, Math.floor(sweep * TAILS));
  if (cat.idle < 45) return `cat.stand.${tail(0.5 + 0.5 * Math.sin(time * (excited ? 11 : 2.6)))}.${side}`;
  return isBlinking(clock) ? `cat.blink.0.${side}` : `cat.sit.${tail(tailOf(time, excited))}.${side}`;
}

export function guardPicture(guard: Guard, walked: number, moves: boolean): string {
  const side = sideOf(guard);
  if (guard.doing === "carry") return `guard.carry.${Math.floor(walked / 13) % 4}.${side}`;
  if (guard.doing === "search" && guard.path.length === 0) return `guard.puzzled.0.${side}`;
  return moves ? `guard.walk.${Math.floor(walked / 6.5) % STEPS}.${side}` : `guard.stand.0.${side}`;
}

export function dogPicture(dog: Dog, walked: number, moves: boolean, time: number): string {
  if (dog.doing === "sleeps") return `dog.sleep.${Math.floor(time * 0.7) % 2}`;
  if (dog.doing === "wakes") return "dog.stretch";
  const side = sideOf(dog);
  if (moves) return `dog.walk.${Math.floor(walked / 9) % STEPS}.${side}`;
  return dog.wait > DOG.pause - 16 ? `dog.bark.0.${side}` : `dog.glad.${Math.floor(time * 9) % 2}.${side}`;
}

// --- Eyes in the dark ---

/** Ahead of the middle of the cat and above its paws: where its head is in tools/models.ts for each picture. */
const HEADS: Readonly<Record<string, readonly [ahead: number, up: number]>> = {
  stand: [19, 27], walk: [19, 27.6], paw: [19, 27], sneak: [24, 15.5], sit: [6, 36.5], scared: [21.5, 21.2],
};
const EYE = { ahead: 11.4, aside: 5.4, up: 1.8 };
const SHINE = rgb(206, 255, 120);
let shine: number | null = null;

/** The eyes of the cat shine where it is dark, so that nobody loses it there. `strength` goes from 0 to 1. */
export function drawEyes(cat: Cat, picture: string, strength: number, depth: number, layer: number): void {
  const head = HEADS[picture.split(".")[1]];
  if (!head || strength < 0.05) return;
  shine ??= uploadRgbaTexture("eye-shine", 32, 32, Uint8Array.from({ length: 32 * 32 * 4 }, (_, i) => {
    if (i % 4 !== 3) return 255;
    const p = i >> 2, r = Math.sqrt(((p % 32) - 15.5) ** 2 + (Math.floor(p / 32) - 15.5) ** 2) / 16;
    return Math.round(255 * Math.min(1, 0.8 * Math.max(0, 1 - r) ** 2.8 + (r < 0.24 ? 0.7 : 0)));
  }), { filtering: "linear" });
  const angle = (sideOf(cat) / DIRECTIONS) * 2 * Math.PI, c = Math.cos(angle), s = Math.sin(angle);
  for (const side of [-1, 1]) {
    // An eye on the far side of the head is not seen.
    const facing = c + s - side * 0.45 * (c - s);
    if (facing < 0.2) continue;
    const ahead = head[0] + EYE.ahead, aside = side * EYE.aside;
    const { x, y } = spaceToPixels(cat.x + c * ahead - s * aside, cat.y + s * ahead + c * aside, cat.z + head[1] + EYE.up, VIEW);
    drawSprite({ textureId: shine, x: x - 5, y: y - 5, w: 10, h: 10, layer, depth: depth + 0.3, blendMode: "additive", tint: SHINE, opacity: strength * Math.min(1, facing) });
  }
}
