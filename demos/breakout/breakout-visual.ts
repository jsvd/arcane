/**
 * Breakout visual demo.
 *
 * The rules run at 60 ticks per second whatever the frame rate, and the ball and paddle are drawn
 * between the last two ticks.
 */
import { breakout, PADDLE_W, PADDLE_H, BALL_RADIUS } from "./breakout.ts";
import type { BreakoutState } from "./breakout.ts";
import { registerAgent } from "../../runtime/agent/index.ts";
import { createInputMap, setTouchControls } from "../../runtime/input/index.ts";
import {
  isKeyDown, isKeyPressed, drawSprite, getViewportSize,
} from "../../runtime/rendering/index.ts";
import { createTicker, createWorld, step } from "../../runtime/sim/index.ts";
import type { ActionOf, StepResult, World } from "../../runtime/sim/index.ts";
import { Colors, HUDLayout, rgb, drawCircle } from "../../runtime/ui/index.ts";
import { createGame, hud } from "../../runtime/game/index.ts";

/** Text in the colors of the palette, but paler. */
const TEXT_INFO = rgb(170, 231, 243);
const TEXT_LOSE = rgb(255, 124, 124);
const TEXT_WARNING = rgb(255, 218, 0);
const TEXT_WIN = rgb(124, 255, 170);

// Colors
const COL_PADDLE = rgb(220, 220, 240);
const COL_BALL = rgb(255, 255, 255);
const COL_BG = rgb(20, 20, 30);
const BRICK_COLORS = [
  rgb(255, 80, 80),
  rgb(255, 160, 50),
  rgb(255, 230, 50),
  rgb(80, 220, 80),
  rgb(80, 220, 230),
  rgb(80, 120, 255),
];

// Buttons for phones. They press the keys that the loop below reads
setTouchControls(createInputMap({ left: ["ArrowLeft"], right: ["ArrowRight"], start: ["Space"], pause: ["p"] }),
  { directions: { left: "left", right: "right" }, buttons: { start: "Start", pause: "Pause" } });

const app = createGame();
const ticker = createTicker(breakout);
let world: World<BreakoutState>;
/** The world one tick earlier, for drawing between the two. */
let previous: World<BreakoutState>;

/** The only place where the live world changes, for keys and agents. */
function commit(result: StepResult<typeof breakout>): void {
  previous = world;
  world = result.world;
}

function start(width: number, height: number): void {
  world = previous = createWorld(breakout, { seed: Date.now(), options: { width, height } });
  registerAgent({
    game: breakout,
    world: () => world,
    commit,
    restore: (kept) => { world = previous = kept; }, // Do not draw the way from a new game to this one
    describe: (s, { verbosity }) => {
      if (verbosity === "minimal") return `Score: ${s.score}, Lives: ${s.lives}, Phase: ${s.phase}`;
      const bricksLeft = s.bricks.filter((b) => b.hp > 0).length;
      return `Score: ${s.score} | Lives: ${s.lives} | Bricks: ${bricksLeft} | Phase: ${s.phase} | Ball: (${s.ballX.toFixed(1)},${s.ballY.toFixed(1)}) | Paddle: ${s.paddleX.toFixed(1)}`;
    },
  });
}

type Action = ActionOf<typeof breakout>;
/** Keys that act for as long as they are held. */
function heldActions(): Action[] {
  const actions: Action[] = [];
  if (isKeyDown("ArrowLeft") || isKeyDown("a")) actions.push({ type: "move", direction: "left" });
  if (isKeyDown("ArrowRight") || isKeyDown("d")) actions.push({ type: "move", direction: "right" });
  return actions;
}

// The window size is not known until the first frame.
const initial = getViewportSize();
start(initial.width, initial.height);
let sized = false;

app.onFrame(({ dt, viewport: { width, height } }) => {
  if (!sized) start(width, height);
  sized = true;

  if (isKeyPressed("p")) ticker.paused ? ticker.resume() : ticker.pause();
  if (isKeyPressed("Space")) ticker.queue({ type: world.state.phase === "ready" ? "launch" : "restart" });
  ticker.advance(dt, (once) => commit(step(breakout, world, [...heldActions(), ...once])));

  const { state } = world;
  const between = (field: "paddleX" | "ballX" | "ballY") =>
    previous.state[field] + (state[field] - previous.state[field]) * ticker.fraction;

  // Render

  // Background
  drawSprite({ color: COL_BG, x: 0, y: 0, w: state.fieldW, h: state.fieldH, layer: 0 });

  // Bricks
  for (const brick of state.bricks) {
    if (brick.hp <= 0) continue;
    const colorIdx = brick.row % BRICK_COLORS.length;
    drawSprite({
      color: BRICK_COLORS[colorIdx],
      x: brick.x, y: brick.y, w: brick.w, h: brick.h,
      layer: 1,
    });
  }

  // Paddle
  drawSprite({
    color: COL_PADDLE,
    x: between("paddleX"), y: state.paddleY, w: PADDLE_W, h: PADDLE_H,
    layer: 2,
  });

  // Ball (circle)
  drawCircle(between("ballX"), between("ballY"), BALL_RADIUS, { color: COL_BALL, layer: 3 });

  // --- HUD (screen space) ---

  // Score and lives (top-left, above brick area)
  hud.text(`Score: ${state.score}`, HUDLayout.TOP_LEFT.x, HUDLayout.TOP_LEFT.y);
  hud.bar(
    HUDLayout.TOP_LEFT.x + 180,
    HUDLayout.TOP_LEFT.y + 4,
    state.lives / 3,
    { width: 60 },
  );

  // Bricks remaining (top-right)
  const bricksLeft = state.bricks.filter((b) => b.hp > 0).length;
  hud.text(`Bricks: ${bricksLeft}`, width - 120, HUDLayout.TOP_LEFT.y, {
    scale: HUDLayout.SMALL_TEXT_SCALE,
    tint: TEXT_INFO,
  });

  // Instructions (bottom center)
  if (ticker.paused || state.phase === "ready") {
    hud.text(ticker.paused ? "Paused. Press P to go on" : "Press SPACE to launch", width / 2, height - 60, {
      scale: HUDLayout.SMALL_TEXT_SCALE,
      tint: TEXT_WARNING,
      align: "center",
    });
  }

  // Win/lose screens
  if (state.phase === "won") {
    hud.label("VICTORY! Press SPACE to restart", width / 2, height / 2 - 20, {
      textColor: TEXT_WIN,
      padding: 12,
      align: "center",
    });
  } else if (state.phase === "lost") {
    hud.label("GAME OVER! Press SPACE to restart", width / 2, height / 2 - 20, {
      textColor: TEXT_LOSE,
      padding: 12,
      align: "center",
    });
  }
});
