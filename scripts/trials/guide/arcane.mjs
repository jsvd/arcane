// Stands in for `arcane` in a trial. It passes calls on, and writes each into a log that the project does not see.
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { appendFileSync, copyFileSync, existsSync, readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";

const [binary, run, ...args] = process.argv.slice(2);
const project = join(import.meta.dirname, "..", run);
const logs = join(import.meta.dirname, "../.logs");
const hash = (text) => createHash("sha256").update(text).digest("hex").slice(0, 12);

const source = readdirSync(join(project, "src"), { recursive: true }).filter((file) => file.endsWith(".ts")).sort()
  .map((file) => `${file}\n${readFileSync(join(project, "src", file), "utf8")}`).join("\n");
const prediction = join(project, "prediction.json");
const predicted = existsSync(prediction) ? hash(readFileSync(prediction)) : null;
if (predicted) copyFileSync(prediction, join(logs, `${run}-prediction-${predicted}.json`));

// Commands that this arm does not have
const missing = run.startsWith("a-") ? [] : run.startsWith("b-") ? ["understand", "explain", "impact"] : ["understand", "explain", "impact", "call"];
const refused = missing.includes(args[0]) ? args[0] : args[0] === "call" ? args.slice(2).find((arg) => missing.includes(arg)) : undefined;
const started = Date.now();
let status = 2, stdout = "", stderr = "";
if (refused) stderr = `error: unrecognized subcommand '${refused}'\n\nFor more information, try '--help'.\n`;
else {
  ({ status, stdout, stderr } = spawnSync(binary, args, { cwd: process.cwd(), encoding: "utf8", maxBuffer: 1 << 28 }));
  if (missing.length > 0 && /^(--help|-h|help)$/.test(args[0] ?? "--help")) {
    stdout = stdout.split("\n").filter((line) => !missing.some((name) => line.startsWith(`  ${name} `))).join("\n");
  }
}
appendFileSync(join(logs, `${run}.jsonl`), `${JSON.stringify({
  at: new Date(started).toISOString(), ms: Date.now() - started, args, status, refused: refused !== undefined,
  bytes: stdout.length + stderr.length, source: hash(source), predicted,
  failed: args[0] === "test" ? /(\d+) failed/.exec(stdout)?.[1] : undefined,
})}\n`);
process.stdout.write(stdout);
process.stderr.write(stderr);
process.exitCode = status ?? 1;
