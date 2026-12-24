// Node 24. Play the two-storey encounter everywhere and compare every turn with the headless rules.
//
//   node scripts/check-two-storey.mjs                    every route through the agent of the entry file, headless
//   node scripts/check-two-storey.mjs --window           the same in a native window, with captures. Needs ARCANE_BIN and xvfb-run
//   node scripts/check-two-storey.mjs --browser          the same in Chromium, with keys, clicks and captures
//   node scripts/check-two-storey.mjs --out <folder>     where captures and traces go. Default: target/two-storey
//   node scripts/check-two-storey.mjs --keep             write history/revision-<n>.json once, before the rules change
import assert from "node:assert/strict";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { encounter } from "../demos/two-storey-encounter/encounter.ts";
import { record, traceLine, traceOf } from "../demos/two-storey-encounter/evidence.ts";
import { routes } from "../demos/two-storey-encounter/routes.ts";
import { openSaves, saveRules } from "../demos/two-storey-encounter/saves.ts";
import { createMemoryStorage } from "../runtime/persistence/index.ts";
import { encodeRecording, seek } from "../runtime/sim/index.ts";
import { root } from "./agent/window.mjs";

const { values: options } = parseArgs({ options: {
  window: { type: "boolean" }, browser: { type: "boolean" }, keep: { type: "boolean" }, out: { type: "string" },
} });
const out = resolve(options.out ?? join(root, "target/two-storey"));
mkdirSync(out, { recursive: true });
const ENTRY = "demos/two-storey-encounter/encounter-visual.ts";

/** Turns of a route after which a save is kept: on the stairs, in the middle of both fights, and with a broken floor. */
const SAVES = [["fight", 6], ["fight", 11], ["shield", 12], ["trick", 28]];

/** The world after some turns of a route. */
const worldAfter = (route, turns) => seek(encounter, record(routes[route]), turns);

/** What an old version of the game leaves behind. It is written once and never again, so that later rules meet the real thing. */
function keep() {
  const file = join(root, `demos/two-storey-encounter/history/revision-${encounter.revision}.json`);
  if (existsSync(file)) throw new Error(`${file} exists. Raise the revision of the rules, or it would no longer be what that revision did`);
  const played = Object.entries(routes).map(([name, actions]) => [name, { recording: encodeRecording(record(actions)), trace: traceOf(actions) }]);
  const saves = SAVES.map(([route, turns]) => {
    const storage = createMemoryStorage();
    const store = openSaves(storage);
    const saved = store.save(worldAfter(route, turns), { label: `${route}, turn ${turns}` });
    assert.ok(saved.ok, saved.message);
    return { route, turns, text: store.readRaw() };
  });
  writeFileSync(file, `${JSON.stringify({ revision: encounter.revision, saveVersion: saveRules.version, routes: Object.fromEntries(played), saves }, null, 1)}\n`);
  console.log(`Wrote ${file}`);
}

if (options.keep) keep();
