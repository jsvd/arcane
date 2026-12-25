/** The shared page: draws what the session shows, and turns clicks into its tools. It has no state of the game itself. */
import { startOptions } from "../../runtime/game/start.ts";
import { getCamera, getMousePosition, getMouseWorldPosition, getViewportSize, isMouseButtonPressed, onFrame, setBackgroundColor, setCamera, setMinViewport } from "../../runtime/rendering/index.ts";
import { _hashWorld } from "../../runtime/sim/compare.ts";
import type { World } from "../../runtime/sim/index.ts";
import type { Place, Point, StudioGame } from "./game.ts";
import type { Answer, Note } from "./notes.ts";
import { openPreparedProject } from "./prepared.ts";
import type { Storage } from "./prepared.ts";
import { createSession } from "./session.ts";
import type { Call, Project, Reply, Version } from "./session.ts";

const { document, window, navigator, fetch, EventSource, ResizeObserver, sessionStorage, location, URLSearchParams, setTimeout, clearTimeout } = globalThis as any;
const find = (selector: string): any => document.querySelector(selector);
const hasServer = document.body.dataset.kind === "server";
const options = new URLSearchParams(location.search);
// A page for testing refuses options that nobody asks for
startOptions({ new: "", light: "", pace: "", reload: "" });

type Child = string | null | false | undefined | any | readonly Child[];
/** Make an element. `tool` and `args`: what a click calls. */
function h(tag: string, { tool, args, on, ...props }: Record<string, any> = {}, ...children: Child[]): any {
  const element = document.createElement(tag);
  for (const [name, value] of Object.entries(props)) if (value !== undefined && value !== false) element.setAttribute(name, value === true ? "" : value);
  if (tool) {
    element.dataset.tool = tool;
    element.addEventListener("click", () => void use(tool, typeof args === "function" ? args() : args));
  }
  for (const [name, handler] of Object.entries(on ?? {})) element.addEventListener(name, handler);
  element.append(...children.flat(9).filter((child: Child) => child !== null && child !== undefined && child !== false));
  return element;
}

const post = async (path: string, body: unknown): Promise<any> => {
  const response = await fetch(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error);
  return result;
};

// The code of a game gives its frame to onFrame(), which puts it here. The page decides when it runs
Object.defineProperty(window, "__frameCallback", { get: () => frame, set: (callback) => { window.__gameFrame = callback; }, configurable: true });

const loadVersion = async (version: string) => (await import(`../${version}/scripts/studio/gatehouse.js`)).studioGame;
/** What the server says beside the project: how an agent joins, who did, and whether the files can be played. */
type Joining = Readonly<{ url: string; command: string }>;
type Agent = Readonly<{ name: string | null; waits: number; at: number }>;
let join: Joining | null = null;
let agent: Agent = { name: null, waits: 0, at: 0 };
/** What the page has to say about the files, such as that they do not load. */
let filesNews: string | null = null;
const brokenFiles = (error: string): string => `Your files cannot be played now, so the page goes on without your last edit. ${error}`;

async function openServerProject(): Promise<Project> {
  const { now, notes, join: joining, agent: heard, broken, isOwn } = await (await fetch("project")).json();
  [join, agent] = [joining, heard];
  if (broken) filesNews = brokenFiles(broken);
  return {
    now, notes, load: isOwn ? async (version) => (await import(`../${version}/adapter.js`)).studioGame : loadVersion,
    save: async (note) => (await post("project/save", note)).file,
    offer: (_, { branch, diff }) => post("project/offer", { branch, diff }),
    keep: (answer) => post("project/keep", answer),
  };
}

/** A phone throws pages away that are not looked at. In a frame that forbids storage, a reload starts over. */
const storage: Storage = {
  get(name) {
    if (options.has("new")) return null;
    try {
      return sessionStorage.getItem(`studio:${location.pathname}:${name}`);
    } catch {
      return null;
    }
  },
  set(name, text) {
    try {
      sessionStorage.setItem(`studio:${location.pathname}:${name}`, text);
    } catch { /* As said */ }
  },
};
const prepared = hasServer ? null : await openPreparedProject(loadVersion, storage);
const project = prepared ?? await openServerProject();
const session = await createSession(project, { saved: storage.get("session") ?? undefined, hasPerson: true });
/** Nobody should take a script for an agent. */
const AGENT = hasServer ? "Agent" : "Script";
let view = session.observe();
/** Where the change went that was kept last. */
let kept: string | null = null;
/** Why the last call was refused. */
let refused: string | null = null;
let draft = "";
/** Whether the panel says how an agent joins. */
let isJoining = false;

