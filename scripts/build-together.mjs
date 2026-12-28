// Node 24. Build demos/together as a page that lies on a meeting point and uses it.
//
//   node scripts/build-together.mjs [folder]                              default: dist/together
//   cd templates/meeting && npx wrangler deploy --assets ../../dist/together
//
// It publishes nothing itself.
import { readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { buildBrowser, writeBuild } from "../runtime/browser/build.mjs";

const root = join(import.meta.dirname, "..");
const folder = resolve(process.argv[2] ?? join(root, "dist/together"));
writeBuild(buildBrowser({ entry: join(root, "demos/together/together-visual.ts"), title: "Two Heads and a Ball" }).files, folder);
const page = join(folder, "index.html");
const html = readFileSync(page, "utf8");
const first = html.indexOf('<script type="module"');
if (first < 0) throw new Error("The page has no script that the address could stand before");
writeFileSync(page, `${html.slice(0, first)}<script>GAME_MEETING = location.origin;</script>\n${html.slice(first)}`);
console.log(`${folder}: the page. Now, in templates/meeting: npx wrangler deploy --assets ../../dist/together`);
