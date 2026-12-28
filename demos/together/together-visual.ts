/**
 * Two heads and a ball, for two people with one link each. The network is in `online`, the rules are in rules.ts, and this file
 * draws. Before the friend comes, you play against a simple opponent.
 *
 *   arcane web demos/together/together-visual.ts
 */
import { createGame, startOptions } from "../../runtime/game/index.ts";
import { createInputMap, setTouchControls } from "../../runtime/input/index.ts";
import { claudeRoom, createOnline, lobbyPanel, meetingPoint, tabs } from "../../runtime/net/index.ts";
import { drawText, getDefaultMSDFFont, isKeyDown, setCamera } from "../../runtime/rendering/index.ts";
import { Colors, drawCapsule, drawCircle, drawEllipse, drawRectangle, rgb } from "../../runtime/ui/index.ts";
import type { Color } from "../../runtime/ui/index.ts";
import { BALL, FIELD, GOALS, HEAD, IDLE, newMatch, step } from "./rules.ts";
import type { Match, Press } from "./rules.ts";

setTouchControls(createInputMap({ left: ["ArrowLeft"], right: ["ArrowRight"], jump: ["ArrowUp"], kick: ["Space"] }),
  { directions: { left: "left", right: "right" }, buttons: { jump: "Jump", kick: "Kick" } });

/** How this page finds others: with `?meet=<address>` over a meeting point, in an artifact over its room, and else other windows. */
const page = globalThis as unknown as { claude?: unknown; GAME_ADDRESS?: string; GAME_MEETING?: string };
const { meet, relay } = startOptions({ meet: page.GAME_MEETING ?? "", room: 0, relay: 1 }); // For scripts/check-online.mjs
const online = createOnline<Match, Press, null>({
  rules: { start: newMatch, step, idle: IDLE },
  ...(meet ? { through: meetingPoint(meet), direct: { relay: relay === 1 } } : { through: page.claude ? claudeRoom : tabs }),
});
// For scripts/check-online.mjs, and for a look in the console
Object.assign(globalThis, { __together: online });
const panel = "document" in globalThis ? lobbyPanel(online, { setup: () => null, address: page.GAME_ADDRESS }) : null;

const press = (): Press => ({
  right: (Number(isKeyDown("ArrowRight") || isKeyDown("d")) - Number(isKeyDown("ArrowLeft") || isKeyDown("a"))) as Press["right"],
  jump: isKeyDown("ArrowUp") || isKeyDown("w"), kick: isKeyDown("Space"),
});
/** Runs after the ball, and stays behind it. */
function opponent({ players: [, own], ball }: Match): Press {
  const goal = ball.x > 420 ? ball.x + 46 : 700;
  const near = Math.abs(ball.x - own.x) < 90;
  return { right: Math.abs(goal - own.x) < 12 ? 0 : goal > own.x ? 1 : -1, jump: near && ball.y < 340 && ball.y > 180, kick: near && ball.y > 330 };
}

const SKY = rgb(24, 32, 58), GRASS = rgb(46, 108, 74), LINE = rgb(214, 226, 214), SHADE = rgb(0, 0, 0, 60);
const SHIRTS = [rgb(242, 181, 60), rgb(92, 178, 240)], SKIN = rgb(250, 224, 196), DARK = rgb(28, 24, 34);
const app = createGame();
let alone = newMatch();
let due = 0;

app.onFrame(({ dt, viewport: { width, height } }) => {
  panel?.update();
  if (online.frame(dt, press) === 0 && !online.session) {
    for (due = Math.min(due + dt * 60, 5); due >= 1; due--) step(alone, [press(), opponent(alone)]);
  }
  draw(online.session?.state ?? alone, width, height);
});

function draw({ players, ball, scored }: Match, width: number, height: number): void {
  const zoom = Math.min(width / FIELD.w, height / FIELD.h);
  setCamera((FIELD.w - width / zoom) / 2, (FIELD.h - height / zoom) / 2, zoom);
  const { w, ground, goal } = FIELD;
  drawRectangle(-2000, -2000, 5000, 5000, { color: SKY, layer: 0 });
  drawRectangle(-2000, ground, 5000, 3000, { color: GRASS, layer: 1 });
  drawRectangle(w / 2 - 2, ground, 4, 80, { color: LINE, layer: 2 });
  for (const [x, out] of [[goal.deep, -1], [w - goal.deep, 1]]) {
    const top = ground - goal.high;
    for (let i = 1; i < 5; i++) drawRectangle(out < 0 ? x - goal.deep : x, top + i * goal.high / 5, goal.deep, 2, { color: SHADE, layer: 2 });
    drawRectangle(out < 0 ? x - goal.deep : x, top - 8, goal.deep, 8, { color: LINE, layer: 6 });
    drawRectangle(x - 4, top - 8, 8, goal.high + 8, { color: LINE, layer: 6 });
  }

  players.forEach(({ x, y, vx, foot }, i) => {
    const side = i ? -1 : 1;
    drawEllipse(x, ground + 4, HEAD, 8, { color: SHADE, layer: 2 });
    const out = foot > 6 ? (14 - foot) / 8 : foot / 6;
    drawCapsule(x - 6 * side, y + HEAD - 8, x + (8 + 30 * out) * side, y + HEAD - 8 - 14 * out, 9, { color: SHIRTS[i], layer: 3 });
    drawCircle(x, y, HEAD, { color: SHIRTS[i], layer: 4 });
    drawCircle(x + 7 * side, y + 5, HEAD - 11, { color: SKIN, layer: 4 });
    // Both look at the ball
    const far = Math.max(1, Math.hypot(ball.x - x, ball.y - y));
    for (const eye of [4, 22]) {
      drawCircle(x + eye * side, y - 2, 7.5, { color: Colors.WHITE, layer: 5 });
      drawCircle(x + eye * side + (ball.x - x) / far * 3.5, y - 2 + (ball.y - y) / far * 3.5, 3.5, { color: DARK, layer: 5 });
    }
    drawCapsule(x + 7 * side, y + 17 - Math.abs(vx) * 0.2, x + 19 * side, y + 17, 2, { color: DARK, layer: 5 });
  });
  drawEllipse(ball.x, ground + 4, BALL * 0.8, 6, { color: SHADE, layer: 2 });
  drawCircle(ball.x, ball.y, BALL, { color: Colors.WHITE, layer: 6 });
  for (let i = 0; i < 3; i++) {
    const turn = ball.x / BALL + i * 2.09;
    drawCircle(ball.x + Math.cos(turn) * 12, ball.y + Math.sin(turn) * 12, 5, { color: DARK, layer: 6 });
  }

  const say = (text: string, x: number, y: number, scale: number, tint: Color = Colors.WHITE) =>
    drawText(text, x, y, { msdfFont: getDefaultMSDFFont(), scale, tint, align: "center", layer: 20 });
  players.forEach(({ score }, i) => say(String(score), w / 2 + (i ? 60 : -60), 28, 6, SHIRTS[i]));
  if (online.session) say("you", players[online.me].x, players[online.me].y - HEAD - 26, 2, SHIRTS[online.me]);
  if (scored >= 0) say(players[scored].score >= GOALS ? "WINS!" : "GOAL!", w / 2, 170, 9, SHIRTS[scored]);
}