function hear({ ok, error, where }: Reply): void {
  if (ok && !filesNews?.startsWith("Your files cannot")) filesNews = null;
  refused = ok ? null : error!;
  if (ok) kept = (where as string | undefined) ?? null;
}
async function use(name: string, args: Record<string, unknown> = {}): Promise<void> {
  if (name === "answer_agent" && args.look) await showCursor(asking!.name, asking!.args);
  const reply = await session.call(name, args);
  hear(reply);
  if (reply.ok && ["write_note", "say_why"].includes(name)) draft = "";
  if (reply.ok) isJoining = false;
  render();
  if (reply.ok && name === "write_note" && prepared) void answerFromScript(reply.note as number);
}

// The picture

/**
 * For checks: where a thing is on the screen. Everything else they do with fingers and a mouse. A frame with the light
 * of the game takes half a second without a graphics card, so they turn it off.
 */
const studioPage = {
  session, isLit: options.get("light") !== "off",
  at: (thing: string) => onScreen(session.shown.studio.placeOf(session.shown.state, thing)!),
};
window.__studio = studioPage;
/** Pixels at the lower edge for what happened in the turn. */
const WORDS = 28;
/** Milliseconds that an agent's cursor takes to a button, so that a person can follow. Checks set 0, and nothing moves slowly then. */
const PACE = Number(options.get("pace") ?? 420);
/** 0 before the first frame. */
let zoom = 0;
let middle: Point = { x: 0, y: 0 };
/** A version and a state that an agent wants a picture of. */
let other: { studio: StudioGame; state: any } | null = null;
const canvas = find("canvas");
/** Around what is pointed at, here and in the picture of a note. */
const ring = find("#ring");
/** The cursor of an agent, and the thing that it points at. */
const cursor = find("#cursor");
let cursorOn: string | null = null;
const moveCursor = ({ x, y }: Point) => { cursor.style.transform = `translate(${x}px, ${y}px)`; };
const RING = 34;

/** Show all of the building. */
function frameBounds({ bounds }: StudioGame): void {
  const { width, height } = getViewportSize();
  const { left, right, top, bottom } = bounds!;
  const goal = Math.min(width / (right - left), (height - WORDS) / (bottom - top), 3);
  // The room for the picture changes with the panel. The building grows into it instead of jumping
  zoom = zoom === 0 || Math.abs(goal - zoom) < .005 || !PACE ? goal : zoom + (goal - zoom) * .3;
  middle = { x: (left + right) / 2, y: (top + bottom) / 2 + WORDS / 2 / zoom };
  // A tenth of a pixel beside the grid: where an edge of a tile meets the middle of a pixel, the ground shows through
  const pixel = 1 / (zoom * window.devicePixelRatio);
  const beside = (at: number): number => (Math.round(at / pixel) + .1) * pixel;
  setCamera(beside(middle.x - width / 2 / zoom), beside(middle.y - height / 2 / zoom), zoom, { disableRounding: true });
}

/** What a version shows cannot be drawn. The text for the person, once for each. */
const failed = new Map<StudioGame, string>();
function attempt(studio: StudioGame, run: () => void): void {
  try {
    run();
  } catch (error) {
    if (failed.has(studio)) return;
    console.warn(error);
    failed.set(studio, `This version stops while it is drawn or played. ${error}`);
    if (!other) void Promise.resolve().then(render);
  }
}

/** Draw a state. The page does it alone, and no key plays. */
onFrame(() => {
  const { studio, state, pointed } = other ? { ...other, pointed: null } : session.shown;
  if (studio.bounds) frameBounds(studio);
  attempt(studio, () => studio.draw(state, pointed, studioPage.isLit));
  if (!other) drawRing();
  if (!other && isMouseButtonPressed(0)) tap(getMouseWorldPosition());
});
const drawAlone: () => void = window.__gameFrame;
delete window.__gameFrame;

function drawRing(): void {
  const { studio, state, pointed } = session.shown;
  const place = pointed === null ? null : studio.placeOf(state, pointed);
  ring.hidden = !place;
  if (!place) return;
  const { x, y, r } = onScreen(place);
  // The building may move while an agent points at something in it
  if (cursorOn !== null && cursorOn === pointed) moveCursor({ x, y });
  ring.style.transform = `translate(${x}px, ${y}px) scale(${r / RING})`;
}

/** The code of the game has played, and the page has not taken it over yet. */
let isTaking = false;
/** One frame. While a game is played, its own code draws it and reads its keys. */
function frame(): void {
  const { studio, world, mode } = other ? { ...other, world: null, mode: "stopped" } : session.shown;
  setBackgroundColor(studio.background);
  const { width, height } = studio.minViewport ?? { width: 0, height: 0 };
  setMinViewport(width, height);
  if (mode === "stopped" || !studio.frame || failed.has(studio)) return drawAlone();
  if (isTaking) return;
  ring.hidden = true;
  attempt(studio, () => {
    const played = studio.frame!(world!);
    if (played) {
      isTaking = true;
      void take(played).finally(() => { isTaking = false; });
    }
  });
}

