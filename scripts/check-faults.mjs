// Node 24. Break a copy of the engine on purpose and check that the tests notice for the right reason.
// node scripts/check-faults.mjs [fault name...]
//
// Each fault replaces one piece of source text in a temporary copy. A named test must then fail with
// a named message. Any other failure, such as a syntax error, does not count. The working tree is
// never edited. A fault whose text no longer matches exactly once is an error: update or replace it.
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative } from "node:path";
import { run } from "node:test";
import { fileURLToPath } from "node:url";

const CONTRACTS = "runtime/testing/contracts.test.ts";
const PLAY = "demos/roguelike/play-contract.test.ts";
const STATE = "runtime/state/*.test.ts";
const MIGRATION = "runtime/persistence/migration.test.ts";
const SIM = "runtime/sim/sim.test.ts";
const RECORDING = "runtime/sim/recording.test.ts";
const TICKER = "runtime/sim/ticker.test.ts";
const SIM_AGENT = "runtime/agent/sim.test.ts";
const EFFECTS = "demos/card-battler/effects.test.ts";
const BATTLER = "demos/card-battler/card-battler.test.ts";
const INVARIANTS = "runtime/sim/invariants.test.ts";
const RANDOM_PLAY = "runtime/testing/random-play.test.ts";
const REPORT = "runtime/testing/report.test.ts";

