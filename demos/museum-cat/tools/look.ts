/**
 * Plays the game with keys and takes pictures of it. It needs no window and no screen, but the `arcane` program: a build in
 * target/debug, or the one that ARCANE_BIN names.
 *
 *   node demos/museum-cat/tools/look.ts .arcane/look '[{"frames":60,"keys":["ArrowRight"]}, "walks", {"frames":30}, "stands"]'
 *
 * The list is played in order, at 60 frames a second of game time. A name takes a picture: .arcane/look/walks.png.
 * It begins on the title page, as for somebody who has never played: your own saves are put aside until it is done.
 * {"level":"shelves"} goes straight to that level. Pictures along a way of src/pilot.ts, at these ticks:
 *
 *   node demos/museum-cat/tools/look.ts .arcane/look robTheShelves shelves 30,255,400
 */
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, renameSync, rmSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { wayAsKeys } from "./ways.ts";
import type { Item } from "./ways.ts";

const [place = ".arcane/look", script = '["start"]', level = "", ticks = ""] = process.argv.slice(2);
const folder = resolve(place);
const list: Item[] = script.startsWith("[") ? JSON.parse(script) : wayAsKeys(script, level, ticks.split(",").map(Number));
const root = fileURLToPath(new URL("..", import.meta.url));
mkdirSync(folder, { recursive: true });

const requests: string[] = [];
const request = (name: string, args: object): void => { requests.push(name, JSON.stringify(args)); };
for (const item of list) {
  if (typeof item !== "string" && "level" in item) request("execute_action", { name: "enter", args: { level: item.level }, paths: ["phase"] });
  // One request plays 3600 frames at most.
  else if (typeof item !== "string" && "frames" in item) for (let left = item.frames; left > 0; left -= 3600) request("play_frames", { steps: [{ ...item, frames: Math.min(left, 3600) }], paths: ["phase"] });
  else {
    const { picture, keys } = typeof item === "string" ? { picture: item, keys: [] } : item;
    request("play_frames", { steps: [{ frames: 1, keys }], capture: `${folder}/${picture}.png`, paths: ["phase", "clock", "cat", "guards", "vases"] });
  }
}

// If the last run was stopped in the middle, the saves are still aside, and what lies in their place is from the tool.
const saves = `${root}src/.arcane/saves`, aside = `${saves}-aside`;
if (existsSync(saves) && !existsSync(aside)) renameSync(saves, aside);
try {
  const answers = execFileSync(resolve(process.env.ARCANE_BIN ?? "target/debug/arcane"), ["call", "src/visual.ts", ...requests], { cwd: root, encoding: "utf8", maxBuffer: 1e9, stdio: ["ignore", "pipe", "inherit"] });
  for (const line of answers.split("\n").filter((text: string) => text.startsWith("{"))) {
    const { picture, view } = JSON.parse(line);
    if (!picture) continue;
    const { phase, clock, cat, guards, vases } = view;
    console.log(`${picture}: ${phase} at tick ${clock}, cat ${Math.round(cat.x)},${Math.round(cat.y)},${Math.round(cat.z)} ${cat.asleep ? "asleep" : cat.pace}; ` +
      guards.map((g: { x: number; y: number; doing: string; notice: number }) => `guard ${Math.round(g.x)},${Math.round(g.y)} ${g.doing} ${g.notice}`).join("; ") + `; ${vases.map((v: { phase: string }) => v.phase)}`);
  }
} finally {
  rmSync(saves, { recursive: true, force: true });
  if (existsSync(aside)) renameSync(aside, saves);
}