/** What the keys of the game did becomes a turn of the page. */
async function take(played: Exclude<ReturnType<NonNullable<StudioGame["frame"]>>, null>): Promise<void> {
  if ("actions" in played) {
    for (const { type, ...args } of played.actions) await use("execute_action", { name: type, args });
    return;
  }
  // The game went on from another world by itself. Its first one is a turn of the page. Others, such as a save, are not
  const first = session.first();
  if (_hashWorld(played.jumped) === _hashWorld(first)) {
    await use("go_to", { line: 1, tick: first.tick });
    return use("resume");
  }
  refused = "This page keeps the turns itself, so the game cannot load or restart. Drag the timeline to go back";
  render();
}

function tap(point: Point): void {
  const { studio, state, mode } = session.shown;
  const thing = studio.pick(state, point, getMousePosition());
  if (mode === "stopped") return void use("point", { thing });
  const action = thing === null ? null : studio.tap(state, thing);
  if (!action) {
    refused = thing === null ? null : "There is no way there";
    return render();
  }
  const { type, ...args } = action;
  void use("execute_action", { name: type, args });
}

/** Where something is on the page, in CSS pixels. */
const onScreen = ({ x, y, r, screenSpace }: Place): Point & { r: number } => {
  const { left, top, width } = canvas.getBoundingClientRect();
  const scale = width / getViewportSize().width;
  const camera = screenSpace ? { x: 0, y: 0, zoom: 1 } : getCamera();
  const size = camera.zoom * scale;
  return { x: left + (x - camera.x) * size, y: top + (y - camera.y) * size, r: r === undefined ? RING : Math.max(r * size + 4, 20) };
};

/** What was just drawn as PNG, with a ring around what is pointed at. At most 640 pixels wide, so that a note stays small. */
function copyPicture(): string {
  const scale = Math.min(1, 640 / canvas.width);
  const copy = document.createElement("canvas");
  [copy.width, copy.height] = [Math.round(canvas.width * scale), Math.round(canvas.height * scale)];
  const pen = copy.getContext("2d");
  pen.drawImage(canvas, 0, 0, copy.width, copy.height);
  const { studio, state, pointed } = session.shown;
  const place = pointed !== null && !other && studio.placeOf(state, pointed);
  if (place) {
    const { left, top, width } = canvas.getBoundingClientRect();
    const { x, y, r } = onScreen(place);
    const ratio = copy.width / width;
    pen.beginPath();
    pen.arc((x - left) * ratio, (y - top) * ratio, r * ratio, 0, 7);
    pen.strokeStyle = "#ffedb0";
    pen.lineWidth = 3 * ratio;
    pen.stroke();
  }
  return copy.toDataURL("image/png");
}
// Drawn at once and not with the next frame, because a page in the background has none. The browser shows only what was
// drawn last, so the person sees nothing of another version
session.pictureWith(async (asked) => {
  other = asked ?? null;
  const draw = () => isTaking ? drawAlone() : frame();
  draw();
  const picture = copyPicture();
  other = null;
  if (asked) draw();
  return picture;
});

// The timeline

const track = find("#track");
const LANE = 13;
/** Where the first lane is. The turn is written above it, and notes are below the last one. */
const TOP = 27;
const COLORS: Record<string, string> = { old: "var(--old)", new: "var(--new)", A: "var(--a)", B: "var(--b)" };
type Lines = ReturnType<typeof session.observe>["lines"];
const colorOf = ({ name, rules }: Lines[number]): string => name ? COLORS[name] : rules === "with an offered change" ? "var(--new)" : "var(--old)";
const labelOf = (name: string): string => ({ old: "As it is", new: "Changed" })[name] ?? name;

/** The lines that fit: the one that is shown, those of a trial, and then the newest. */
function lanes(): Lines[number][] {
  const room = Math.floor((track.clientHeight - TOP - 14) / LANE) + 1;
  const rank = (line: Lines[number]) => line.line === view.line ? 0 : line.name ? 1 : line.line === 1 ? 2 : 3;
  return [...view.lines].sort((a, b) => rank(a) - rank(b) || b.line - a.line).slice(0, room).sort((a, b) => a.line - b.line);
}
const longest = () => Math.max(...lanes().map(({ to }) => to), 8);
const EDGE = 14;
const xOf = (tick: number): number => EDGE + tick / longest() * (track.clientWidth - 2 * EDGE);
const laneY = (index: number): number => TOP + index * LANE;

