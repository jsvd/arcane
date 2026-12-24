/**
 * A knight whose sheet, attachment points and collision boxes come from the asset build.
 * This file has no drawing, so the boxes that decide a hit are tested without a window.
 */
import { aabbOverlap } from "../../runtime/physics/index.ts";
import type { AABB } from "../../runtime/physics/index.ts";
import { placeSprite } from "../../runtime/rendering/index.ts";
import type { PackDefinition } from "../../runtime/rendering/index.ts";
import { knight } from "./assets/built/knight.ts";

export const sheet: PackDefinition = knight;

export type Hero = Readonly<{
  /** Where the feet are. */
  x: number;
  y: number;
  facesLeft: boolean;
  action: "idle" | "walk" | "attack";
  /** Seconds since the action began. */
  time: number;
}>;

export const SCALE = 6;
const SPEED = 90;
const { fps, frames } = knight.sprites.attack;
const ATTACK_TIME = frames.length / fps;

export function updateHero(hero: Hero, input: { move: number; attack: boolean }, dt: number): Hero {
  const time = hero.time + dt;
  if (hero.action === "attack" && time < ATTACK_TIME) return { ...hero, time };
  const action = input.attack ? "attack" : input.move ? "walk" : "idle";
  return {
    ...hero,
    x: action === "walk" ? hero.x + input.move * SPEED * dt : hero.x,
    facesLeft: input.move ? input.move < 0 : hero.facesLeft,
    action,
    time: action === hero.action && action !== "attack" ? time : 0,
  };
}

/** Position, flip and frame, for drawing and for `placeSprite`. */
export function poseOf(hero: Hero) {
  return { x: hero.x, y: hero.y, scale: SCALE, flipX: hero.facesLeft, frame: Math.floor(hero.time * knight.sprites[hero.action].fps) };
}

/** Whether the blade touches a box in the last frame of the attack. */
export function strikes(hero: Hero, target: AABB): boolean {
  if (hero.action !== "attack" || poseOf(hero).frame !== frames.length - 1) return false;
  const { blade } = placeSprite(sheet, "attack", poseOf(hero)).shapes;
  return "w" in blade && aabbOverlap(blade, target);
}
