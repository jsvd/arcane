// Node 24. Prove the promises of the bank transfer with Z3, and check that the proof is about the code that runs.
// node scripts/prove-transfer.mjs                  fetches the pinned Z3 into target/ the first time (needs pip)
// node scripts/prove-transfer.mjs --timeout <ms>   the most time for one run of the solver, 20,000 by default
// node scripts/prove-transfer.mjs --write          after a deliberate rule change: write the theorem, the saved failures and the evidence
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { bank, bankWith } from "../demos/verified-transfer/bank.ts";
import { generousBank, handWrittenBank, mistakes, selfTransferBank } from "../demos/verified-transfer/broken.ts";
import { boundaries, inFormulas, inGame, smallBank } from "../demos/verified-transfer/cases.ts";
import { proveTransfer, theoremText } from "../demos/verified-transfer/prove.ts";
import { transferRule } from "../demos/verified-transfer/rule.ts";
import { createFailure, encodeFailure } from "../runtime/testing/failure.ts";
import { checkExample } from "../runtime/testing/random-play.ts";
import { reportText } from "../runtime/testing/report.ts";
import { proofs } from "./promises/checks.ts";
import { changedSince, hashesOf, sourcesOf } from "./promises/sources.mjs";

const Z3 = "5.5.0";
const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const demo = join(root, "demos/verified-transfer");
const { values: { write, timeout } } = parseArgs({ options: { write: { type: "boolean" }, timeout: { type: "string", default: "20000" } } });
const timeoutMs = Number(timeout);
if (!(timeoutMs > 0)) throw new Error(`--timeout must be a number of milliseconds, not ${timeout}`);

/** Run one part, print how long it took and return its result. */
function timed(name, part) {
  const started = performance.now();
  const result = part();
  console.log(`${`${((performance.now() - started) / 1000).toFixed(2)} s`.padStart(9)}  ${name}`);
  return result;
}

function run(command, args, options) {
  const { status, stdout, stderr, error } = spawnSync(command, args, { encoding: "utf8", ...options });
  if (error || status !== 0) throw new Error(`${command} ${args.join(" ")} failed: ${error?.message ?? stderr}`);
  return stdout;
}

function findZ3() {
  const folder = join(root, `target/z3-${Z3}`);
  const z3 = join(folder, "bin/z3");
  if (!existsSync(z3)) {
    // Under another name first, so that a download that was cut off is not taken for Z3.
    const partial = `${folder}.partial`;
    rmSync(partial, { recursive: true, force: true });
    timed(`install Z3 ${Z3} from PyPI`, () => run("python3", ["-m", "pip", "install", "--quiet", "--disable-pip-version-check",
      "--no-deps", "--only-binary", ":all:", "--require-hashes", "--target", partial, "-r", join(root, "scripts/z3-requirements.txt")]));
    renameSync(partial, folder);
  }
  const version = run(z3, ["--version"]);
  if (!version.startsWith(`Z3 version ${Z3} `)) throw new Error(`${z3} is "${version.trim()}", not Z3 ${Z3}. Delete it`);
  return z3;
}

const z3 = findZ3();
const solver = {
  name: "z3", version: Z3, timeoutMs,
  run(script) {
    const { stdout, error } = spawnSync(z3, ["-in"], { input: script, encoding: "utf8", timeout: timeoutMs, maxBuffer: 2 ** 28 });
    const timedOut = error?.code === "ETIMEDOUT";
    if (error && !timedOut) throw error;
    return { output: stdout ?? "", timedOut };
  },
};

const problems = [];
const expect = (ok, problem) => { if (!ok) problems.push(problem); };
const failedIds = ({ results }) => results.filter(({ verdict }) => verdict === "failed").map(({ property }) => property.id).sort();

const theorem = theoremText(transferRule());
const theoremFile = join(demo, "theorem.smt2");
if (write) writeFileSync(theoremFile, theorem);
expect(readFileSync(theoremFile, "utf8") === theorem, "theorem.smt2 is not what the rule says now. Read the difference, then use --write");