function drawTrack(): void {
  const shown = lanes();
  const rows = new Map(shown.map((line, i) => [line.line, laneY(i)]));
  const step = (track.clientWidth - 2 * EDGE) / longest();
  const parts = shown.map((line, i) => {
    const y = laneY(i);
    const from = line.parent && rows.has(line.parent.line) ? `M${xOf(line.from)} ${rows.get(line.parent.line)}C${xOf(line.from) + step / 2} ${rows.get(line.parent.line)} ${xOf(line.from)} ${y} ${xOf(line.from) + step} ${y}` : `M${xOf(line.from)} ${y}`;
    const isShown = line.line === view.line;
    const to = line.to > line.from ? `H${xOf(line.to)}` : "";
    const dots = step >= 9 ? Array.from({ length: line.to - line.from }, (_, j) => `<circle cx="${xOf(line.from + 1 + j)}" cy="${y}" r="${isShown ? 3.5 : 2.5}"/>`).join("") : "";
    const start = to ? "" : `<circle cx="${xOf(line.from)}" cy="${y}" r="3.5"/>`;
    // Before the line, where nothing else is, or after it near the left edge
    const isLeft = xOf(line.from) > 90;
    const name = line.name ? `<text class="name" x="${isLeft ? xOf(line.from) - 12 : Math.max(xOf(line.to), xOf(view.tick)) + 12}" y="${y + 4}" text-anchor="${isLeft ? "end" : "start"}">${labelOf(line.name)}</text>` : "";
    return `<g style="stroke:${colorOf(line)};opacity:${isShown ? 1 : .5}"><path d="${to ? from + to : ""}"/><g style="stroke:none;fill:${colorOf(line)}">${dots}${start}</g></g>${name}`;
  });
  const notes = view.notes.map(({ tick, status }) =>
    `<rect x="${xOf(tick) - 5}" y="${track.clientHeight - 11}" width="10" height="10" rx="1.5" fill="${status === "answered" ? "var(--mint)" : "var(--paper)"}"/>`);
  const x = xOf(view.tick);
  const y = rows.get(view.line)!;
  track.innerHTML = `<svg>${parts.join("")}${notes.join("")}
    <line x1="${x}" x2="${x}" y1="20" y2="${track.clientHeight - 14}" stroke="var(--ink)" stroke-width="1.5"/>
    <circle cx="${x}" cy="${y}" r="8" fill="var(--ink)"/><text text-anchor="middle" x="${Math.min(Math.max(x, 26), track.clientWidth - 26)}" y="13">Turn ${view.tick}</text></svg>`;
  track.setAttribute("aria-valuenow", view.tick);
  track.setAttribute("aria-valuemax", view.last);
  track.setAttribute("aria-valuemin", view.lines.find(({ line }) => line === view.line)!.from);
  const { from } = view.lines.find(({ line }) => line === view.line)!;
  find("#back").disabled = view.tick <= from && !view.lines.find(({ line }) => line === view.line)!.parent;
  find("#forward").disabled = view.tick >= view.last;
}

/** The place in a line where a turn is. Before its fork, that is in the line it came from. */
function placeAt(id: number, tick: number): { tick: number; line: number } {
  const line = view.lines.find((one) => one.line === id)!;
  if (tick < line.from && line.parent) return placeAt(line.parent.line, tick);
  return { line: id, tick: Math.min(Math.max(tick, line.from), line.to) };
}
let dragged: { line: number } | null = null;
let going: { tick: number; line: number } | null = null;
async function goTo(place: { tick: number; line: number }): Promise<void> {
  const isGoing = going !== null;
  going = place;
  if (isGoing) return; // The latest place is taken when the call before is done
  for (let next = going; next; next = going === next ? null as any : going) {
    if (next.tick !== view.tick || next.line !== view.line || view.mode !== "stopped") await use("go_to", next);
  }
  going = null;
}
const tickAt = (clientX: number): number => Math.round((clientX - track.getBoundingClientRect().left - EDGE) / (track.clientWidth - 2 * EDGE) * longest());
track.addEventListener("pointerdown", (event: any) => {
  track.setPointerCapture(event.pointerId);
  const row = Math.round((event.clientY - track.getBoundingClientRect().top - TOP) / LANE);
  const near = lanes()[row];
  const tick = tickAt(event.clientX);
  dragged = { line: near && tick >= near.from - 1 && tick <= near.to + 1 ? near.line : view.line };
  void goTo(placeAt(dragged.line, tick));
});
track.addEventListener("pointermove", (event: any) => { if (dragged) void goTo(placeAt(dragged.line, tickAt(event.clientX))); });
for (const type of ["pointerup", "pointercancel"]) track.addEventListener(type, () => { dragged = null; });
const stepBy = (by: number) => void goTo(placeAt(view.line, view.tick + by));
find("#back").addEventListener("click", () => stepBy(-1));
find("#forward").addEventListener("click", () => stepBy(1));
track.addEventListener("keydown", (event: any) => {
  const by = ({ ArrowLeft: -1, ArrowRight: 1 } as Record<string, number>)[event.key];
  if (by) stepBy(by);
});
new ResizeObserver(() => drawTrack()).observe(track);