const faults = [
  {
    name: "dropped-observer",
    breaks: "Agent actions replace the state without dispatching, as before #57",
    file: "runtime/agent/protocol.ts",
    from: "result = store.dispatch([mutation]);",
    to: `store.replaceState(mutation.apply(store.getState() as S));
      result = { state: store.getState() as S, diff: { entries: [] }, effects: [], valid: true };`,
    caughtBy: [
      [CONTRACTS, "holds for agent actions, with both actions previewed before each one", /observers saw a different fight/],
      ["runtime/agent/commit.test.ts", "records one transaction and one notification for a hit", /\+ \[\]/],
    ],
  },
  {
    name: "single-observer",
    breaks: "Only the first matching observer hears about a change",
    file: "runtime/state/observe.ts",
    from: "{ path: entry.path, diff },\n            );",
    to: "{ path: entry.path, diff },\n            );\n            break;",
    caughtBy: [["runtime/agent/commit.test.ts",
      "matches a player dispatch in state, notifications, diff, history and component index", /units\.\*\.\*/]],
  },
  {
    name: "lost-rng",
    breaks: "Restoring a snapshot restarts the RNG from its seed, as before #12",
    file: "runtime/state/snapshot-codec.ts",
    from: "return createRng(state);",
    to: "return createRng(state.seed);",
    caughtBy: [
      [CONTRACTS, "holds when every turn is saved, loaded and resumed in a new store", /^turn 1: wrong next die/],
    ],
  },
  {
    name: "preview-spends-dice",
    breaks: "Previews run on the live state instead of a copy",
    file: "runtime/agent/protocol.ts",
    from: "cloneSnapshot(action.handler(cloneSnapshot(state), args))",
    to: "cloneSnapshot(action.handler(state, args))",
    caughtBy: [[CONTRACTS, "holds for agent actions, with both actions previewed before each one", /preview 1: wrong/]],
  },
  {
    name: "restore-through-json",
    breaks: "replaceState detaches its input with a JSON round trip, which drops the RNG handle",
    file: "runtime/state/store.ts",
    from: "state = newState;",
    to: "state = JSON.parse(JSON.stringify(newState));",
    caughtBy: [
      [CONTRACTS, "holds when every turn is saved, loaded and resumed in a new store", /rng\.int is not a function/],
      [CONTRACTS, "repeats after a rewind, with the component index back at the start", /rng\.int is not a function/],
    ],
    // The store and the RNG each still pass their own tests. Only using them together fails.
    missedBy: [STATE],
  },
  {
    name: "truncated-search",
    breaks: "A search stopped by its state limit reports a negative, as before #58",
    file: "runtime/testing/tas.ts",
    from: 'return { status: "incomplete", completeTicks: depth, ...summary() };',
    to: 'return { status: "not-within-ticks", ...summary() };',
    caughtBy: [
      [CONTRACTS, "never reports a win as out of reach when a limit cut the search short", /limit 1: reported a reachable win/],
      ["runtime/testing/search.test.ts", "reports the state limit instead of a negative when every state is distinct", /not-within-ticks/],
    ],
  },
  {
    name: "search-ignores-rng",
    breaks: "The search merges states that differ only in their RNG cursor",
    file: "runtime/testing/tas.ts",
    from: "encodeSnapshot({ state, rng })",
    to: "encodeSnapshot({ state })",
    caughtBy: [[CONTRACTS, "finds a shortest unhurt win that an agent can then play in the live store",
      /search missed a win that enumeration found/]],
  },
  {
    name: "leaky-rejection",
    breaks: "Update callbacks edit committed state, as before #11",
    file: "runtime/state/transaction.ts",
    from: "fn(copyDraft(current))",
    to: "fn(current)",
    caughtBy: [["runtime/state/isolation.test.ts",
      "keeps gold, history, and observers unchanged when a dispatch is rejected", /5 !== 10/]],
  },
  {
    name: "unstamped-save",
    breaks: "A migrated save keeps an old version number, so the next load migrates it again",
    file: "runtime/persistence/save.ts",
    from: "slot, timestamp: Date.now(), version,",
    to: "slot, timestamp: Date.now(), version: oldest,",
    caughtBy: [[MIGRATION, "removes the old weapon bonus once, however often the save is loaded and written back",
      /load failed: migration-failed/]],
  },
  {
    name: "overwritten-original",
    breaks: "Saving replaces data that could not be loaded, as before #15",
    file: "runtime/persistence/save.ts",
    from: 'if (!current.ok && current.reason !== "not-found") {',
    to: "if (false) {",
    caughtBy: [[MIGRATION, "diagnoses a newer version of the game and keeps the original", /slot-unreadable/]],
  },
  {
    name: "short-path-search",
    breaks: "findPath gives up after 100 tiles and says there is no path",
    file: "runtime/pathfinding/astar.ts",
    from: "options?.maxIterations ?? Infinity",
    to: "options?.maxIterations ?? 100",
    caughtBy: [[PLAY, "finds the stairs of a generated dungeon at the flood-fill distance", /findPath missed a route of \d+ steps/]],
  },
  {
    name: "stacked-spawns",
    breaks: "Enemies can spawn on a taken tile, as before #21",
    file: "demos/roguelike/roguelike.ts",
    from: " && !taken.some(p => p.x === x && p.y === y)",
    to: "",
    caughtBy: [["demos/roguelike/roguelike.test.ts", /seed/, /shares \(\d+,\d+\) with enemy_\d+/]],
  },
  {
    name: "stacked-moves",
    breaks: "Enemies can walk onto each other",
    file: "demos/roguelike/roguelike.ts",
    from: "if (!blocked) {",
    to: "if (true) {",
    caughtBy: [[PLAY, "keeps living units apart while the hero fights along the flood-fill route", /enemy_\d+ and enemy_\d+ share/]],
  },
  {
    name: "registration-order",
    breaks: "Undeclared order follows the lists instead of the IDs",
    file: "runtime/sim/game.ts",
    from: "[...byId.values()].sort((a, b) => (a.id < b.id ? -1 : 1))",
    to: "[...byId.values()]",
    caughtBy: [
      [SIM, "runs systems after the actions, in declared order for any registration order", /burn/],
      [EFFECTS, "saves a player only if defeat is declared to come later", /null/],
    ],
  },
  {
    name: "frozen-dice",
    breaks: "A step keeps the random cursor of the world it was given",
    file: "runtime/sim/step.ts",
    from: "rng: rng.snapshot()",
    to: "rng: world.rng",
    caughtBy: [
      [SIM, "continues one random stream from step to step", /./],
      // Keys, agents and headless steps still agree with each other. Only the written-out draws notice.
      [SIM_AGENT, "resolves key presses, agent calls and headless steps the same, illegal actions included", /equipped/],
    ],
  },
  {
    name: "refusal-costs-a-turn",
    breaks: "Systems run after a refused action in a turn-based game",
    file: "runtime/sim/step.ts",
    from: "if (game.turnBased && rejected.length === actions.length)",
    to: "if (false)",
    caughtBy: [
      [SIM, "passes time on every step, but only for an applied action when the game is turn based", /true/],
      ["demos/roguelike/encounter.test.ts", "spends no turn on a wall or after the end, and says why", /./],
      ["demos/roguelike/encounter.test.ts", "hold in random play", /FAILED: engine.rejection-is-atomic/],
    ],
  },
  {
    name: "editable-state",
    breaks: "Rules can edit the state they are given",
    file: "runtime/sim/values.ts",
    from: "  Object.freeze(value);\n",
    to: "",
    caughtBy: [[SIM, "explains a rule that edits its input, returns nothing or returns bad state", /did not fail/]],
  },
  {
    name: "late-reactions",
    breaks: "Reactions wait until every action has run",
    file: "runtime/sim/step.ts",
    from: "for (; handled < events.length; handled++)",
    to: "for (; !(\"action\" in by) && handled < events.length; handled++)",
    caughtBy: [[SIM, "finish before the next action and before the systems", /saw/]],
  },
  {
    name: "refusal-spends-dice",
    breaks: "A refused action moves the random cursor",
    file: "runtime/sim/step.ts",
    from: "rejected.push({ index, action, reason });",
    to: "rng.float(); rejected.push({ index, action, reason });",
    caughtBy: [
      [SIM, "rejects an illegal action without a draw and runs the others", /./],
      // Only a real-time game keeps the world of a step in which every action was refused.
      [RANDOM_PLAY, "shortens to the ticks and the one action that matter", /failed/],
    ],
  },
  {
    name: "unchecked-live-step",
    breaks: "Steps of a checked game skip its invariants",
    file: "runtime/sim/step.ts",
    from: "game.check?.(game, world, actions, result);",
    to: "",
    caughtBy: [
      [INVARIANTS, "throws on the step that breaks an invariant and names it with its revision", /none/],
      [RANDOM_PLAY, "reports the same thing as a live step on the same actions", /./],
    ],
  },
  {
    name: "vacuous-pass",
    breaks: "A property that never applied counts as passed",
    file: "runtime/testing/report.ts",
    from: "if (!(applicable > 0)) {",
    to: "if (false) {",
    caughtBy: [
      [RANDOM_PLAY, "does not let a vacuous invariant pass", /passed-within-bounds/],
      [REPORT, "never treat zero applicable cases as good news, not even in a proof", /passed-within-bounds/],
    ],
  },
  {
    name: "unfinished-pass",
    breaks: "A check that timed out or met something unsupported counts as passed",
    file: "runtime/testing/report.ts",
    from: "if (stopped) return",
    to: "if (false) return",
    caughtBy: [
      [RANDOM_PLAY, "does not pass a game with an argument it cannot generate", /passed-within-bounds/],
      [REPORT, "never treat a timeout, an unsupported construct, an error or a solver's unknown as good news", /passed-within-bounds/],
    ],
  },
  {
    name: "tested-is-proved",
    breaks: "A test that passed is reported as a proof",
    file: "runtime/testing/report.ts",
    from: 'method === "proof" ? "proved" : "passed-within-bounds"',
    to: '"proved"',
    caughtBy: [
      [REPORT, "say proved only for a finished proof", /proved/],
      [RANDOM_PLAY, "records what was checked, with what, and how far", /proved/],
    ],
  },
  {
    name: "shrunk-to-another-error",
    breaks: "A shortened game may fail with a different error than the one found",
    file: "runtime/testing/random-play.ts",
    from: "(check.id === _STEPS_COMPLETE && failure.reason !== reason)",
    to: "false",
    caughtBy: [[RANDOM_PLAY, "reports a rule that throws, keeps the two errors apart, and passes nothing else", /the key broke/]],
  },
  {
    name: "duplicated-card",
    breaks: "A played card also stays in the hand",
    file: "demos/card-battler/card-battler.ts",
    from: "player.hand.filter((held) => held !== card)",
    to: "player.hand",
    caughtBy: [[BATTLER, "hold in random play, with every action used", /FAILED: cards-stay-put .*Player [12] has cards/]],
  },
  {
    name: "repeated-press",
    breaks: "A key press is given to every tick of a slow frame",
    file: "runtime/sim/ticker.ts",
    from: "        queued = [];\n",
    to: "",
    caughtBy: [[TICKER, "gives a queued action to exactly one tick", /jump/]],
  },
  {
    name: "endless-catch-up",
    breaks: "Time that was not run after a stall is kept as a debt",
    file: "runtime/sim/ticker.ts",
    from: "      due %= 1;\n",
    to: "",
    caughtBy: [[TICKER, "limits the ticks of one frame and drops the time it did not run", /3/]],
  },
  {
    name: "unhashed-cursor",
    breaks: "The hash of a world leaves out the random cursor",
    file: "runtime/sim/compare.ts",
    from: "hash({ state, rng, tick })",
    to: "hash({ state, tick })",
    caughtBy: [[RECORDING, "finds the first field that differs and gives different hashes", /./]],
  },
  {
    name: "wrong-rules-replayed",
    breaks: "A recording is played with whatever revision the game has",
    file: "runtime/sim/recording.ts",
    from: "if (recording.revision !== game.revision)",
    to: "if (false)",
    caughtBy: [[RECORDING, "another game, revision or rate, and says which", /did not fail/]],
  },
  {
    name: "refusal-overlooked",
    breaks: "A replay goes on when a recorded action is refused",
    file: "runtime/sim/recording.ts",
    from: "if (result.rejected.length > 0)",
    to: "if (false)",
    caughtBy: [[RECORDING, "an action that the rules now refuse, even without hashes", /./]],
  },
  {
    name: "mixed-branches",
    breaks: "Going back to a world keeps the ticks of the branch that was left",
    file: "runtime/sim/recording.ts",
    from: "    latest = tick;\n",
    to: "",
    caughtBy: [
      [RECORDING, "keeps branches apart when it goes back, also to one that was left", /find/],
      [RECORDING, "records what a game commits, from keys and from an agent, and starts over on a rewind", /find/],
    ],
  },
  {
    name: "rules-read-devices",
    breaks: "Rules can read the clock, input and native physics",
    file: "runtime/sim/rule-scope.ts",
    from: "if (_ruleScope.active)",
    to: "if (false)",
    caughtBy: [
      [RECORDING, "native physics is refused, with what to do instead", /did not fail/],
      [RECORDING, "so are the clock, input, camera, window size and GPU resources", /did not fail/],
    ],
  },
];

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const copy = mkdtempSync(join(tmpdir(), "arcane-faults-"));
process.on("exit", () => rmSync(copy, { recursive: true, force: true }));
for (const dir of ["runtime", "demos/roguelike", "demos/card-battler"]) cpSync(join(root, dir), join(copy, dir), { recursive: true });

