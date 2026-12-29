/**
 * The rules of the parallax scroller: plain functions that change the state in place, without `defineGame`.
 * One call of `tick` is always the same length of time, so a jump is as high on every screen.
 */
import {
  createPlatformerState, platformerJump, platformerMove, platformerStep,
} from "../../runtime/game/index.ts";
import type { Platform, PlatformerState } from "../../runtime/game/index.ts";

export const TICK_RATE = 60;
export const MAP_WIDTH = 3200;
export const MAP_HEIGHT = 800;
export const GROUND_Y = MAP_HEIGHT - 64;
export const PLAYER_W = 24;
export const PLAYER_H = 32;
/** Nobody moves further than this in one tick. A bird that flew out on one side and comes in on the other does. */
export const JUMP = 100;

const CONFIG = { gravity: 1200, jumpForce: -500, walkSpeed: 300, playerWidth: PLAYER_W, playerHeight: PLAYER_H };
const BIRD_SPEED = 90;
/** Ticks between two puffs of dust under somebody who runs. */
const DUST_EVERY = 6;

export const PLATFORMS: readonly Platform[] = [
  { x: 400, y: GROUND_Y - 100, w: 128, h: 16 },
  { x: 700, y: GROUND_Y - 160, w: 96, h: 16 },
  { x: 1000, y: GROUND_Y - 120, w: 160, h: 16 },
  { x: 1350, y: GROUND_Y - 200, w: 128, h: 16 },
  { x: 1700, y: GROUND_Y - 140, w: 96, h: 16 },
  { x: 2000, y: GROUND_Y - 180, w: 160, h: 16 },
  { x: 2350, y: GROUND_Y - 100, w: 128, h: 16 },
  { x: 2700, y: GROUND_Y - 160, w: 96, h: 16 },
];
const SOLID: Platform[] = [{ x: 0, y: GROUND_Y, w: MAP_WIDTH, h: MAP_HEIGHT - GROUND_Y }, ...PLATFORMS];

export type State = {
  player: PlatformerState;
  /** Ticks that the player has run without a stop. */
  ran: number;
  coins: { x: number; y: number; w: number; h: number; collected: boolean }[];
  birds: { id: number; x: number; y: number }[];
};
/** What the player wants in one tick: a direction for as long as a key is held, and a jump once. */
export type Wishes = { direction: -1 | 0 | 1; once: readonly "jump"[] };
/** What happened in a tick, for the pictures to show. */
export type Happened = { type: "dust" | "coin"; x: number; y: number };

export function createState(): State {
  return {
    player: createPlatformerState(200, GROUND_Y - PLAYER_H),
    ran: 0,
    coins: PLATFORMS.map((p) => ({ x: p.x + p.w / 2 - 8, y: p.y - 24, w: 16, h: 16, collected: false })),
    birds: [0, 1, 2, 3, 4].map((id) => ({ id, x: 300 + id * 640, y: 380 + (id % 3) * 45 })),
  };
}

/** Go on by one tick. */
export function tick(state: State, { direction, once }: Wishes): Happened[] {
  const happened: Happened[] = [];
  let player = platformerMove(state.player, direction, false, CONFIG);
  if (once.includes("jump")) player = platformerJump(player, CONFIG);
  player = platformerStep(player, 1 / TICK_RATE, SOLID, CONFIG);
  if (player.x < 0) player = { ...player, x: 0, vx: 0 };
  if (player.x + PLAYER_W > MAP_WIDTH) player = { ...player, x: MAP_WIDTH - PLAYER_W, vx: 0 };
  state.player = player;

  state.ran = direction !== 0 && player.onGround ? state.ran + 1 : 0;
  if (state.ran > 0 && state.ran % DUST_EVERY === 0) {
    happened.push({ type: "dust", x: player.x + PLAYER_W / 2, y: player.y + PLAYER_H });
  }

  for (const coin of state.coins) {
    if (coin.collected || player.x + PLAYER_W <= coin.x || player.x >= coin.x + coin.w
      || player.y + PLAYER_H <= coin.y || player.y >= coin.y + coin.h) continue;
    coin.collected = true;
    happened.push({ type: "coin", x: coin.x + coin.w / 2, y: coin.y + coin.h / 2 });
  }

  for (const bird of state.birds) {
    bird.x -= BIRD_SPEED / TICK_RATE;
    if (bird.x < -40) bird.x += MAP_WIDTH + 80;
  }
  return happened;
}

/** Where everybody is who moves. A copy, because `tick` changes the state in place. */
export function placesOf({ player, birds }: State): { id: string; x: number; y: number }[] {
  return [{ id: "player", x: player.x, y: player.y }, ...birds.map(({ id, x, y }) => ({ id: `bird ${id}`, x, y }))];
}
