// The page of gallery.mjs. Values of the game are text and never markup.
export const galleryPage = (found) => `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>Assets of the game</title>
<style>
:root { color-scheme: dark; --ground: #1d1f2b; --card: #2a2d3d; --ink: #eef0f7; --soft: #a9aec4; --mark: #ffc861; --bad: #ff8d7d; }
* { box-sizing: border-box; min-width: 0; }
body { margin: 0; background: var(--ground); color: var(--ink); font: 16px/1.45 system-ui, sans-serif; }
main { max-width: 1180px; margin: auto; padding: 20px max(16px, env(safe-area-inset-right, 0px)) 120px max(16px, env(safe-area-inset-left, 0px)); }
h1 { margin: 0 0 4px; font-size: 30px; line-height: 1.1; }
h2 { margin: 32px 0 10px; font-size: 21px; }
h3 { margin: 18px 0 8px; font-size: 15px; font-weight: 600; color: var(--soft); overflow-wrap: anywhere; }
p { margin: 0 0 8px; max-width: 70ch; }
.soft { color: var(--soft); font-size: 14px; }
.bad { color: var(--bad); }
.grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(112px, 1fr)); gap: 8px; }
.grid.wide { grid-template-columns: repeat(auto-fill, minmax(min(100%, 230px), 1fr)); }
button { font: inherit; color: inherit; border: 2px solid transparent; border-radius: 10px; background: var(--card); padding: 8px; min-height: 44px; cursor: pointer; text-align: center; overflow-wrap: anywhere; }
button:hover, button:focus-visible { border-color: var(--mark); outline: none; }
button.on { border-color: var(--mark); }
.grid button { display: flex; flex-direction: column; align-items: center; justify-content: flex-end; gap: 6px; font-size: 14px; }
canvas, .grid img { max-width: 100%; max-height: 180px; image-rendering: pixelated; background: repeating-conic-gradient(#3a3e52 0 25%, #333749 0 50%) 0 0 / 16px 16px; border-radius: 4px; }
.loud { width: 100%; height: 6px; border-radius: 3px; background: #44495f; } .loud i { display: block; height: 100%; border-radius: 3px; background: var(--mark); }
#about { position: fixed; inset: auto 0 0 0; background: #12131c; border-top: 2px solid var(--mark); padding: 12px max(16px, env(safe-area-inset-right, 0px)) max(12px, env(safe-area-inset-bottom, 0px)) max(16px, env(safe-area-inset-left, 0px)); }
#about div { max-width: 1148px; margin: auto; }
#about[hidden] { display: none; }
#about p { overflow-wrap: anywhere; }
#line { display: flex; gap: 8px; flex-wrap: wrap; }
#note { flex: 1 1 200px; font: inherit; color: inherit; background: var(--card); border: 1px solid #565c78; border-radius: 10px; padding: 8px 10px; min-height: 44px; }
#copy { background: var(--mark); color: #251a04; font-weight: 600; padding-inline: 16px; }
</style>
</head>
<body>
<main>
<h1 id="title"></h1>
<p class="soft" id="totals"></p>
<section id="wrong"></section>
<section id="all"></section>
</main>
<aside id="about" aria-live="polite" hidden><div>
<p id="what"></p><p class="soft" id="facts"></p>
<div id="line"><input id="note" aria-label="Note for the agent" placeholder="What should change?"><button id="copy">Copy for the agent</button></div>
</div></aside>
<script type="application/json" id="data">${JSON.stringify({ name: found.name, assets: found.assets, missing: found.missing, played: found.played }).replaceAll("<", "\\u003c")}</script>
<script>
{
const { name, assets, missing, played } = JSON.parse(document.querySelector("#data").textContent);
const $ = (id) => document.querySelector("#" + id);
const make = (tag, into, text, className) => { const element = document.createElement(tag); if (text !== undefined) element.textContent = text; if (className) element.className = className; into.append(element); return element; };
const size = (bytes) => (bytes < 1e6 ? Math.ceil(bytes / 1000) + " KB" : (bytes / 1e6).toFixed(1) + " MB");
const sum = (list) => size(list.reduce((all, { bytes }) => all + bytes, 0));
const USE = { loaded: "loaded in what was played", named: "named in the source, but not loaded in what was played", nowhere: "named nowhere in the source, and not loaded" };
const still = matchMedia("(prefers-reduced-motion: reduce)").matches;

$("title").textContent = "Assets of " + name;
document.title = "Assets of " + name;
const largest = [...assets].sort((a, b) => b.bytes - a.bytes).slice(0, 3).map(({ path, bytes }) => path.split("/").at(-1) + " " + size(bytes)).join(", ");
$("totals").textContent = assets.length + " files, " + sum(assets) + ". "
  + (played ? (played.stopped ? played.entry + " stopped while it was played: " + played.stopped + ". " : sum(assets.filter(({ use }) => use === "loaded")) + " of it are loaded in five seconds of " + played.entry + ". ") : "No game was played. ")
  + (largest ? "Largest: " + largest + "." : "");

let chosen = null;
function choose(button, asset, sprite) {
  document.querySelector("button.on")?.classList.remove("on");
  button.classList.add("on");
  chosen = { asset, sprite };
  $("about").hidden = false;
  $("what").textContent = (sprite ? sprite.name + ", in " : "") + asset.path;
  $("facts").textContent = [
    sprite && sprite.frames.length + (sprite.frames.length === 1 ? " frame" : " frames") + " of " + sprite.frames[0].slice(2).join(" x ") + " pixels" + (sprite.fps ? ", " + sprite.fps + " a second" : ""),
    asset.seconds && asset.seconds + " s, " + asset.loud + " dB", size(asset.bytes), asset.made && "made by " + asset.made, asset.license || "no license found", asset.origin, USE[asset.use], ...(asset.strange || []),
  ].filter(Boolean).join(" · ");
}
$("copy").onclick = async () => {
  const { asset, sprite } = chosen, note = $("note").value.trim();
  const text = (sprite ? 'The sprite "' + sprite.name + '" in ' : "") + asset.path + (asset.made ? ", made by " + asset.made : "") + ": " + (note || "(no note)");
  try { await navigator.clipboard.writeText(text); $("copy").textContent = "Copied"; } catch { $("note").value = text; $("note").select(); $("copy").textContent = "Copy it from here"; }
  setTimeout(() => { $("copy").textContent = "Copy for the agent"; }, 2000);
};

const problems = [
  ["Missing, although the game asked for it", missing], ["Do not fit style.json", assets.flatMap(({ path, strange = [] }) => strange.map((problem) => path + ": " + problem))], ["Without a license", assets.filter(({ license }) => !license).map(({ path }) => path)],
  ["Named nowhere in the source, and not loaded", assets.filter(({ use }) => use === "nowhere").map(({ path }) => path)],
].filter(([, list]) => list.length);
if (problems.length) {
  make("h2", $("wrong"), "Look at these");
  for (const [title, list] of problems) { make("p", $("wrong"), title + ": " + list.length, "bad"); make("p", $("wrong"), list.join(", "), "soft").style.overflowWrap = "anywhere"; }
}

const moving = [];
function pictures(list) {
  for (const asset of list) {
    if (!asset.animations) continue;
    make("h3", $("all"), asset.path + " · " + size(asset.bytes));
    const grid = make("div", $("all"), undefined, "grid"), image = new Image();
    image.src = asset.address;
    for (const sprite of asset.animations) {
      const button = make("button", grid), canvas = make("canvas", button), [, , w, h] = sprite.frames[0];
      const zoom = Math.max(1, Math.min(4, Math.floor(96 / Math.max(w, h))));
      canvas.width = w; canvas.height = h; canvas.style.width = w * zoom + "px";
      make("span", button, sprite.name);
      button.onclick = () => choose(button, asset, sprite);
      const one = { image, context: canvas.getContext("2d"), sprite, shown: -1 };
      moving.push(one);
      image.addEventListener("load", () => draw(one, 0));
    }
  }
  const whole = list.filter(({ animations }) => !animations);
  if (!whole.length) return;
  make("h3", $("all"), "Whole pictures");
  const grid = make("div", $("all"), undefined, "grid wide");
  for (const asset of whole) {
    const button = make("button", grid), image = make("img", button);
    image.loading = "lazy"; image.alt = ""; image.src = asset.address;
    make("span", button, asset.path.split("/").at(-1));
    button.onclick = () => choose(button, asset);
  }
}
function draw(one, frame) {
  if (frame === one.shown || !one.image.complete) return;
  one.shown = frame;
  const [x, y, w, h] = one.sprite.frames[frame];
  one.context.clearRect(0, 0, w, h);
  one.context.drawImage(one.image, x, y, w, h, 0, 0, w, h);
}
let sound = null;
function sounds(list) {
  const grid = make("div", $("all"), undefined, "grid");
  for (const asset of list) {
    const button = make("button", grid);
    make("span", button, asset.path.split("/").at(-1).replace(/\\.\\w+$/, ""));
    make("span", button, asset.seconds ? asset.seconds + " s · " + asset.loud + " dB" : size(asset.bytes), "soft");
    // From silence at -50 dB to the most that there can be
    if (asset.loud !== undefined) make("i", make("div", button, undefined, "loud")).style.width = Math.max(2, Math.min(100, (asset.loud + 50) * 2)) + "%";
    button.onclick = () => { sound?.pause(); sound = new Audio(asset.address); sound.play().catch(() => {}); choose(button, asset); };
  }
}
for (const [title, kind, show] of [["Pictures", "picture", pictures], ["Sounds", "sound", sounds]]) {
  const list = assets.filter((asset) => asset.kind === kind);
  if (!list.length) continue;
  make("h2", $("all"), title + " · " + list.length + " files, " + sum(list));
  show(list);
}
if (!still) requestAnimationFrame(function next(now) {
  for (const one of moving) if (one.sprite.frames.length > 1) draw(one, Math.floor((now / 1000) * (one.sprite.fps || 8)) % one.sprite.frames.length);
  requestAnimationFrame(next);
});
}
</script>
</body>
</html>
`;