/** Run test files in the copy. Returns the number of passing tests and each failure with its reason. */
async function runTests(files) {
  const failures = [];
  let passed = 0;
  const globPatterns = [...new Set(files)];
  for await (const { type, data } of run({ cwd: copy, globPatterns, concurrency: true })) {
    if (data?.details?.type === "suite") continue;
    if (type === "test:pass") passed++;
    if (type === "test:fail") {
      const { error } = data.details;
      // Failed tests wrap the assertion. A file that cannot load has its own name and no assertion.
      failures.push({ file: relative(copy, data.file ?? ""), test: data.name, reason: String(error.cause?.message ?? error.message) });
    }
  }
  return { passed, failures };
}

const is = (expected, actual) => expected instanceof RegExp ? expected.test(actual) : expected === actual;
const show = ({ file, test, reason }) => `${file} > ${test}: ${reason.split("\n").slice(0, 3).join(" ")}`;

/** Describe everything that went wrong with one fault. An empty list means it was caught as expected. */
async function check({ file, from, to, caughtBy, missedBy = [] }) {
  const path = join(copy, file);
  const source = readFileSync(path, "utf8");
  const matches = source.split(from).length - 1;
  if (matches !== 1) return [`its text occurs ${matches} times in ${file}, expected once: ${from}`];
  writeFileSync(path, source.replace(from, () => to));
  try {
    const problems = [];
    const { failures } = await runTests(caughtBy.map(([testFile]) => testFile));
    for (const [testFile, test, reason] of caughtBy) {
      if (failures.some((f) => f.file === testFile && is(test, f.test) && reason.test(f.reason))) continue;
      problems.push(`not caught by ${testFile} > ${test} with ${reason}`,
        ...failures.map((f) => `  failed instead: ${show(f)}`));
    }
    if (missedBy.length) {
      const own = await runTests(missedBy);
      if (!own.passed) problems.push(`no tests ran for ${missedBy}`);
      problems.push(...own.failures.map((f) => `no longer only visible across subsystems: ${show(f)}`));
    }
    return problems;
  } finally {
    writeFileSync(path, source);
  }
}

