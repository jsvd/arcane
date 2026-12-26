/**
 * Plays a way of src/pilot.ts and writes what one would hear into a file, with left and right, and says how loud it is.
 *
 *   node demos/museum-cat/tools/listen.ts robTheShelves shelves                 .arcane/listen/robTheShelves.wav
 *   node demos/museum-cat/tools/listen.ts robFirstRoom first-vase 0             the last number is the music, from 0 to 10
 *
 * It asks src/sounds.ts and src/music.ts as the window does, tick by tick. For whoever has ears: listen to the file.
 * For all others there are numbers: the loudest moment, what is cut off, and how loud each file comes out.
 */
import { listen } from "../../../runtime/assets/listen.ts";
import { recordFrame, soundPath } from "../../../runtime/testing/index.ts";
import { createWorld, step } from "../../../runtime/sim/index.ts";
import { game } from "../src/game.ts";
import { actionsFor } from "../src/evidence.ts";
import { createPilot } from "../src/pilot.ts";
import * as pilots from "../src/pilot.ts";
import { roomBounds } from "../src/render.ts";
import { levelOf } from "../src/level.ts";
import { createHearing, loadSounds, setLoudness, soundsOf } from "../src/sounds.ts";
import { createMusic, moodOf, updateMusic } from "../src/music.ts";

const ways = pilots as unknown as Record<string, (pilot: unknown) => void>;
const [way = "robTheShelves", level = "shelves", loudMusic = "7"] = process.argv.slice(2);
if (!ways[way]) throw new Error(`There is no way "${way}" in src/pilot.ts`);
loadSounds();

let world = createWorld(game, { seed: 1, options: { level } }), before: readonly string[] = [];
const hearing = createHearing(), music = createMusic();
const frames = [recordFrame(() => setLoudness(10, Number(loudMusic)))];
function press(keys: readonly string[]): void {
  const old = world, result = step(game, world, actionsFor(keys, world.state, before));
  world = result.world;
  before = keys;
  const { x0, x1 } = roomBounds(levelOf(world.state));
  frames.push(recordFrame(() => { soundsOf(hearing, result.events, old.state, world.state, { cat: world.state.cat, x0, x1 }); updateMusic(music, 1 / 60, moodOf(world.state)); }));
}
ways[way](createPilot(() => world.state, press));
for (let i = 0; i < 240; i++) press([]);

await listen(import.meta.url, { file: `.arcane/listen/${way}.wav`, from: "../src", frames: frames.length, frame: (i) => frames[i], soundPath });
