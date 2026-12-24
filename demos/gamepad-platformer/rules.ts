import {
  createPlatformerState, platformerApplyImpulse, platformerJump, platformerMove, platformerStep,
} from "../../runtime/game/index.ts";
import type { Platform, PlatformerState } from "../../runtime/game/index.ts";
import { defineGame } from "../../runtime/sim/index.ts";

const WIDTH = 800;
export const PLATFORM_H = 20;
export const PLAYER_SIZE = 32;
const CONFIG = { gravity: 800, jumpForce: -450, walkSpeed: 200, playerWidth: PLAYER_SIZE, playerHeight: PLAYER_SIZE };
const DASH_SPEED = 600; // Fades within a few ticks

export const platforms: Platform[] = [
  { x: 0, y: 450, w: WIDTH, h: PLATFORM_H },
  { x: 200, y: 350, w: 120, h: PLATFORM_H },
  { x: 400, y: 280, w: 120, h: PLATFORM_H },
  { x: 600, y: 210, w: 120, h: PLATFORM_H },
  { x: 250, y: 150, w: 150, h: PLATFORM_H },
];
const COINS = [{ x: 250, y: 320 }, { x: 450, y: 250 }, { x: 650, y: 180 }, { x: 300, y: 120 }];

type State = { player: PlatformerState; coins: typeof COINS; score: number };

function reaches({ x, y }: PlatformerState, coin: { x: number; y: number }): boolean {
  const [dx, dy] = [x + PLAYER_SIZE / 2 - coin.x, y + PLAYER_SIZE / 2 - coin.y];
  return Math.sqrt(dx * dx + dy * dy) < 24;
}

export const gamepadPlatformer = defineGame({
  id: "gamepad-platformer",
  revision: 2,
  tickRate: 60,
  events: { dashed: {} },
  setup: (): State => ({ player: createPlatformerState(100, 400), coins: COINS, score: 0 }),
  actions: {
    move: {
      description: "Walk for one tick",
      args: { direction: ["left", "right"] },
      run: (state, { direction }) => ({ ...state, player: platformerMove(state.player, direction === "left" ? -1 : 1, false, CONFIG) }),
    },
    jump: {
      description: "Jump, or as soon as there is ground within a tenth of a second",
      run: (state) => ({ ...state, player: platformerJump(state.player, CONFIG) }),
    },
    dash: {
      description: "Shoot forward",
      run({ player, ...state }, _args, ctx) {
        ctx.emit("dashed");
        const pushed = platformerApplyImpulse(player, player.facingRight ? DASH_SPEED : -DASH_SPEED, 0);
        return { ...state, player: platformerMove(pushed, 0, false, CONFIG) };
      },
    },
  },
  systems: [{
    id: "physics",
    run({ player, coins, score }) {
      const moved = platformerStep(player, 1 / 60, platforms, CONFIG);
      const inside = { ...moved, x: Math.max(0, Math.min(WIDTH - PLAYER_SIZE, moved.x)) };
      const left = coins.filter((coin) => !reaches(inside, coin));
      // Walking lasts as long as the key, so its speed is gone after each tick
      return { player: platformerMove(inside, 0, false, CONFIG), coins: left, score: score + 10 * (coins.length - left.length) };
    },
  }],
});