const names = process.argv.slice(2);
const unknown = names.filter((name) => !faults.some((fault) => fault.name === name));
if (unknown.length) throw new Error(`Unknown fault: ${unknown}. Known: ${faults.map((f) => f.name).join(", ")}`);
const selected = faults.filter(({ name }) => !names.length || names.includes(name));

const started = performance.now();
const seconds = () => ((performance.now() - started) / 1000).toFixed(1);

// Without a clean control, a failure below would say nothing about the fault.
const control = await runTests(selected.flatMap((f) => [...f.caughtBy.map(([file]) => file), ...(f.missedBy ?? [])]));
if (control.failures.length || !control.passed) {
  console.log(`FAIL  control: ${control.passed} tests pass without a fault`);
  for (const failure of control.failures) console.log(`      ${show(failure)}`);
  process.exit(1);
}
console.log(`ok    control: ${control.passed} tests pass without a fault`);

let bad = 0;
for (const fault of selected) {
  const problems = await check(fault);
  if (problems.length) bad++;
  console.log(`${problems.length ? "FAIL " : "caught"} ${fault.name}: ${fault.breaks}`);
  for (const problem of problems) console.log(`      ${problem}`);
}
console.log(`\n${selected.length - bad} of ${selected.length} faults caught for the expected reason, ${seconds()} s`);
process.exitCode = bad ? 1 : 0;
