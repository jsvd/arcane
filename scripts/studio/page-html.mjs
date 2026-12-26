// The page around the game. `kind` is "server" with the local server, and "prepared" for static files without an agent.
import { readFileSync } from "node:fs";

const css = readFileSync(new URL("./page.css", import.meta.url), "utf8");

const escaped = (text) => text.replace(/[&<>"]/g, (letter) => `&#${letter.charCodeAt(0)};`);

/** `texts`: files that the game reads, for boot.ts. */
export const pageHtml = ({ kind, preload = [], texts = [] }) => `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>Arcane, shared</title>
<link rel="icon" href="data:,">
<style>
${css}</style>
${preload.map((address) => `<link rel="modulepreload" href="${address}">`).join("\n")}
</head>
<body data-kind="${kind}" data-texts="${escaped(JSON.stringify(texts))}">
<header>
  <h1></h1>
  <button id="agent" data-page="join"></button>
</header>
<main>
  <canvas data-tool="execute_action point" aria-label="The game. While it is stopped, tap a thing to point at it"></canvas>
  <p id="events" aria-live="polite"></p>
</main>
<section id="time" aria-label="Timeline">
  <button id="back" data-tool="go_to" aria-label="One turn back">◀</button>
  <div id="track" data-tool="go_to" role="slider" tabindex="0" aria-label="Turn"></div>
  <button id="forward" data-tool="go_to" aria-label="One turn forward">▶</button>
</section>
<section id="panel"><div id="ask" class="paper agent"></div><div id="body"></div></section>
<ol id="log" class="log" aria-label="What was done"></ol>
<div id="cursor" aria-hidden="true" hidden><svg width="22" height="26" viewBox="0 0 22 26"><path d="M2 2v19l5.5-4.6 3.4 7.6 3.6-1.6-3.4-7.4H18z"/></svg><span>Agent</span></div>
<div id="ring" aria-hidden="true" hidden></div>
<nav hidden><div id="cross" hidden></div><div id="buttons" hidden></div></nav>
<p id="message" role="alert" hidden></p>
<noscript><p id="message">This page needs JavaScript.</p></noscript>
<script type="module" src="code/studio/boot.js"></script>
</body>
</html>
`;