// The panel: what can be done now

const button = (tool: string, words: string, args?: unknown, look = "") => h("button", { tool, args, class: look || undefined }, words);
const actionButtons = () => {
  const { studio, state } = session.shown;
  const buttons = studio.buttons(state).map((action) => {
    const { type, ...args } = action;
    return h("button", { tool: "execute_action", args: { name: type, args }, title: studio.say.about?.(action) }, studio.say.action(action));
  });
  return buttons.length > 0 && h("div", { class: "row actions" }, buttons);
};

const diffLines = (diff: string) => diff.split("\n").filter((line) => !/^(diff|index|---|\+\+\+)/.test(line)).flatMap((line) =>
  [h(line[0] === "+" ? "ins" : line[0] === "-" ? "del" : "span", {}, line.replace(/^@@.*?@@ ?/, "… ")), "\n"]);
const code = ({ diff, files }: Answer) => h("details", {}, h("summary", { "data-tool": "read_notes" }, "The code"), h("p", { class: "soft" }, files.join(", ")), h("pre", {}, diffLines(diff)));

const lower = (name: string): string => name[0].toLowerCase() + name.slice(1);
const paper = (note: Note) => h("div", { class: `paper ${note.by}` }, h("small", {}, `${note.by === "person" ? "Your note" : "A note of the agent"} on ${lower(note.about.name)}, turn ${note.moment.tick}`), note.words);
const answerPaper = (answer: Answer) => h("div", { class: "paper agent" }, h("small", {}, answer.prepared ? "Prepared answer. It was written before your note" : "The agent offers a change"), answer.words);

/** Rows of buttons at the lower end of the panel, and what was done before them where there is room. A wide page has a place for that. */
const last = (...rows: Child[][]) => [h("ol", { class: "log" }), h("div", { class: "last" }, rows.filter((row) => row.length > 0).map((row) => h("div", { class: "row" }, row)))];
/** Paper to write on, and the row with what can be done then. */
function field(): Child[] {
  const save = button("write_note", "Save the note", () => ({ words: draft.trim() }), "main");
  const input = h("textarea", {
    class: "paper", rows: 2, "data-tool": "write_note", placeholder: view.pointed ? `What about ${lower(view.pointed.name)}?` : "Or write about this moment", "aria-label": "Your note",
    on: { input: () => { draft = input.value; save.hidden = !draft.trim(); } },
  });
  input.value = draft;
  save.hidden = !draft.trim();
  return [input, last([save, play()])];
}

function cause() {
  const { studio, state } = session.shown;
  if (studio.thing(state, view.pointed!.thing)!.fields.length === 0) return null;
  const change = view.pointed!.last;
  if (!change) return h("p", { class: "soft cause" }, "Nothing has changed it yet");
  return h("p", { class: "soft cause" }, `Turn ${change.tick}: ${change.words.join(", ")}. `, change.by.flatMap(({ words, at }) => [h("b", {}, words), at ? h("code", {}, ` ${at}`) : "", " "]));
}

/** Things that cannot be tapped, because nobody knows where they are drawn, or because they are not drawn at all. */
function partButtons() {
  const { studio, state } = session.shown;
  const hidden = studio.bounds ? [] : studio.things(state).filter((id) => !studio.placeOf(state, id));
  return hidden.length > 0 && h("div", {}, h("p", { class: "soft" }, "Or choose a part of the game:"),
    h("div", { class: "row small" }, hidden.map((thing) => button("point", studio.thing(state, thing)!.name, { thing }))));
}

const play = (look = "") => button("resume", view.tick < view.last ? `Play from turn ${view.tick}` : "Play on", undefined, look);
const noteButtons = () => view.notes.length > 0 && h("div", { class: "row" }, view.notes.slice(-4).map(({ note, name, status }) =>
  button("open_note", `${note}. ${name}: ${({ open: "no answer yet", answered: "an answer!", kept: "kept", dropped: "dropped" })[status]}`, { note })));

