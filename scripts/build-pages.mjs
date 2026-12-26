// Node 24. Build a folder with playable games and a page that lists them, for GitHub Pages or any other web server.
//
//   node scripts/build-pages.mjs [folder]     default: dist/pages
//
// It publishes nothing. .github/workflows/pages.yml does, and only when a maintainer starts it.
// docs/publishing-guide.md#playable-demos has the steps.
import { spawnSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { buildBrowser, writeBuild } from "../runtime/browser/build.mjs";

const root = join(import.meta.dirname, "..");

/** Each has to work with keys and on a touch screen. */
export const GAMES = [
  {
    folder: "museum-cat", title: "The Museum Cat", entry: "demos/museum-cat/src/visual.ts",
    shows: "You are a cat in a museum at night. Push the vases from their stands, and be asleep on your cushion before a guard is sure of what he saw. Five rooms, with high shelves, lamps to switch off and a dog that hears you.",
    play: "On a phone, the left thumb walks, and gently pushed it sneaks. Jump, Paw and Meow are on the right. With keys: arrows, Shift, Space, E and M. A gamepad works too.",
  },
  {
    folder: "gatehouse", title: "The Gatehouse", entry: "demos/two-storey-encounter/encounter-visual.ts",
    shows: "A building with two floors, a guard with a key, a bat and a floor that breaks. Turns, lamps that light only what they see, and saved games.",
    play: "Click or tap to walk and act. The arrow keys walk too, and the line below the picture names the other keys.",
  },
  {
    folder: "hunt", title: "The Hunt", entry: "demos/two-storey-ruin/hunt-visual.ts",
    shows: "A ruin with two floors and a relic upstairs. A ghoul hunts you over the stairs, and a raven flies. What hides you is cut away.",
    play: "Click or tap to walk one step. R starts again.",
  },
  {
    folder: "breakout", title: "Breakout", entry: "demos/breakout/breakout-visual.ts",
    shows: "Real-time rules in fixed ticks. The game is the same at any frame rate, and its runs can be recorded and played again.",
    play: "Arrow keys and Space, or the buttons on a touch screen. P pauses.",
  },
  {
    folder: "platformer", title: "Platformer", entry: "demos/platformer/platformer-visual.ts",
    shows: "Running, jumping and coins, as one small set of rules that keys, tests and coding agents share.",
    play: "Arrow keys and Space, or the buttons on a touch screen. R starts again.",
  },
  {
    folder: "dash", title: "Platformer with a dash", entry: "demos/gamepad-platformer/gamepad-platformer.ts",
    shows: "One map of actions for keys, a gamepad and a touch screen, with particles and a camera that follows.",
    play: "Arrow keys and Space, or the buttons on a touch screen. Right, right and Shift, one after the other, is a dash.",
  },
];

export function indexPage(revision) {
  const source = "https://github.com/jsvd/arcane";
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Arcane: playable demos</title>
<link rel="icon" href="data:,">
<style>
:root { color-scheme: light dark; --page: light-dark(#f6f3ea, #19192a); --text: light-dark(#232336, #f4efe2); --soft: light-dark(#5a5a70, #b9b5c8); --card: light-dark(#fff, #26263c); --accent: light-dark(#8a4a00, #ffc46b); }
body { margin: 0 auto; max-width: 44rem; padding: 2rem 1rem 3rem; background: var(--page); color: var(--text); font: 1rem/1.5 system-ui, sans-serif; }
h1 { margin: 0 0 .5rem; font-size: 1.8rem; line-height: 1.2; }
h2 { margin: 0 0 .25rem; font-size: 1.15rem; }
a { color: var(--accent); }
ul { list-style: none; margin: 1.5rem 0; padding: 0; display: grid; gap: .75rem; }
li a { display: block; padding: 1rem; border-radius: .5rem; background: var(--card); color: inherit; text-decoration: none; }
li a:hover h2, li a:focus-visible h2 { text-decoration: underline; }
li h2 { color: var(--accent); }
li p { margin: 0; }
.soft { color: var(--soft); font-size: .92rem; }
li .soft { margin-top: .35rem; }
#missing { padding: 1rem; border: 2px solid var(--accent); border-radius: .5rem; }
</style>
</head>
<body>
<h1>Arcane: playable demos</h1>
<p>Small games made with <a href="${source}">Arcane</a>, a 2D game engine in Rust and TypeScript. Each one is the TypeScript of the repository, built for a browser.</p>
<p id="missing" role="alert" hidden>This browser cannot start the games, because it has no WebGPU or no graphics device for it. Chrome and Edge have WebGPU, and Safari from macOS 26 and iOS 26.</p>
<ul>
${GAMES.map(({ folder, title, shows, play }) => `<li><a href="${folder}/"><h2>${title}</h2><p>${shows}</p><p class="soft">${play}</p></a></li>`).join("\n")}
</ul>
<p class="soft">The games need a browser with WebGPU: Chrome, Edge, or Safari from macOS 26 and iOS 26. They were tried in Chrome on a Mac, and two of them on an iPhone. Firefox, Windows and Android were not tried. Sound starts with the first click, touch or key. Saved games stay in this browser.</p>
<p class="soft"><a href="${source}/tree/${revision}/demos">Source of the games</a>, revision ${revision.slice(0, 8)}. <a href="${source}/blob/${revision}/docs/browser.md">How a game is built for a browser</a>.</p>
<script type="module">
if (!await navigator.gpu?.requestAdapter()) document.querySelector("#missing").hidden = false;
</script>
</body>
</html>
`;
}

if (import.meta.main) {
  const out = resolve(process.argv[2] ?? join(root, "dist/pages"));
  for (const { folder, title, entry } of GAMES) {
    const { files } = buildBrowser({ entry: join(root, entry), title });
    writeBuild(files, join(out, folder));
    console.log(`${folder}: ${files.size} files`);
  }
  const revision = spawnSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" }).stdout.trim();
  writeFileSync(join(out, "index.html"), indexPage(revision));
  console.log(`${out}: open it through a web server, such as npx http-server ${out}`);
}
