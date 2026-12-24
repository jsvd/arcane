/**
 * demos/hello-world - Visual Layer
 *
 * Minimal starter: one colored rectangle + text on screen.
 * Entry point for `arcane dev`.
 */

import { registerAgent } from "@arcane-engine/runtime/agent";
import { createGame, hud } from "@arcane-engine/runtime/game";
import { drawRectangle, rgb } from "@arcane-engine/runtime/ui";
import { createGame as createGameState } from "./game.ts";

// --- State ---

const state = createGameState(42);

// --- Game Bootstrap ---

const game = createGame();

// Lets agents see the state: `arcane describe`, and the MCP tools while the game runs
registerAgent({ name: "hello-world", probes: { state: () => state } });

// --- Game Loop ---

game.onFrame(({ vpW, vpH }) => {
  // Centered colored rectangle
  const size = 64;
  drawRectangle(
    (vpW - size) / 2,
    (vpH - size) / 2,
    size,
    size,
    { color: rgb(133, 219, 255) },
  );

  // Title text
  hud.text("Hello, Arcane!", vpW / 2 - 80, vpH / 2 + 60, { scale: 2.5 });
});