/** What went wrong with a dropped change: a tap, or a line. */
const REASONS = ["Too much", "Not enough", "Not what I meant", "It does not work"];
function whyPanel(): Child[] {
  const save = button("say_why", "Send", () => ({ words: draft.trim() }), "main");
  const input = h("input", {
    class: "paper", type: "text", "data-tool": "say_why", placeholder: "Or in your words", "aria-label": "What was wrong with it", enterkeyhint: "send",
    on: { input: () => { draft = input.value; save.hidden = !draft.trim(); }, keydown: ({ key }: any) => { if (key === "Enter" && draft.trim()) save.click(); } },
  });
  input.value = draft;
  save.hidden = !draft.trim();
  return [h("p", {}, hasServer ? "Dropped. What was wrong with it? The agent reads your answer." : "Dropped. What was wrong with it?"),
    h("div", { class: "row two" }, REASONS.map((words) => button("say_why", words, { words }))), h("div", { class: "line" }, input, save)];
}

const isHere = () => agent.name !== null;
/** How an agent joins, for someone who has never done it. */
function joinPanel(): Child[] {
  const command = h("pre", { class: "command", tabindex: "0", "data-page": "copy" }, join!.command);
  const copy = h("button", { class: "main", "data-page": "copy", on: { click: async () => {
    try {
      await navigator.clipboard.writeText(join!.command);
      copy.textContent = "Copied";
    } catch {
      window.getSelection().selectAllChildren(command);
      copy.textContent = "Selected. Copy it now";
    }
  } } }, "Copy the command");
  return [h("p", {}, "Paste this into another terminal. It starts Claude Code, which reads your notes and answers them here. It can only offer changes. You decide."), command, h("div", { class: "row" }, copy),
    h("p", { class: "soft" }, "Other agents use the MCP server at ", h("code", {}, join!.url))];
}

function openNotePanel(id: number) {
  const note = session.note(id)!;
  const { answer } = note;
  const status = view.notes.find((one) => one.note === id)!.status;
  const waits = !hasServer ? "This page has no agent. There are prepared answers for the guard, the bat and the cracked tile."
    : agent.waits > 0 ? `${agent.name} has it now. An answer usually takes some minutes. You can play on.`
    : isHere() ? `${agent.name} sees it when it looks for news. If it has stopped, ask it to read your notes.` : "Your note is saved. Now let an agent join, so that it gets an answer.";
  return [
    paper(note),
    !answer && h("p", { class: "soft" }, waits),
    !answer && hasServer && !isHere() && joinPanel(),
    answer && answerPaper(answer),
    kept && !(view.asksWhy && !answer?.decided?.blind) && h("p", {}, `${kept}.`),
    answer?.decided && !kept && h("p", {}, `${answer.decided.kept === "new" ? "Kept" : "Dropped"} by ${answer.decided.by === "person" ? "you" : "the agent"}${answer.decided.blind ? ", without knowing which was which" : ""}.${answer.decided.why ? ` Your reason: ${answer.decided.why}` : ""}`),
    view.asksWhy && whyPanel(),
    status === "dropped" && !view.asksWhy && isHere() && h("p", { class: "soft" }, `${agent.name} can offer another change. You can play on.`),
    answer && !view.asksWhy && code(answer),
    // Below everything else, because a long answer would push them out of sight
    last(status === "answered" ? [button("try_change", "Try both", { note: id, version: "new", blind: false }, "main"), button("try_change", "Try both blind", { note: id, version: "A", blind: true })]
      : status === "dropped" && !view.asksWhy ? [button("try_change", "Try it again", { note: id, version: "new", blind: false })] : [], [play()]),
  ];
}

/** How the game stands in one version, without what is the same in both. */
function endOf(end: Readonly<Record<string, string>>, name: string): string {
  const [parts, others] = [end[name].split(" · "), Object.entries(end).filter(([one]) => one !== name).flatMap(([, words]) => words.split(" · "))];
  const own = parts.filter((part) => !others.includes(part));
  return (own.length > 0 ? own : parts).join(" · ");
}

function trialPanel() {
  const { showing, blind, from, again, difference, note } = view.trial!;
  const names = blind ? ["A", "B"] : ["old", "new"];
  const words = ({ first }: NonNullable<typeof difference>, name: string) => first!.words[name].join(". ") || "That does not happen";
  return [
    h("div", { class: "pair" }, names.map((name) => h("button", { tool: "try_change", args: { note, version: name, blind }, "aria-pressed": String(showing === name), style: `--line:${COLORS[name]}` }, blind ? `Version ${name}` : labelOf(name)))),
    view.mode === "playing" && actionButtons(),
    difference && (difference.first
      ? h("div", {}, h("p", { class: "soft" }, `Your ${difference.moves === 1 ? "move" : `${difference.moves} moves`} in both. Turn ${difference.first.tick} differs:`),
        h("dl", { class: "versus" }, names.flatMap((name) => [h("dt", { style: `--line:${COLORS[name]}` }, labelOf(name)), h("dd", {}, words(difference, name), h("br"), h("span", { class: "soft" }, endOf(difference.end, name)))])))
      : h("p", { class: "soft" }, `Your ${difference.moves === 1 ? "move goes" : `${difference.moves} moves go`} the same way in both so far.`)),
    // Whoever did not start this, because an agent did, has to see what it is about
    !difference && !blind && answerPaper(session.note(note)!.answer!),
    !difference && h("p", { class: "soft" }, again !== null
      ? `Both start one turn before your note, because that turn goes another way now. Do the same again: “${again}”. Then look at the other version.` : `Both start at turn ${from}. Play, then look at the other.`),
    h("div", { class: "last" },
      h("div", { class: "row" }, view.tick > from && button("try_change", `Again from turn ${from}`, { note, version: showing, blind, again: true }), view.mode === "playing" ? button("pause", "Stop") : play()),
      h("div", { class: "row" }, blind ? names.map((name) => button("keep_version", `Take ${name}`, { version: name }, "main")) : [button("keep_version", "Keep the change", { version: "new" }, "main"), button("keep_version", "Drop it", { version: "old" })])),
  ];
}

