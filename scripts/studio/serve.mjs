// Node 24. The shared page for a person and an agent, on this computer.
//
//   node <arcane>/scripts/studio/serve.mjs [--port 4330] [--project <folder>] [--no-page]
//
// In the folder of a game it opens that game, as `arcane studio` does. Elsewhere it opens the gatehouse, a demo of Arcane.
// Open the address that it prints. An agent uses the MCP server at /mcp. The session lives in the page, and what the agent
// asks for is done there. With --no-page it lives in this process, and an agent works alone.
// It listens on 127.0.0.1 only, and refuses requests that come from other pages, because it can change code.
import { existsSync, globSync, readFileSync, watch, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { isIP } from "node:net";
import { extname, join, relative, sep } from "node:path";
import { parseArgs } from "node:util";
import { createHeadlessSession, keptText } from "./headless.mjs";
import { moduleAt } from "./modules.mjs";
import { pageHtml } from "./page-html.mjs";
import { folderFrom, openProject, quoted, Refused } from "./project.mjs";
import { MCP_TOOLS } from "./tools.ts";

/** As in core/src/agent/local_http.rs. A page whose domain was pointed at 127.0.0.1 still sends that domain as Host. */
export function refusal({ host, origin, "sec-fetch-site": site }) {
  if (!isLoopback(host ?? "")) return "Host is not this machine";
  // Stricter than the inspector, because this server writes files: another local page is another origin
  if (origin !== undefined && origin !== `http://${host}`) return "Origin is not this page";
  if (site !== undefined && !["same-origin", "none"].includes(site)) return "The request comes from another page";
  return null;
}
function isLoopback(authority) {
  const name = authority.replace(/:\d+$/, "").replace(/^\[(.*)\]$/, "$1");
  return name.toLowerCase() === "localhost" || name === "::1" || (isIP(name) === 4 && name.startsWith("127."));
}

const MAX_BODY = 16 << 20;
async function bodyOf(request) {
  const chunks = [];
  let size = 0;
  for await (const chunk of request) {
    if ((size += chunk.length) > MAX_BODY) throw new Refused("The request is too large");
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString() || "{}");
}

/** What an agent has to know before its first call. MCP has a place for it. */
const instructionsFor = ({ folder, game, hint }) => `A person plays and makes a game on this page, and you help them. Their notes say what they want.
1. read_notes lists the notes. Each one has the thing or place that they pointed at, its state then, and what changed it last. With the number of one, you also get its picture, with a ring around that place. "open" waits for your answer, and so does "dropped" once they said why.
2. Make the change on the side, never in the files of the person, which are in ${folder}, with the game in ${game}. The answer of read_notes has a command that makes a copy for you, with their latest edits, on a branch. Read AGENTS.md and HANDOFF.md there if they exist. Change the code and its tests there, run them, and commit on that branch.
3. simulate_action plays your branch from the moment of the note, on your side only, and gives a picture. Look at it, because the person tries the change from that moment, not from the start of the game.
4. offer_change shows them the change. They try old and new, and only they decide what is kept. A kept change is in their files, not committed. Leave the commit to them.
5. wait_for_news says what they decide, and when there is a new note. Call it again and again while they play. After it says that a change was dropped, wait again for the reason before you offer another one. When a change is decided, remove your copy. After ten minutes without news, tell them in the chat that you stop.
The page belongs to the person. If you want to point at something or show a turn, use the tool for it: they get a button, and nothing moves before they press it. observe says what they see and did last.
${hint}
In the file of a note, moment.world is that moment. moment.recording leads there, but it can start in the middle of a game, from its own start.world.`;
/** What a person gives to an agent, so that it finds this page. */
const PROMPT = "Help me with my game on the shared page. Read my notes with the studio tools, answer them, and wait for more.";
/** Files that a game may load while it plays. */
const ASSETS = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp", wav: "audio/wav", ogg: "audio/ogg", mp3: "audio/mpeg", json: "application/json", txt: "text/plain", csv: "text/plain", fnt: "text/plain", wgsl: "text/plain" };
const typeOf = (file) => ASSETS[extname(file).slice(1).toLowerCase()];

/**
 * Start the server. Returns its address and a way to stop it. `port`: one, or several to try in this order. `record` gets
 * every message of an agent with its answer.
 */
export async function serveStudio({ port = 4330, project, work, page = true, record = () => {} } = {}) {
  const files = openProject({ folder: project, work });
  let now = files.now();
  /** Why the files cannot be played as they are now. */
  let broken = null;
  const own = page ? null : await createHeadlessSession(files);

  /** The open page, which has the session. The last one that was opened counts. */
  let open = null;
  const waiting = new Map();
  let count = 0;
  const tell = (what) => open?.write(`data: ${JSON.stringify(what)}\n\n`);
  /** The agent that was heard last, for the person: whether it waits for them, and since when it is quiet. */
  const agent = { name: null, waits: 0, at: 0 };
  const heard = (change = {}) => tell({ type: "agent", ...Object.assign(agent, { at: Date.now() }, change) });

  /** Whoever edits the files meanwhile, the person plays on with what is in them. */
  let later = null;
  const watcher = page && watch(join(files.folder, files.game), { recursive: true }, () => {
    clearTimeout(later);
    later = setTimeout(() => {
      try {
        const version = files.now();
        const isNews = version.id !== now.id || broken !== null;
        [now, broken] = [version, null];
        if (isNews) tell({ type: "files", version });
      } catch (error) {
        broken = error.message;
        tell({ type: "files", error: broken });
      }
    }, 300);
  });

  function use(name, args) {
    if (own) return own.call(name, args, "agent");
    if (!open) return { ok: false, code: "no-page", error: `No page is open. Ask the person to open ${address()}, or start the server with --no-page to work alone` };
    const id = ++count;
    return new Promise((done) => {
      const timer = setTimeout(() => finish({ ok: false, code: "timeout", error: "The page did not answer in 60 s. It may be in the background" }), 60_000);
      const finish = (reply) => { clearTimeout(timer); waiting.delete(id); done(reply); };
      waiting.set(id, finish);
      tell({ type: "call", id, name, args });
    });
  }

  /** Where the agent can work on the note that it asked for, or on the newest that waits. Null: none does. */
  function copyFor({ notes, ...one }) {
    const waiting = (notes ?? [one]).findLast(({ status }) => ["open", "dropped"].includes(status));
    return waiting ? { ...files.copyFor(waiting.note), hint: "Run `make` in a shell, work in `folder`, and commit on `branch`. Run `remove` when the person has decided" } : null;
  }

  /** The picture of the note that an agent reads, with a ring around what the person pointed at. */
  function pictureOf({ name, arguments: { note } = {} }) {
    const file = join(files.notesFolder, `note-${note}.png`);
    return name === "read_notes" && Number.isInteger(note) && existsSync(file) ? `data:image/png;base64,${readFileSync(file, "base64")}` : null;
  }

  /** One message of MCP, which is JSON-RPC 2.0, as the server of `arcane dev` answers it. */
  async function rpc({ id, method, params = {} }) {
    const reply = (result) => ({ jsonrpc: "2.0", id, result });
    switch (method) {
      case "initialize":
        heard({ name: params.clientInfo?.name ?? "An agent" });
        return reply({ protocolVersion: params.protocolVersion ?? "2025-03-26", capabilities: { tools: {} }, serverInfo: { name: "arcane-studio", version: "0" }, instructions: instructionsFor(files) });
      case "ping": return reply({});
      case "tools/list": return reply({ tools: MCP_TOOLS });
      case "tools/call": {
        const isWaiting = params.name === "wait_for_news";
        heard({ name: agent.name ?? "An agent", waits: agent.waits + Number(isWaiting) });
        const { picture = pictureOf(params), ...result } = await use(params.name, params.arguments ?? {});
        heard({ waits: agent.waits - Number(isWaiting) });
        if (params.name === "read_notes" && result.ok) result.copy = copyFor(result);
        return reply({
          content: [{ type: "text", text: JSON.stringify(result) }, ...(picture ? [{ type: "image", data: picture.split(",")[1], mimeType: "image/png" }] : [])],
          isError: !result.ok,
        });
      }
    }
    if (id === undefined) return null; // A notification
    return { jsonrpc: "2.0", id, error: { code: -32601, message: `Unknown method "${method}"` } };
  }

  const routes = {
    "GET /": () => ["text/html; charset=utf-8", pageHtml({ kind: "server", texts: files.isOwn ? textsOf() : [] })],
    "GET /project": () => {
      // Code that does not load is no reason for a page without a game
      try {
        [now, broken] = [files.now(), null];
      } catch (error) {
        broken = error.message;
      }
      return { now, broken, notes: files.notes(), folder: files.folder, isOwn: files.isOwn, agent, join: joinWith };
    },
    "POST /project/save": async (request) => ({ file: files.save(await bodyOf(request)) }),
    "POST /project/offer": async (request) => files.offer(await bodyOf(request)),
    "POST /project/keep": async (request) => {
      const answer = await bodyOf(request);
      const { version, exact } = files.keep(answer);
      now = version;
      return { version, where: keptText(answer, exact) };
    },
    "POST /answer": async (request) => {
      const { id, reply } = await bodyOf(request);
      waiting.get(id)?.(reply);
      return {};
    },
    "POST /mcp": async (request) => {
      let message;
      try {
        message = await bodyOf(request);
      } catch {
        return { jsonrpc: "2.0", id: null, error: { code: -32700, message: "The message is not JSON" } };
      }
      const at = Date.now();
      const answer = await rpc(message);
      record({ at, ms: Date.now() - at, message, answer });
      return answer;
    },
  };

  /** Texts that the game can read. It cannot wait for them, so the page fetches them first. */
  const assets = join(files.folder, files.game);
  const textsOf = () => globSync("**/*.{json,txt,csv,fnt,wgsl}", { cwd: assets }).map((path) => path.split(sep).join("/")).sort();
  /** An image, sound or text of the game: from its folder, or from a version that brings one along. */
  function assetAt(address) {
    let path = "";
    try {
      path = decodeURIComponent(address);
    } catch { /* Not a name of anything */ }
    if (!files.isOwn || !typeOf(path) || path.split("/").some((name) => name === "" || name.startsWith("."))) return null;
    const places = [assets, ...globSync("*", { cwd: files.versions }).map((id) => join(files.versions, id, files.game))];
    return places.map((folder) => join(folder, path)).find((file) => existsSync(file)) ?? null;
  }

  const server = createServer(async (request, response) => {
    const send = (status, type, body) => response.writeHead(status, { "content-type": type, "cache-control": "no-store", "x-content-type-options": "nosniff" }).end(body);
    const why = refusal(request.headers);
    if (why) return send(403, "text/plain", why);
    const { pathname } = new URL(request.url, "http://127.0.0.1");
    if (request.method === "GET" && pathname === "/events") {
      open?.end();
      open = response;
      response.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-store" }).write(": here\n\n");
      request.on("close", () => {
        if (open !== response) return;
        open = null;
        for (const finish of [...waiting.values()]) finish({ ok: false, code: "no-page", error: "The page was closed" });
      });
      return;
    }
    if (request.method === "GET" && pathname.startsWith("/code/")) {
      const found = moduleAt(pathname.slice(1), { project: files.engine, versions: files.versions });
      return found ? send(200, "text/javascript", found.code) : send(404, "text/plain", "There is no such module");
    }
    const asset = request.method === "GET" && pathname.startsWith("/files/") ? assetAt(pathname.slice("/files/".length)) : null;
    if (asset) return send(200, typeOf(asset), readFileSync(asset));
    const picture = /^\/notes\/(note-\d+\.png)$/.exec(pathname)?.[1];
    if (request.method === "GET" && picture && existsSync(join(files.notesFolder, picture))) return send(200, "image/png", readFileSync(join(files.notesFolder, picture)));
    if (pathname === "/mcp" && request.method !== "POST") return send(405, "text/plain", "This server only answers. Send messages with POST");
    const route = routes[`${request.method} ${pathname}`];
    if (!route) return send(404, "text/plain", `There is no ${request.method} ${pathname}${extname(pathname)}`);
    try {
      const result = await route(request);
      if (Array.isArray(result)) send(200, ...result);
      else if (result === null) response.writeHead(202).end();
      else send(200, "application/json", JSON.stringify(result));
    } catch (error) {
      send(error instanceof Refused ? 422 : 500, "application/json", JSON.stringify({ error: error.message }));
    }
  });
  const ports = [port].flat();
  for (const one of ports) {
    const problem = await new Promise((done) => server.once("error", done).listen(one, "127.0.0.1", () => done(null)));
    if (!problem) break;
    if (problem.code === "EADDRINUSE" && one !== ports.at(-1)) continue;
    watcher?.close?.();
    throw problem.code === "EADDRINUSE" ? new Refused(`Port ${one} is in use. Choose another with --port`) : problem;
  }
  const address = () => `http://127.0.0.1:${server.address().port}/`;
  const settings = join(files.work, "mcp.json");
  writeFileSync(settings, `${JSON.stringify({ mcpServers: { studio: { type: "http", url: `${address()}mcp` } } }, null, 2)}\n`);
  const joinWith = { url: `${address()}mcp`, command: `cd ${quoted(files.folder)} && claude "${PROMPT}" --mcp-config ${quoted(relative(files.folder, settings).replaceAll("\\", "/"))}` };
  return { url: address(), files, session: own, join: joinWith, async close() {
      clearTimeout(later);
      watcher?.close?.();
      for (const finish of [...waiting.values()]) finish({ ok: false, code: "closed", error: "The studio was closed. Nothing more will come" });
      await new Promise((sent) => setTimeout(sent, 50));
      open?.end();
      const closed = new Promise((done) => server.close(done));
      server.closeAllConnections();
      await closed;
    },
  };
}

if (import.meta.main) {
  const { values } = parseArgs({ options: { port: { type: "string" }, project: { type: "string" }, "no-page": { type: "boolean" } } });
  try {
    // Several games can be open. Only a port that somebody asked for has to be that one
    const port = values.port ? Number(values.port) : Array.from({ length: 10 }, (_, i) => 4330 + i);
    const { url, join: { command }, close } = await serveStudio({ port, project: values.project ?? folderFrom(process.cwd()), page: !values["no-page"] });
    process.once("SIGINT", () => void close().then(() => process.exit()));
    console.log(`${values["no-page"] ? "An agent can work alone, without a page." : `Open ${url} in a browser with WebGPU, such as Chrome.`}\n\nLet an agent join, in another terminal:\n\n  ${command}\n\nOther agents use the MCP server at ${url}mcp. Ctrl+C ends the page, and your notes stay.`);
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