const report = timed("prove the rule for any balances and any number of accounts", () => proveTransfer(bank, solver));
for (const { property, verdict, reason } of report.results) expect(verdict === "proved", `${property.id} is ${verdict}: ${reason}`);

/** The formulas and the game must agree on every case, also about what throws. */
function compare(name, rule, cases) {
  const formulas = timed(`${cases.length} cases in the formulas: ${name}`, () => inFormulas(rule, cases, solver));
  const game = bankWith(rule);
  const at = cases.findIndex((one, i) => JSON.stringify(inGame(game, one)) !== JSON.stringify(formulas[i]));
  expect(at < 0, `${name}: the game and the formulas differ for ${JSON.stringify(cases[at])}`);
}

function checkTranslation() {
  compare("the edges of 32 bits", transferRule(), boundaries());
  compare("every transfer in a small bank", transferRule(3), smallBank(3));
  for (const [name, { rule, breaks }] of Object.entries(mistakes)) {
    // Balances up to 2 are enough to show every mistake. Up to 1, nobody can pay themselves.
    compare(name, rule(transferRule(2)), smallBank(2));
    for (const max of [2, undefined]) {
      const found = failedIds(proveTransfer(bankWith(rule(transferRule(max))), solver));
      expect(`${found}` === `${breaks}`, `${name}: the solver finds [${found}], expected [${breaks}]`);
    }
  }
  const replaced = proveTransfer(handWrittenBank, solver).results;
  expect(replaced.every(({ verdict }) => verdict === "unknown"), "something was proved about a hand-written run");
}

// Without a proof there is nothing to compare, and a short time limit would only repeat itself here.
const proved = problems.length === 0;
if (proved) {
  try {
    checkTranslation();
  } catch (error) {
    problems.push(`the comparison with the game did not finish: ${error.message}`);
  }
}

if (write && problems.length === 0) {
  const save = (file, game, name, id, found, note) => {
    const result = found.results.find(({ property }) => property.id === id);
    const failure = createFailure(game, result, { module: "demos/verified-transfer/broken.ts", export: name, note });
    writeFileSync(join(demo, "failures", file), encodeFailure(failure));
  };
  save("transfer-to-self.json", selfTransferBank, "selfTransferBank", "conserves-total", proveTransfer(selfTransferBank, solver),
    "Found by Z3 after the check for two accounts was deleted. The credit overwrites the debit");
  save("one-coin-too-many.json", generousBank, "generousBank", "conserves-total", proveTransfer(generousBank, solver),
    "Found by Z3 after the credit was raised by one");
  const accounts = { ann: 1, bob: 2 ** 31 - 1 };
  save("wrapped-balance.json", handWrittenBank, "handWrittenBank", "conserves-total",
    checkExample(handWrittenBank, { seed: 1, options: { accounts } }, [[{ type: "transfer", from: "ann", to: "bob", amount: 1 }]]),
    "The rule is proved, but this run is other code and wraps at 2^31. Found by trying boundary values, not by Z3");
}

// CI reads this file instead of running Z3. The hashes say which files the answers are about.
const { evidence, entry, inputs } = proofs["bank-transfer-proof"];
const files = [...sourcesOf(root, entry), ...inputs];
if (write && problems.length === 0) {
  writeFileSync(join(root, evidence), `${JSON.stringify({ inputs: hashesOf(root, files), report }, null, 2)}\n`);
}
if (problems.length === 0) {
  const stale = existsSync(join(root, evidence)) ? changedSince(root, JSON.parse(readFileSync(join(root, evidence), "utf8")).inputs, files) : [evidence];
  expect(stale.length === 0, `everything is proved, but ${evidence} is about other versions of ${stale.join(", ")}. Use --write`);
}

const ok = problems.length === 0;
// The report assumes that the game does what the formulas say. Do not print it once that is refuted.
if (ok || !proved) console.log(`\n${reportText(report)}`);
if (ok) {
  console.log(`\nok: the formulas agree with the game on every case tried, and all ${Object.keys(mistakes).length} mistakes are found`);
} else {
  console.log(`\nNOT OK${proved ? ". The solver accepts the rule, but nothing is proved about the game" : ""}:\n- ${problems.join("\n- ")}`);
  process.exitCode = 1;
}