/** What the agent would like to show. The page belongs to the person, so nothing moves before they say so. */
const invitation = (): Child[] => view.asked === null ? [] : [h("span", {}, `The agent would like to show you ${view.asked}`),
  button("answer_agent", "Look", { look: true }), h("button", { tool: "answer_agent", args: { look: false }, "aria-label": "Not now" }, "✕")];

function panel(): Child[] {
  if (isJoining) return [h("div", { class: "head" }, h("h2", {}, "Let an agent join"), h("button", { "data-page": "close", "aria-label": "Close", on: { click: () => showJoining(false) } }, "✕")), joinPanel()];
  if (view.trial) return trialPanel();
  if (view.open !== null) return openNotePanel(view.open);
  const { studio, state } = session.shown;
  if (view.mode === "playing") {
    const over = studio.over(state);
    const words = over ? `${over} Go back on the timeline to try something else.` : view.tick === 0 ? studio.goal : view.state;
    const next = !over && view.notes.length === 0 && "If something should be different, stop and point at it.";
    return [h("p", { class: "soft" }, words), actionButtons(), next && h("p", { class: "soft" }, next), noteButtons(), last([button("pause", "Stop and point at something", undefined, "main")])];
  }
  if (!view.pointed) return [h("p", {}, "Tap something in the picture, or drag the timeline."), partButtons(), noteButtons(), field()];
  return [
    h("div", {}, h("div", { class: "head" }, h("h2", {}, view.pointed.name), h("button", { tool: "point", args: { thing: null }, "aria-label": "Close" }, "✕")),
      h("ul", { class: "facts" }, view.pointed.state.map((words) => h("li", {}, words)))),
    cause(), field(),
  ];
}

let painted = "";
/** Where the panel was when it was painted. */
let paintedAt = "";
function render(): void {
  view = session.observe();
  document.body.classList.toggle("stopped", view.mode === "stopped");
  const { studio, mode } = session.shown;
  find("h1").textContent = studio.title;
  document.title = `${studio.title}, shared`;
  document.body.classList.toggle("own", !studio.bounds);
  // The game says it in its own picture while it is played, but not everything
  find("#events").textContent = refused ?? failed.get(studio) ?? filesNews ?? view.events.join(". ");
  drawTrack();
  const { log, tick, events: _, asked: __, ...rest } = view;
  const key = JSON.stringify([rest, view.mode === "stopped" && tick, kept, isJoining, agent.name, agent.waits > 0]);
  const at = JSON.stringify([rest.mode, tick, rest.line, rest.pointed?.name, rest.open, rest.trial, rest.asksWhy, isJoining]);
  // A new panel under the fingers of someone who writes would close the keyboard of a phone
  const isWriting = document.activeElement?.matches?.("textarea, input") && draft !== "" && at === paintedAt;
  if (key !== painted && !isWriting) {
    [painted, paintedAt] = [key, at];
    find("#body").replaceChildren(...panel().flat(9).filter(Boolean));
  }
  find("#ask").replaceChildren(...[invitation()].flat().filter(Boolean));
  const latest = log.at(-1);
  find("#agent").classList.toggle("here", isHere());
  find("#agent").disabled = !hasServer;
  find("#agent").textContent = latest?.who === "agent" ? `${AGENT}: ${lower(latest.words)}` : agentWords();
  for (const list of document.querySelectorAll(".log")) list.replaceChildren(...log.map(({ who, words }) => h("li", { class: who }, h("b", {}, who === "person" ? "You " : `${AGENT} `), words)));
  storage.set("session", session.save());
}

