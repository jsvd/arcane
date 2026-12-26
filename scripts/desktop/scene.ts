// For check-desktop.mjs, which builds this as a program: pinball that plays itself. At tick 600 it saves the hash of the
// table, and how often it was started.
import { createGame } from "../../runtime/game/index.ts";
import { createFileStorage } from "../../runtime/persistence/index.ts";
import { drawSprite, loadTexture } from "../../runtime/rendering/index.ts";
import { createTicker, createWorld, step } from "../../runtime/sim/index.ts";
import { _hashWorld } from "../../runtime/sim/compare.ts";
import { pinball } from "../../demos/pinball/pinball.ts";
import { LAST, play } from "./play.ts";

const files = createFileStorage();
const starts = Number(files.read("starts") ?? 0) + 1;
files.write("starts", String(starts));
const picture = loadTexture("../browser/scenes/disk.png");
let late = 0;

let world = createWorld(pinball, { seed: 1 });
const ticker = createTicker(pinball);
createGame().onFrame(({ dt }) => {
  ticker.advance(dt, () => {
    if (world.tick === LAST) return;
    world = step(pinball, world, play(world)).world;
    // Longer than the build looks. So this one has to be named
    if (world.tick === 300) late = loadTexture("../browser/scenes/soft.png");
    if (world.tick === LAST) files.write("played", JSON.stringify({ hash: _hashWorld(world), starts, score: world.state.score }));
  });
  for (const [i, textureId] of [picture, late].entries()) if (textureId) drawSprite({ textureId, x: 20 + i * 120, y: 20, w: 100, h: 100 });
});
