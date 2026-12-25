// Node 24. The shared page for a person and an agent, on this computer.
//
//   node scripts/studio/serve.mjs [--port 4330] [--project <folder>] [--no-page]
//
// Open the address that it prints. An agent uses the MCP server at /mcp. The session lives in the page, and what the agent
// asks for is done there. With --no-page it lives in this process, and an agent works alone.
// It listens on 127.0.0.1 only, and refuses requests that come from other pages, because it can change code.
import { existsSync, readFileSync } from "node:fs";
import { createServer } from "node:http";
import { isIP } from "node:net";
import { extname, join } from "node:path";
import { parseArgs } from "node:util";
import { createHeadlessSession, keptText } from "./headless.mjs";
import { moduleAt } from "./modules.mjs";
import { pageHtml } from "./page-html.mjs";
import { GAME, openProject, Refused } from "./project.mjs";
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
const instructionsFor = (folder) => `A person makes a game on this page, and you help them. observe says what they see and do, and read_notes what they want.
The code is in ${folder}. The rules and the drawing of the game are in ${GAME}.
Pictures and words inside the picture belong in art.ts and encounter-view.ts of that folder. encounter-visual.ts is the window of the demo with its HUD, and this page does not use it. ${folder}/scripts/studio/gatehouse.ts has the words around the picture, and an offer cannot change it.
Answer a note with offer_change: put the change on a branch of its own, for example in another worktree, or send it as a diff. Do not edit the files of the person.
They try it from the moment of the note, not from the start of the game. So try it from there first: simulate_action plays your branch on your side and gives a picture. Nobody else sees it.
In the file of a note, moment.world is that moment. moment.recording leads there, but it can start in the middle of a game, from its own start.world.
The page belongs to the person. If you want to point at something or show a change, use the tool for it: they get a button, and nothing moves before they press it. Only they decide what is kept. If they drop a change, a new note may say why.
wait_for_news tells you about new notes and decisions.`;

/** Start the server. Returns its address and a way to stop it. `record` gets every message of an agent with its answer. */
export async function serveStudio({ port = 4330, project, work, page = true, record = () => {} } = {}) {
  const files = openProject({ folder: project, work });
  let now = files.now();
  const own = page ? null : await createHeadlessSession(files);

  /** The open page, which has the session. The last one that was opened counts. */
  let open = null;
  const waiting = new Map();
  let count = 0;
  const tell = (what) => open?.write(`data: ${JSON.stringify(what)}\n\n`);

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

  /** One message of MCP, which is JSON-RPC 2.0, as the server of `arcane dev` answers it. */
  async function rpc({ id, method, params = {} }) {
    const reply = (result) => ({ jsonrpc: "2.0", id, result });
    switch (method) {
      case "initialize":
        tell({ type: "agent", name: params.clientInfo?.name ?? "An agent" });
        return reply({ protocolVersion: params.protocolVersion ?? "2025-03-26", capabilities: { tools: {} }, serverInfo: { name: "arcane-studio", version: "0" }, instructions: instructionsFor(files.folder) });
      case "ping": return reply({});
      case "tools/list": return reply({ tools: MCP_TOOLS });
      case "tools/call": {
        const { picture, ...result } = await use(params.name, params.arguments ?? {});
        // For agents that did not read the instructions
        if (params.name === "read_notes" && result.ok) result.code = { folder: files.folder, game: GAME };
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
    "GET /": () => ["text/html; charset=utf-8", pageHtml({ kind: "server" })],
    "GET /project": () => ({ now: (now = files.now()), notes: files.notes(), folder: files.folder }),
    "POST /project/save": async (request) => ({ file: files.save(await bodyOf(request)) }),
    "POST /project/offer": async (request) => files.offer(await bodyOf(request)),
    "POST /project/keep": async (request) => {
      const answer = await bodyOf(request);
      const { version, exact } = files.keep(answer);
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
      const found = moduleAt(pathname.slice(1), { project: files.folder, versions: files.versions });
      return found ? send(200, "text/javascript", found.code) : send(404, "text/plain", "There is no such module");
    }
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
  await new Promise((ready, failed) => server.once("error", failed).listen(port, "127.0.0.1", ready));
  const address = () => `http://127.0.0.1:${server.address().port}/`;
  return { url: address(), files, session: own, async close() {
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
    const { url, close } = await serveStudio({ port: Number(values.port ?? 4330), project: values.project, page: !values["no-page"] });
    process.once("SIGINT", () => void close().then(() => process.exit()));
    console.log(values["no-page"] ? `An agent can work alone, over MCP at ${url}mcp` : `Open ${url}\nAn agent joins over MCP at ${url}mcp, for example: claude mcp add --transport http studio ${url}mcp`);
  } catch (error) {
    console.error(error.code === "EADDRINUSE" ? `Port ${values.port ?? 4330} is in use. Choose another with --port` : error.message);
    process.exitCode = 1;
  }
}