/** Milliseconds after which a quiet agent has probably stopped. While it writes a change, it can be quiet for long. */
const QUIET = 15 * 60_000;
function agentWords(): string {
  if (!hasServer) return "Prepared answers, no agent";
  if (!isHere()) return "Let an agent join";
  return agent.waits > 0 ? `${agent.name} waits for your notes` : Date.now() - agent.at > QUIET ? `${agent.name} is quiet. Let it join again` : `${agent.name} has joined`;
}
function showJoining(isShown: boolean): void {
  isJoining = isShown;
  render();
}
find("#agent").addEventListener("click", () => showJoining(!isJoining));

// The agent: its calls come over the server, and its cursor shows where it clicks

cursor.querySelector("span").textContent = AGENT;
let hideCursor = 0;
/** What the agent asked for last. */
let asking: { name: string; args: Record<string, any> } | null = null;
/** Where a person would click for this call. */
function targetOf(name: string, args: Record<string, any>): Point | null {
  const { studio, state } = session.shown;
  if (name === "point" && args.thing !== null && studio.thing(state, args.thing)) {
    const place = studio.placeOf(state, args.thing);
    return place && onScreen(place);
  }
  if (name === "execute_action") {
    const { surface, gx, gy, target } = args.args ?? {};
    const place = studio.bounds && studio.placeOf(state, target ?? (surface ? `${surface}(${gx},${gy})` : "hero"));
    if (place) return onScreen(place);
    const words = studio.say.action({ ...args.args, type: args.name });
    return middleOf([...document.querySelectorAll(".actions button")].find((one) => one.textContent === words));
  }
  if (name === "go_to") {
    const { left, top } = track.getBoundingClientRect();
    return { x: left + xOf(args.tick), y: top + laneY(Math.max(0, lanes().findIndex(({ line }) => line === (args.line ?? view.line)))) };
  }
  const matches = [...document.querySelectorAll(`button[data-tool="${name}"], textarea[data-tool="${name}"]`)];
  const labels = [args.version && labelOf(args.version), args.version && `Take ${args.version}`];
  const element = matches.find((one) => labels.includes(one.textContent) || (args.version && one.textContent.endsWith(args.version))) ?? matches[0];
  return middleOf(element);
}
function middleOf(element: any): Point | null {
  if (!element) return null;
  const { left, top, width, height } = element.getBoundingClientRect();
  return { x: left + width / 2, y: Math.min(top + height / 2, window.innerHeight - 20) };
}
const pause = (time: number) => new Promise((done) => setTimeout(done, time));

/** Move the cursor of the agent to where it clicks. */
async function showCursor(name: string, args: Record<string, any>): Promise<void> {
  const target = targetOf(name, args);
  if (!target) return;
  clearTimeout(hideCursor);
  cursor.hidden = false;
  cursor.classList.remove("away", "press");
  cursorOn = name === "point" ? args.thing : null;
  moveCursor(target);
  if (PACE) await pause(PACE);
  cursor.classList.add("press");
  hideCursor = setTimeout(() => cursor.classList.add("away"), 6000);
}

async function useAsAgent(name: string, args: Record<string, any>): Promise<Reply> {
  const reply = await session.call(name, args, "agent");
  if (reply.ok && reply.asked) asking = { name, args };
  render();
  return reply;
}

/** Without an agent, a script takes a prepared answer and does with it what an agent would do. */
async function answerFromScript(id: number): Promise<void> {
  const answer = prepared!.answerFor(session.note(id)!);
  if (!answer) return;
  await pause(900);
  await useAsAgent("offer_change", { note: id, ...answer });
}

/** Somebody has edited the files. The person plays on, and their next move uses them. */
async function hearFiles({ version, error }: { version?: Version; error?: string }): Promise<void> {
  try {
    if (version && !await session.adopt(version) && filesNews === null) return;
    filesNews = version ? "Your files have changed. The next move uses them" : brokenFiles(error!);
  } catch (failure) {
    filesNews = brokenFiles(String(failure));
  }
  render();
}

if (hasServer) {
  const events = new EventSource("events");
  events.onmessage = async ({ data }: any) => {
    const what = JSON.parse(data);
    if (what.type === "agent") {
      agent = what;
      if (what.name) isJoining = false;
      return render();
    }
    if (what.type === "files") return hearFiles(what);
    await post("answer", { id: what.id, reply: await useAsAgent(what.name, what.args) });
  };
}

// A button keeps the focus after a click, and then Space would press it and play too. Whoever uses Tab keeps it, and the
// game does not hear those keys
document.addEventListener("click", ({ target, detail }: any) => { if (detail > 0) target.closest?.("button")?.blur(); });
document.addEventListener("keydown", (event: any) => {
  if ([" ", "Enter"].includes(event.key) && event.target.closest?.("button, summary")) event.stopPropagation();
});

session.onCall(({ who }: Call) => { if (who === "person") render(); });
render();
