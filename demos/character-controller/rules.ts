import { aabbOverlap } from "../../runtime/physics/index.ts";
import type { AABB } from "../../runtime/physics/index.ts";
import { createPlatformerState, platformerJump, platformerMove, platformerStep } from "../../runtime/game/index.ts";
import type { Platform, PlatformerState } from "../../runtime/game/index.ts";
import { defineGame } from "../../runtime/sim/index.ts";

const TICK_RATE = 60;
export const GROUND_Y = 400;
export const PLAYER_W = 48;
export const PLAYER_H = 64;
const CONFIG = { gravity: 800, jumpForce: -350, walkSpeed: 200, playerWidth: PLAYER_W, playerHeight: PLAYER_H };

export const platforms: Platform[] = [
  { x: 0, y: GROUND_Y, w: 1600, h: 40 },
  { x: 200, y: 320, w: 120, h: 16 },
  { x: 450, y: 260, w: 150, h: 16 },
  { x: 700, y: 200, w: 100, h: 16 },
  { x: 900, y: 300, w: 160, h: 16 },
];
const ENEMIES: AABB[] = [[500, GROUND_Y], [750, 200], [1000, GROUND_Y]].map(([x, floor]) => ({ x, y: floor - 40, w: 32, h: 40 }));

// An attack in ticks. The animation has 4 frames at 12 per second, and the blade is out from the second one
const ATTACK_TICKS = 17;
const BLADE = { from: 5, to: 11 };
const READY_AGAIN = 25;

export type State = {
  player: PlatformerState;
  /** Which way the player walks in the next tick, or 0. */
  heading: -1 | 0 | 1;
  /** Ticks since the last attack began. */
  attack: number;
  enemies: AABB[];
  score: number;
};

const attacking = ({ attack }: State): boolean => attack < ATTACK_TICKS;

/** What the blade covers, or null while it is not out. */
export function bladeOf({ player, attack }: State): AABB | null {
  if (attack < BLADE.from || attack > BLADE.to) return null;
  return { x: player.facingRight ? player.x + PLAYER_W : player.x - 40, y: player.y + 8, w: 40, h: 48 };
}

export const characterController = defineGame({
  id: "character-controller",
  revision: 1,
  tickRate: TICK_RATE,
  events: { attacked: {} },
  setup: (): State => ({
    player: { ...createPlatformerState(100, GROUND_Y - PLAYER_H), onGround: true }, heading: 0, attack: READY_AGAIN, enemies: ENEMIES, score: 0,
  }),
  actions: {
    move: {
      description: "Walk for one tick",
      args: { direction: ["left", "right"] },
      available: (state) => !attacking(state) || "The attack is not over",
      run: (state, { direction }): State => ({ ...state, heading: direction === "left" ? -1 : 1 }),
    },
    jump: {
      description: "Jump, or as soon as there is ground within a tenth of a second",
      available: (state) => !attacking(state) || "The attack is not over",
      run: (state) => ({ ...state, player: platformerJump(state.player, CONFIG) }),
    },
    attack: {
      description: "Swing forward. Nobody walks or jumps meanwhile",
      available: ({ attack }) => attack >= READY_AGAIN || "Too soon after the last attack",
      run(state, _args, ctx) {
        ctx.emit("attacked");
        return { ...state, attack: 0 };
      },
    },
  },
  systems: [{
    id: "physics",
    run({ player, heading, attack, enemies, score }): State {
      const moved = platformerStep(platformerMove(player, heading, false, CONFIG), 1 / TICK_RATE, platforms, CONFIG);
      const x = Math.max(0, Math.min(1560, moved.x));
      const state: State = { player: x === moved.x ? moved : { ...moved, x, vx: 0 }, heading: 0, attack, enemies, score };
      const blade = bladeOf(state);
      const left = enemies.filter((enemy) => !blade || !aabbOverlap(blade, enemy));
      return { ...state, attack: Math.min(attack + 1, READY_AGAIN), enemies: left, score: score + 100 * (enemies.length - left.length) };
    },
  }],
});
