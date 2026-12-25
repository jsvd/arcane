// Node 24. Break a copy of the engine on purpose and check that the tests notice for the right reason.
// node scripts/check-faults.mjs [fault name...]
// node scripts/check-faults.mjs --list     print the faults as JSON and run nothing
//
// Each fault replaces one piece of source text in a temporary copy. A named test must then fail with
// a named message. Any other failure, such as a syntax error, does not count. The working tree is
// never edited. A fault whose text no longer matches exactly once is an error: update or replace it.
import { cpSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative } from "node:path";
import { run } from "node:test";
import { fileURLToPath } from "node:url";

const CONTRACTS = "runtime/testing/contracts.test.ts";
const PLAY = "demos/roguelike/play-contract.test.ts";
const MIGRATION = "runtime/persistence/migration.test.ts";
const SIM = "runtime/sim/sim.test.ts";
const RECORDING = "runtime/sim/recording.test.ts";
const RETENTION = "runtime/sim/retention.test.ts";
const SEEK = "runtime/sim/seek.test.ts";
const MANIFEST = "runtime/sim/manifest.test.ts";
const TICKER = "runtime/sim/ticker.test.ts";
const SIM_AGENT = "runtime/agent/sim.test.ts";
const REQUESTS = "runtime/agent/request.test.ts";
const QUESTIONS = "runtime/agent/ask.test.ts";
const HOST = "runtime/host/host.test.ts";
const CAMERA_STOP = "demos/isometric-dungeon/camera-stop.test.ts";
const EFFECTS = "demos/card-battler/effects.test.ts";
const BATTLER = "demos/card-battler/card-battler.test.ts";
const INVARIANTS = "runtime/sim/invariants.test.ts";
const RANDOM_PLAY = "runtime/testing/random-play.test.ts";
const REPORT = "runtime/testing/report.test.ts";
const EXPLORE = "runtime/testing/explore.test.ts";
const CORPUS = "runtime/testing/corpus.test.ts";
const ESTIMATE = "runtime/testing/estimate.test.ts";
const REGENERATE = "runtime/procgen/regenerate.test.ts";
const COLLAPSE = "runtime/procgen/collapse.test.ts";
const BALANCE = "demos/roguelike/balance.test.ts";
const PUZZLE_SAVED = "demos/key-puzzle/failures.test.ts";
const PUZZLE = "demos/key-puzzle/key-puzzle.test.ts";
const FAILURE = "runtime/testing/failure.test.ts";
const SAVED = "demos/roguelike/failures.test.ts";
const SPATIAL = "runtime/spatial/spatial.test.ts";
const CUBES = "runtime/spatial/reference.test.ts";
const RUIN = "demos/two-storey-ruin/ruin.test.ts";
const NAVIGATION = "demos/two-storey-ruin/navigation.test.ts";
const MOVEMENT = "runtime/spatial/movement.test.ts";
const PUSHED_CUBES = "runtime/spatial/movement-reference.test.ts";
const PATHS = "runtime/pathfinding/guarantees.test.ts";
const PLACES = "runtime/pathfinding/place.test.ts";
const FIELD = "runtime/pathfinding/field.test.ts";
const TOWERS = "demos/tower-defense/tower-defense.test.ts";
const VIEW = "runtime/pathfinding/view.test.ts";
const TRACE = "runtime/spatial/trace.test.ts";
const POINTS = "runtime/spatial/trace-reference.test.ts";
const SIGHT = "demos/two-storey-ruin/sight.test.ts";
const CHANGES = "runtime/sim/trace.test.ts";
const LEVEL = "runtime/spatial/level.test.ts";
const RUIN_LEVEL = "demos/two-storey-ruin/level.test.ts";
const TRANSFER = "demos/verified-transfer/verified-transfer.test.ts";
const ASSETS = "runtime/assets/build.test.ts";
const COMPARE = "runtime/assets/compare.test.ts";
const ATLAS = "runtime/rendering/atlas.test.ts";
const MASK = "runtime/rendering/mask.test.ts";
const SHAPES = "runtime/ui/shapes.test.ts";
const SPACE_LIGHT = "runtime/rendering/space-light.test.ts";
const MIST = "runtime/rendering/mist.test.ts";
const KNIGHT = "demos/knight/knight.test.ts";
const RIG = "runtime/rig/rig.test.ts";
const MESH = "runtime/rendering/mesh.test.ts";
const PROMISES = "scripts/promises/inventory.test.ts";
const RELOAD = "runtime/agent/reload.test.ts";
const MODULES = "runtime/sim/modules.test.ts";
const ARMOR_AND_POISON = "demos/roguelike/modules/game.test.ts";
const POISON = "demos/roguelike/modules/poison.test.ts";
const STACK = "runtime/spatial/iso-stack.test.ts";
const LINES_OF_SIGHT = "runtime/spatial/iso-stack-reference.test.ts";
const BRIDGE = "demos/two-storey-ruin/bridge.test.ts";
const PULL_REQUEST = "scripts/promises/pull-request.test.ts";
const BRANCHES = "runtime/testing/branches.test.ts";
const ENCOUNTER_BRANCHES = "demos/roguelike/branches.test.ts";
const BROWSER = "runtime/browser/browser.test.ts";
const SOUND = "runtime/rendering/audio.test.ts";
const BROWSER_BUILD = "scripts/build-browser.test.mjs";
const BRANCH_SESSION = "runtime/agent/branches.test.ts";
const GATEHOUSE = "demos/two-storey-encounter/encounter.test.ts";
const GATEHOUSE_HISTORY = "demos/two-storey-encounter/history.test.ts";
const GATEHOUSE_SAVES = "demos/two-storey-encounter/saves.test.ts";
const GATEHOUSE_WINDOW = "demos/two-storey-encounter/encounter-visual.test.ts";

const faults = [
  {
    name: "agent-bypasses-commit",
    breaks: "Agent actions change the world without the commit that players use, as before #57",
    file: "runtime/agent/sim.ts",
    from: "commit: () => commit(result),",
    to: "commit: () => commit({ ...result, events: [] }),",
    caughtBy: [
      [CONTRACTS, "holds for agent actions, with both actions previewed before each one", /a different fight/],
      [SIM_AGENT, "resolves key presses, agent calls and headless steps the same, illegal actions included", /\[\]/],
    ],
  },
  {
    name: "stale-action-runs",
    breaks: "An action that was decided for an earlier tick still runs",
    file: "runtime/agent/adapter.ts",
    from: "if (wanted !== undefined && wanted !== now) {",
    to: "if (wanted !== undefined && wanted > now) {",
    caughtBy: [[REQUESTS, "is refused when the game moved on, and tells the current tick", /200 !== 409/]],
  },
  {
    name: "undo-unnoticed",
    breaks: "An action decided before an undo runs in another world with the same tick",
    file: "runtime/agent/adapter.ts",
    from: "wantedWorld !== adapter.world?.()",
    to: "adapter.world === undefined",
    caughtBy: [[REQUESTS, "is refused when the game came back to the same tick another way", /stale/]],
  },
  {
    name: "frame-is-no-tick",
    breaks: "A game without step looks unchanged after a frame that changed it",
    file: "runtime/agent/protocol.ts",
    from: "tick: frameCount,",
    to: "tick: () => 0,",
    caughtBy: [[REQUESTS, "refuses frames that were meant for an earlier one, because each may have changed it", /200 !== 409/]],
  },
  {
    name: "listed-as-legal",
    breaks: "The list of actions leaves out the game's guard, so an illegal action looks legal",
    file: "runtime/agent/sim.ts",
    from: "reason = _refusal(game, state, name, args)?.reason;",
    to: "_refusal(game, state, name, args);",
    caughtBy: [[REQUESTS, "are exactly those that a player's step accepts, with the same reasons, in every state of a walk", /There is a wall/]],
  },
  {
    name: "real-input-in-script",
    breaks: "Played frames read the real keyboard, mouse and clock",
    file: "runtime/agent/adapter.ts",
    from: "...IDLE_INPUT, viewport, dt: FRAME_TIME,",
    to: "...host.readFrame(), viewport,",
    caughtBy: [[REQUESTS, "show only the last one, and read nothing real", /9/]],
  },
  {
    name: "hidden-frames-shown",
    breaks: "The picture after played frames has the draws of all of them",
    file: "runtime/host/frame.ts",
    from: "mainSurface.clear();\n  for",
    to: "for",
    caughtBy: [
      [HOST, "after hidden ones has their render targets, parameters and sounds, but only its own draws", /null/],
      [REQUESTS, "show only the last one, and read nothing real", /84/],
    ],
  },
  {
    name: "hidden-target-lost",
    breaks: "A render target that was drawn once, in a hidden frame, stays empty",
    file: "runtime/host/frame.ts",
    from: "for (const target of begun) target.kept = true;",
    to: "for (const surface of begun) surface.clear();\n  begun = [];",
    caughtBy: [[HOST, "after hidden ones has their render targets, parameters and sounds, but only its own draws", /100/]],
  },
  {
    name: "last-key-forgotten",
    breaks: "After a release nobody can tell which key was held last",
    file: "runtime/host/frame.ts",
    from: "if (input.keysDown.length > 0) lastHeld",
    to: "lastHeld",
    caughtBy: [[CAMERA_STOP, "drifts only while the last step ends, in the direction of the last held key, and then stays", /null|keys/]],
  },
  {
    name: "single-reaction",
    breaks: "Only the first matching reaction hears about an event",
    file: "runtime/sim/step.ts",
    from: "apply(() => reaction.run(state, event, ctx));",
    to: "apply(() => reaction.run(state, event, ctx));\n        break;",
    caughtBy: [[SIM, "run in declared order for any registration order, and name what they answer", /finisher|defeated|goblin/]],
  },
  {
    name: "lost-rng",
    breaks: "Restoring a snapshot restarts the RNG from its seed, as before #12",
    file: "runtime/state/snapshot-codec.ts",
    from: "return createRng(state);",
    to: "return createRng(state.seed);",
    caughtBy: [["runtime/persistence/save.test.ts", "continues an RNG handle from its cursor", /2 !== 4/]],
  },
  {
    name: "lost-cursor",
    breaks: "A step restarts the random stream from the world's seed",
    file: "runtime/sim/step.ts",
    from: "const rng = createRng(world.rng);",
    to: "const rng = createRng(world.rng.seed);",
    caughtBy: [
      [CONTRACTS, "holds when every turn is saved, loaded and resumed", /^turn \d: wrong/],
      [CONTRACTS, "holds for a session played tick by tick and for the replay of its recording", /^tick \d: wrong/],
    ],
  },
  {
    name: "preview-commits",
    breaks: "Simulating an action on a step game also commits it",
    file: "runtime/agent/adapter.ts",
    from: 'if (status === "simulated") return done();',
    to: "",
    caughtBy: [
      [CONTRACTS, "holds for agent actions, with both actions previewed before each one", /^preview 1: /],
      [REQUESTS, "says whether it was simulated, committed or rejected, at which tick, and what changed", /./],
    ],
  },
  {
    name: "refused-action-runs",
    breaks: "A refused action still runs",
    file: "runtime/sim/step.ts",
    from: "rejected.push({ index, action, reason });\n        return;\n",
    to: "rejected.push({ index, action, reason });\n        if (!Object.hasOwn(game.actions, type)) return;\n",
    caughtBy: [[SIM, "rejects an illegal action without a draw and runs the others", /./]],
  },
  {
    name: "truncated-search",
    breaks: "A search stopped by its state limit reports a negative, as before #58",
    file: "runtime/testing/tas.ts",
    from: 'return { status: "incomplete", completeTicks: completeSteps, ...summary };',
    to: 'return { status: "not-within-ticks", ...summary };',
    caughtBy: [
      [CONTRACTS, "never reports a win as out of reach when a limit cut the search short", /limit 1: reported a reachable win/],
      ["runtime/testing/search.test.ts", "reports the state limit instead of a negative when every state is distinct", /not-within-ticks/],
    ],
  },
  {
    name: "search-ignores-rng",
    breaks: "The search merges states that differ only in their RNG cursor",
    file: "runtime/testing/search.ts",
    from: "encodeSnapshot({ state, rng })",
    to: "encodeSnapshot({ state })",
    caughtBy: [
      [CONTRACTS, "finds a shortest unhurt win that an agent can then play in the live game", /search missed a win that enumeration found/],
      [EXPLORE, "keeps states apart that differ only in the random cursor of the world", /a merged cursor hides the way/],
    ],
  },
  {
    name: "search-ignores-inventory",
    breaks: "The search merges states that differ only in the number of keys",
    file: "runtime/testing/search.ts",
    from: "encodeSnapshot({ state, rng })",
    to: "encodeSnapshot({ state: { ...state, keys: 0 }, rng })",
    caughtBy: [[EXPLORE, "keeps equal positions with different inventory apart", /a merged inventory hides the way/]],
  },
  {
    name: "search-counts-ticks",
    breaks: "The world's tick makes every state new, so no game is finite",
    file: "runtime/testing/search.ts",
    from: "({ state, rng }: World<any>): string => encodeSnapshot({ state, rng })",
    to: "(world: World<any>): string => encodeSnapshot(world)",
    caughtBy: [
      [EXPLORE, "does not count the world's tick, but does count a turn in the state", /50/],
      [PUZZLE, "can be won from every state with a spare key in the chest", /10000 !== 59/],
    ],
  },
  {
    name: "cut-exploration-passes",
    breaks: "Invariants pass although the state limit stopped the exploration",
    file: "runtime/testing/explore.ts",
    from: "tally.findings(cut)",
    to: "tally.findings()",
    caughtBy: [
      [EXPLORE, "claims nothing false, and no more than it looked at, when a limit cuts it short", /maxStates/],
      [PUZZLE, "does not call the fixed puzzle safe, or the broken one lost, after a search that was cut short", /passed-within-bounds/],
    ],
  },
  {
    name: "frontier-is-dead-end",
    breaks: "A state that was not fully tried counts as one without a way to the goal",
    file: "runtime/testing/explore.ts",
    from: "[...goals, ...unknown, ...throwing]",
    to: "goals",
    caughtBy: [
      [EXPLORE, "claims nothing false, and no more than it looked at, when a limit cuts it short", /has a way to the goal/],
      [EXPLORE, "reports a rule that throws, and does not guess what lies behind it", /./],
      [PUZZLE, "does not call the fixed puzzle safe, or the broken one lost, after a search that was cut short", /failed/],
    ],
  },
  {
    name: "lost-code",
    breaks: "A counterexample forgets which kind of failure it is",
    file: "runtime/testing/random-play.ts",
    from: "...(code === undefined ? {} : { code }),",
    to: "",
    caughtBy: [
      [FAILURE, "keep their code and are saved as the shortest game", /bulges/],
      [PUZZLE_SAVED, "is what a search finds now, five steps from the start", /dead-end/],
    ],
  },
  {
    name: "one-way-is-enough",
    breaks: "A way to the goal from the start counts as a way from every state",
    file: "runtime/testing/explore.ts",
    from: "if (lost === 0) return",
    to: "if (goals.length > 0) return",
    caughtBy: [
      [EXPLORE, "agrees on 400 small random games", /./],
      [PUZZLE, "can be won, but not from every state: the chest takes the only key", /engine.goal-stays-reachable/],
    ],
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
    name: "greedy-search",
    breaks: "The search follows the shortest guess and returns the first path it finds",
    file: "runtime/pathfinding/search.ts",
    from: "heapPush(heap, next, total + estimate(next))",
    to: "heapPush(heap, next, estimate(next))",
    caughtBy: [
      [PATHS, "returns a cheapest path, diagonal false, weighted true", /cheapest/],
      [PUSHED_CUBES, /random levels/, /cost/],
    ],
  },
  {
    name: "between-two-walls",
    breaks: "A diagonal step goes between two walls that touch at their corners, as before #206",
    file: "runtime/pathfinding/astar.ts",
    from: "cut: 1,",
    to: "cut: 0,",
    caughtBy: [[PATHS, "returns a cheapest path, diagonal cut, weighted false", /map \d+/]],
  },
  {
    name: "diagonal-has-two-prices",
    breaks: "With tile costs, a diagonal step costs as much as a straight one, as before #206",
    file: "runtime/pathfinding/astar.ts",
    from: "SQRT2 * getCost(nx, ny)",
    to: "getCost(nx, ny)",
    caughtBy: [
      [PATHS, "charges the same for a diagonal step, whether tiles have costs or not", /8\.0000/],
      [PATHS, "returns a cheapest path, diagonal cut, weighted true", /cheapest/],
    ],
  },
  {
    name: "searches-share-arrays",
    breaks: "A search that runs inside another one writes into its arrays",
    file: "runtime/pathfinding/search.ts",
    from: "_kept.pop()",
    to: "_kept.at(-1)",
    caughtBy: [[PATHS, "does not disturb a search that runs inside another", /\+   explored: 4,/]],
  },
  {
    name: "tiles-seen-by-another-search",
    breaks: "When the numbers of the searches start again, tiles that an old search saw count as looked at",
    file: "runtime/pathfinding/search.ts",
    from: "    arrays.seen.fill(0);\n",
    to: "",
    caughtBy: [[PATHS, "does not take what an earlier search saw for its own, also when the numbers of the searches start again", /0,0 0,1 0,2/]],
  },
  {
    name: "stopped-search-says-no",
    breaks: "A search that gave up says that there is no path",
    file: "runtime/pathfinding/search.ts",
    from: "truncated: true",
    to: "truncated: false",
    caughtBy: [
      [PATHS, "separates a blocked route from a stopped search", /false !== true/],
      [PATHS, "does the same on a hex grid", /false !== true/],
      [NAVIGATION, "gives the same path for any order of the data, and says when it stopped early", /truncated/],
    ],
  },
  {
    name: "field-charges-wrong-tile",
    breaks: "A distance field charges for the tile that a figure leaves, and not for the one that it enters",
    file: "runtime/pathfinding/field.ts",
    from: `      const total = d < 4 ? straight : across;
`,
    to: `      const wrong = cost && ground[from] !== BLOCKED ? cost(x + _DX[d], y + _DY[d]) : 1;
      const total = distance[tile] + (d < 4 ? wrong : Math.SQRT2 * wrong);
`,
    caughtBy: [
      [FIELD, "charges for the tile that is entered, not for the one that is left", /\+   9,\n/],
      [FIELD, 'knows for every tile what findPath finds, {"diagonal":true}, weighted true', /and findPath/],
    ],
  },
  {
    name: "last-digits-choose-the-way",
    breaks: "Between equal ways, a distance field takes the one whose sum was rounded down",
    file: "runtime/pathfinding/field.ts",
    from: "total < lowest - 1e-9",
    to: "total < lowest",
    caughtBy: [[FIELD, "decides between equal ways in the order right, down, left, up, and then diagonal", /from \d+, \d+/]],
  },
  {
    name: "last-way-closed",
    breaks: "Tower defense asks only whether the entrance still has a way out, and walls in those who already walk",
    file: "demos/tower-defense/tower-defense.ts",
    from: "[state.startPos, ...walking.map(({ to }) => to!)]",
    to: "[state.startPos]",
    caughtBy: [[TOWERS, "does not build on somebody, nor wall anybody in", /would close the last way/]],
  },
  {
    name: "one-sided-view",
    breaks: "A free tile is seen when any part of it is in view, so that one figure sees another and is not seen",
    file: "runtime/pathfinding/view.ts",
    from: "(isWall || isMiddleSeen)",
    to: "(isWall || !isWall)",
    caughtBy: [
      [VIEW, "never lets one of two free tiles see the other alone, on 200 random maps", /but not the other way around/],
      ["demos/roguelike/view.test.ts", "is the same in both directions for all floor tiles of 20 dungeons", /!== 0/],
    ],
  },
  {
    name: "view-through-corners",
    breaks: "Walls hide only what is behind their middle, the same in both directions",
    file: "runtime/pathfinding/view.ts",
    from: "end: edgeBefore(column, depth) }",
    to: "end: [column, depth] }",
    caughtBy: [
      [VIEW, "agrees with rays that decide every tile on its own", /map \d+: from/],
      [VIEW, "sees a room through a door, and the walls beside it", /./],
    ],
  },
  {
    name: "first-way-seen",
    breaks: "A place of a path says how it was seen first, not how the cheapest way gets there",
    file: "runtime/pathfinding/place.ts",
    from: "if (reach(next, cost)) places.replace(next, to);",
    to: "reach(next, cost);",
    caughtBy: [[PLACES, "keeps what a place says about the cheapest way to it, not about the first one seen", /./]],
  },
  {
    name: "filled-dents",
    breaks: "drawPolygon fills every shape as if it had no dents",
    file: "runtime/ui/shapes.ts",
    from: "least < 0 && most > 0",
    to: "false",
    caughtBy: [
      [SHAPES, "covers a room with a corner left out once, from any corner and in both directions", /from corner 1/],
      [SHAPES, "covers every point of combs and jagged rocks once, and none outside", /./],
    ],
  },
  {
    name: "arc-of-loose-pieces",
    breaks: "The pieces of an arc or a ring overlap, which shows as stripes if it is half-transparent",
    file: "runtime/ui/shapes.ts",
    from: "const a1 = startAngle + step * (i + 1);\n    const [cos0",
    to: "const a1 = startAngle + step * (i + 1.1);\n    const [cos0",
    caughtBy: [[SHAPES, "have pieces that share their corners, so that nothing shows between them", /./]],
  },
  {
    name: "stacked-spawns",
    breaks: "Enemies can spawn on a taken tile, as before #21",
    file: "demos/roguelike/roguelike.ts",
    from: " && !taken.some(p => p.x === x && p.y === y)",
    to: "",
    caughtBy: [
      ["demos/roguelike/roguelike.test.ts", /seed/, /shares \(\d+,\d+\) with enemy_\d+/],
      [SAVED, 'generated-shared-spawn.json expects "passes"', /Regression.*two units share \(33,36\)/],
    ],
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
    name: "copies-are-changes",
    breaks: "The check of refused actions takes two equal events for different ones, and reports a fault that is not there",
    file: "runtime/sim/invariants.ts",
    from: '_difference(a, b, "") !== null',
    to: "a !== b",
    caughtBy: [[INVARIANTS, "holds when another action of the same step is refused", /is not the same as without the refused "paw"/]],
  },
  {
    name: "blind-to-refusals",
    breaks: "The check of refused actions finds no difference, whatever they did",
    file: "runtime/sim/invariants.ts",
    from: '_difference(a, b, "") !== null',
    to: "false",
    caughtBy: [[INVARIANTS, "still notices an event that changed, is missing or has another cause", /none/]],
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
    name: "shrunk-to-another-code",
    breaks: "A shortened game may break the invariant in another way",
    file: "runtime/testing/random-play.ts",
    from: "failure.code !== code || ",
    to: "",
    caughtBy: [[FAILURE, "keeps the code while it is shortened", /./]],
  },
  {
    name: "saved-failure-any-reason",
    breaks: "A saved failure accepts any reason from its invariant",
    file: "runtime/testing/failure.ts",
    from: "if (code === undefined ? broke.reason !== trace.reason : broke.code !== code) {",
    to: "if (false) {",
    caughtBy: [[FAILURE, "does not take another reason or another error for the saved one", /did not fail|Missing expected exception/]],
  },
  {
    name: "saved-failure-any-error",
    breaks: "A saved failure takes an unrelated exception for the broken invariant",
    file: "runtime/testing/failure.ts",
    from: "if (id === _STEPS_COMPLETE) return",
    to: "return",
    caughtBy: [[FAILURE, "does not take another reason or another error for the saved one", /the pipe burst/]],
  },
  {
    name: "stale-unnoticed",
    breaks: "A saved world that differs is not reported",
    file: "runtime/testing/failure.ts",
    from: "if (stale) throw",
    to: "if (false) throw",
    caughtBy: [[FAILURE, "gives a different error for changed content, a stale world, a missing action and a refused one",
      /did not fail|Missing expected exception/]],
  },
  {
    name: "saved-failure-other-revision",
    breaks: "A saved failure is played with whatever revision the game has",
    file: "runtime/testing/failure.ts",
    from: "saved.revision !== game.revision || ",
    to: "",
    caughtBy: [[FAILURE, "is turned into a regression test on purpose after a fix", /./]],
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
    name: "manifest-follows-registration",
    breaks: "The manifest lists things in the order they were registered",
    file: "runtime/sim/manifest.ts",
    from: "[...items].sort((a, b) => compare(key(a), key(b)))",
    to: "[...items]",
    caughtBy: [[MANIFEST, "gives the same text for the same registrations in another order", /arcane\.manifest/]],
  },
  {
    name: "copy-taken-for-read",
    breaks: "A spread counts as reading every field, so every rule seems to use everything",
    file: "runtime/sim/observe.ts",
    from: "if (!copied) each(",
    to: "each(",
    caughtBy: [[MANIFEST, "mark an object that was taken whole, because its use is unknown", /./]],
  },
  {
    name: "untrusted-reads-kept",
    breaks: "Reads are reported for a rule that behaved differently while it was watched",
    file: "runtime/sim/observe.ts",
    from: "if (problem !== null) {",
    to: "if (false) {",
    caughtBy: [[MANIFEST, "report a rule that cannot be followed as unknown, and still see what it writes", /./]],
  },
  {
    name: "silent-order",
    breaks: "Two reactions that write the same field without a declared order are not reported",
    file: "runtime/sim/manifest-problems.ts",
    from: "if (paths.length === 0) return [];",
    to: "return [];",
    caughtBy: [[MANIFEST, "report two reactions to one event that use the same field without a declared order", /./]],
  },
  {
    name: "silent-modifier-order",
    breaks: "Two modifiers of one value without a declared order are not reported",
    file: "runtime/sim/manifest-problems.ts",
    from: "...game.modifiable.flatMap(",
    to: "...[].flatMap(",
    caughtBy: [[MODULES, "report modifiers of one value without a declared order", /./]],
  },
  {
    name: "unchecked-modifier",
    breaks: "A modifier can turn a whole number into a fraction",
    file: "runtime/sim/step.ts",
    from: "if (problem) throw new Error(`its",
    to: "if (false) throw new Error(`its",
    caughtBy: [[MODULES, "cannot return another type, and the message names the modifier", /did not fail|2\.5/]],
  },
  {
    name: "unexplained-modifier",
    breaks: "An explanation does not say which modifiers changed the value",
    file: "runtime/sim/trace.ts",
    from: "modified: (by) => modified.push(by)",
    to: "modified: () => {}",
    caughtBy: [
      [MODULES, "explain names each modifier with the value before and after", /./],
      [QUESTIONS, "explains a change with each modifier", /made damage/],
      [ARMOR_AND_POISON, "explains what became of a hit", /./],
    ],
  },
  {
    name: "impact-stops-at-modifier",
    breaks: "What depends on a modifier is not followed to the rules that ask for its value",
    file: "runtime/agent/queries.ts",
    from: "of [...askers].reverse()) reach(",
    to: "of []) reach(",
    caughtBy: [[QUESTIONS, "follows a change from what a modifier reads to the rule that asked", /action:fall/]],
  },
  {
    name: "module-sees-everything",
    breaks: "A rule of a module gets the whole state instead of what it declared",
    file: "runtime/sim/modules.ts",
    from: "const part = rule(new Seen(state), ...rest);",
    to: "const part = rule(state, ...rest);",
    caughtBy: [[MODULES, "shows a module its own part and what it declared, and takes back only its own part", /./]],
  },
  {
    name: "module-writes-the-game",
    breaks: "What a module returns replaces fields of the game",
    file: "runtime/sim/modules.ts",
    from: "[id]: part };",
    to: "[id]: part, ...part };",
    caughtBy: [[MODULES, "shows a module its own part and what it declared, and takes back only its own part", /99/]],
  },
  {
    name: "modules-follow-the-list",
    breaks: "A combined game depends on the order in which its modules are listed",
    file: "runtime/sim/modules.ts",
    from: ".sort((a, b) => (a.id < b.id ? -1 : 1));",
    to: ";",
    caughtBy: [[MODULES, "does not change when the list does", /armor/]],
  },
  {
    name: "missing-part-unnoticed",
    breaks: "A world from before a module was added fails somewhere inside the module",
    file: "runtime/sim/modules.ts",
    from: "if (!Object.hasOwn(state, id)) {",
    to: "if (false) {",
    caughtBy: [
      [MODULES, "says so when the part of a module is missing", /Cannot read properties of undefined/],
      [ARMOR_AND_POISON, "a module that joins needs a migration, and without one the first rule that misses its part says so", /it returned nothing/],
    ],
  },
  {
    name: "name-taken-twice",
    breaks: "The action or event of one module replaces that of another without a word",
    file: "runtime/sim/modules.ts",
    from: "if (Object.hasOwn(joined, name)) {",
    to: "if (false) {",
    caughtBy: [[MODULES, "refuses names that are used twice, all in one message", /Event "hurt" of module "one"/]],
  },
  {
    name: "recording-of-other-modules",
    breaks: "A recording plays on a game with other modules, and goes wrong somewhere",
    file: "runtime/sim/modules.ts",
    from: 'id: [own.id, ...sorted.map(({ id, revision }) => `${id}@${revision}`)].join("+"),',
    to: "id: own.id,",
    caughtBy: [
      [MODULES, "makes recordings that fit only the same modules with the same revisions", /./],
      [ARMOR_AND_POISON, "a recording is never carried over", /./],
    ],
  },
  {
    name: "poison-blamed-on-the-dead",
    breaks: "HP that a module asked to take counts as a hit of the dead skeleton",
    file: "demos/roguelike/encounter.ts",
    from: "from.player.hp - asked",
    to: "from.player.hp",
    caughtBy: [[POISON, "wears off after three turns without a hit", /a dead enemy hit the hero/]],
  },
  {
    name: "reload-refuses-new-module",
    breaks: "A reload that adds a module takes it for another game, whatever migration there is",
    file: "runtime/agent/reload.ts",
    from: "=> base;",
    to: "=> (base, id);",
    caughtBy: [[ARMOR_AND_POISON, "a reload goes on with an edited module, and with a new one after a migration", /The game was/]],
  },
  {
    name: "old-run-described",
    breaks: "A recording from other rules is described as if it still played the same",
    file: "runtime/sim/manifest.ts",
    from: "if (divergence) throw",
    to: "if (false) throw",
    caughtBy: [[MANIFEST, "refuses a recording that these rules do not play the same", /none/]],
  },
  {
    name: "rules-read-devices",
    breaks: "Rules can read the clock, input and native physics",
    file: "runtime/sim/rule-scope.ts",
    from: "if (_ruleScope.active)",
    to: "if (false)",
    caughtBy: [
      [RECORDING, "native physics is refused, with what to do instead", /There is no physics in Node/],
      [RECORDING, "so are the clock, input, camera, window size and GPU resources", /did not fail/],
    ],
  },
  {
    name: "corpus-follows-workers",
    breaks: "A corpus lists its games in the order in which they were played",
    file: "runtime/testing/corpus.ts",
    from: "[...games].sort((a, b) => byText(a.policy, b.policy) || a.seed - b.seed)",
    to: "[...games]",
    caughtBy: [
      [CORPUS, "gives the same report for any order and any split of the seeds", /./],
      [BALANCE, "play the same games in parts and in another order", /./],
    ],
  },
  {
    name: "shared-policy-stream",
    breaks: "All games of a policy draw from one stream, so a game depends on the ones before it",
    file: "runtime/testing/corpus.ts",
    from: "const rng = createRng(first.rng).fork();",
    to: "const rng = ((globalThis as any).stream ??= createRng(1));",
    caughtBy: [
      [CORPUS, "gives the same report for any order and any split of the seeds", /./],
      [BALANCE, "play the same games in parts and in another order", /./],
      ["demos/roguelike/experiments/corpus.test.ts", "gives the trials of the baseline skeleton", /./],
    ],
  },
  {
    name: "blocked-level-played",
    breaks: "A level that cannot be won counts against the policy",
    file: "runtime/testing/corpus.ts",
    from: 'if (blocked !== null) return unplayed("unreachable", blocked);',
    to: "",
    caughtBy: [
      [CORPUS, "tells the ways a game can end apart", /unreachable/],
      [BALANCE, "are replaced within a limit, with the original seed and the reason in the report", /./],
    ],
  },
  {
    name: "budget-is-defeat",
    breaks: "A game that ran out of steps counts as lost",
    file: "runtime/testing/corpus.ts",
    from: 'return { outcome: "out-of-budget" };',
    to: 'return { outcome: "lost" };',
    caughtBy: [[CORPUS, "tells the ways a game can end apart", /out-of-budget/]],
  },
  {
    name: "blocked-left-out",
    breaks: "The completion rate leaves out blocked levels and crashes",
    file: "runtime/testing/corpus-summary.ts",
    from: "estimateShare(outcomes.won ?? 0, games.length)",
    to: "estimateShare(outcomes.won ?? 0, games.length - (outcomes.unreachable ?? 0) - (outcomes.crash ?? 0))",
    caughtBy: [[CORPUS, "counts every game and works out rates and means by policy", /./]],
  },
  {
    name: "unlike-pairs",
    breaks: "Corpora with other seeds or levels are compared as pairs",
    file: "runtime/testing/corpus-summary.ts",
    from: "JSON.stringify(before.starts) === JSON.stringify(after.starts)",
    to: "true",
    caughtBy: [[CORPUS, "refuses corpora that are not pairs", /did not fail|Missing expected exception|undefined/]],
  },
  {
    name: "certain-from-two",
    breaks: "Two cases are enough for an interval",
    file: "runtime/testing/estimate.ts",
    from: "const MIN_CASES = 10;",
    to: "const MIN_CASES = 2;",
    caughtBy: [[ESTIMATE, "gives no interval when the sample shows too little spread", /./]],
  },
  {
    name: "narrow-interval",
    breaks: "The interval holds the middle 80% of the means",
    file: "runtime/testing/estimate.ts",
    from: "resamples * 0.025",
    to: "resamples * 0.1",
    caughtBy: [
      [ESTIMATE, "gives the interval that the binomial distribution predicts", /./],
      [ESTIMATE, "covers the true mean about 95 times in 100", /of 400/],
    ],
  },
  {
    name: "replacement-is-neighbour",
    breaks: "The replacement of a level is the level of the next seed",
    file: "runtime/procgen/regenerate.ts",
    from: "next = seeds.int(0, 2 ** 31 - 1)",
    to: "next = next + 1",
    caughtBy: [[REGENERATE, "does not hand out the level of a neighbouring seed", /101 !== 200/]],
  },
  {
    name: "one-tile-not-allowed-again",
    breaks: "When level generation goes back, the first tile that a choice ruled out stays ruled out",
    file: "runtime/procgen/collapse.ts",
    from: "while (run.ruledOut.length > choice.ruledOut) {",
    to: "while (run.ruledOut.length > choice.ruledOut + 1) {",
    caughtBy: [
      [COLLAPSE, "allows again exactly what was ruled out since the choice", /the tile that failed and nothing else, but 2 are missing/],
      [COLLAPSE, "gives the same 200 levels as the code that copied the grid", /-?\ 3128560297/],
    ],
  },
  {
    name: "level-copied-for-every-choice",
    breaks: "Level generation keeps a copy of the grid for every choice, as before #205",
    file: "runtime/procgen/collapse.ts",
    from: "run.choices.push({ cell,",
    to: "run.choices.push({ before: run.possible.slice(), cell,",
    caughtBy: [[COLLAPSE, "grows with the cells and not with cells times choices", /entries for each cell of 16×16/]],
  },
  {
    name: "forgotten-camera",
    breaks: "Without a window, the camera reads as the origin whatever was set, as before #81",
    file: "runtime/rendering/camera.ts",
    from: "return clampToBounds(camera);",
    to: "return { x: 0, y: 0, zoom: 1 };",
    caughtBy: [
      ["runtime/rendering/camera.test.ts", "returns what was set, in whole units unless rounding is off", /\+   x: 0,[^]*-   x: 100,/],
      ["runtime/rendering/tilemap-draw.test.ts", "follows a camera that its bounds hold back", /-   99,/],
    ],
  },
  {
    name: "centered-origin",
    breaks: "The world origin is in the middle of the screen, as before 0.23 and as a guide still said",
    file: "runtime/rendering/camera.ts",
    from: "return clampToBounds(camera);",
    to: "const { x, y, zoom } = clampToBounds(camera);\n  const { width, height } = frameInput().viewport;\n  return { x: x - width / 2 / zoom, y: y - height / 2 / zoom, zoom };",
    caughtBy: [
      ["runtime/rendering/camera.test.ts", "with a zero camera, the origin is the top-left corner and not the center", /400/],
      ["runtime/rendering/camera.test.ts", "a followed target is in the center", /200/],
    ],
  },
  {
    name: "full-pools",
    breaks: "Sounds that ended still count in their pool, so it stays full for good",
    file: "runtime/host/frame.ts",
    from: "if (input.soundsEnded) soundsEnded.push(...input.soundsEnded);",
    to: "",
    caughtBy: [["runtime/rendering/audio.test.ts", "make room in a pool for each sound that ended", /falsy value/]],
  },
  {
    name: "silent-physics",
    breaks: "In Node, physics calls do nothing and return zeros, as before #81",
    file: "runtime/host/index.ts",
    from: "  if (!host.physics) {",
    to: "  if (!host.physics) return new Proxy({}, { get: () => () => 0 }) as Physics;\n  if (!host.physics) {",
    caughtBy: [["runtime/physics/simulation.test.ts", "stepPhysics says that there is none", /Missing expected exception/]],
  },
  {
    name: "silent-without-world",
    breaks: "Physics calls before createPhysicsWorld() do nothing and return an ID that no body has",
    file: "runtime/physics/world.ts",
    from: "if (!_physicsWorld.exists) throw",
    to: "if (false) throw",
    caughtBy: [["runtime/physics/simulation.test.ts", "needs a world in a host that has physics", /stepPhysics/]],
  },
  {
    name: "layer-opacity-ignored",
    breaks: "Every layer of a tilemap is opaque",
    file: "runtime/rendering/tilemap.ts",
    from: "baseLayer + layer.zOrder, layer.opacity)",
    to: "baseLayer + layer.zOrder)",
    caughtBy: [["runtime/rendering/tilemap-draw.test.ts", "draws each visible layer with its opacity, in the order of zOrder", /-     0\.4/]],
  },
  {
    name: "id-of-rejected-sound",
    breaks: "A sound that a full pool rejected gets an ID, as if it played",
    file: "runtime/rendering/audio.ts",
    from: "        return 0;",
    to: "        return instanceId;",
    caughtBy: [["runtime/rendering/audio.test.ts", "pool enforcement with reject policy", /should have no instance/]],
  },
  {
    name: "iso-culls-half",
    breaks: "Isometric tiles in the right and lower part of the window are left out",
    file: "runtime/rendering/iso-tilemap.ts",
    from: "camera.x + vp.width * scale + margin",
    to: "camera.x + vp.width / 2 * scale + margin",
    caughtBy: [["runtime/rendering/iso-tilemap.test.ts", "draws everything that a window shows, and little more", /tiles are missing/]],
  },
  {
    name: "target-in-window",
    breaks: "Draws for a render target go to the window, as sprites did before #81",
    file: "runtime/host/frame.ts",
    from: "  drawInto(next);",
    to: "",
    caughtBy: [["runtime/rendering/rendertarget.test.ts", "receive sprites, text and shapes between begin and end", /-   4,/]],
  },
  {
    name: "lost-material",
    breaks: "Sprites reach the host without their material",
    file: "runtime/rendering/sprites.ts",
    from: " | (materialId << MATERIAL_SHIFT);",
    to: ";",
    caughtBy: [["runtime/rendering/material.test.ts", "is in the frame next to the flips, with its channels", /\+\s+0,\n-\s+\d+,/]],
  },
  {
    name: "place-of-another-sprite",
    breaks: "The place of a sprite in space goes to the first sprite of the frame",
    file: "runtime/rendering/sprites.ts",
    from: "places.ints[place] = base / SPRITE_STRIDE;",
    to: "places.ints[place] = 0;",
    caughtBy: [[SPACE_LIGHT, "goes with its sprite, also in a mask, and takes nothing from the others", /./]],
  },
  {
    name: "light-stopped-by-openings",
    breaks: "The openings of a floor cast shadows like the floor",
    file: "runtime/rendering/space-light.ts",
    from: "holes.reduce<Area[]>(",
    to: "[].reduce<Area[]>(",
    caughtBy: [[SPACE_LIGHT, "cuts a floor with openings into boxes without any", /-\s+'11001'/]],
  },
  {
    name: "silent-box-limit",
    breaks: "Boxes that do not fit in a frame are left out without a word",
    file: "runtime/rendering/space-light.ts",
    from: "boxes: found.length - boxes.length }",
    to: "boxes: 0 }",
    caughtBy: [[SPACE_LIGHT, "says once how many lights and boxes do not fit", /-\s+boxes: 4/]],
  },
  {
    name: "light-in-a-rule",
    breaks: "A rule can light the scene, as if light decided something",
    file: "runtime/rendering/space-light.ts",
    from: '  _refuseEffectInRule("lightSpace");',
    to: "",
    caughtBy: [[SPACE_LIGHT, "is refused in a rule, because light decides nothing", /./]],
  },
  {
    name: "mist-in-frames",
    breaks: "Mist moves faster on a display with more frames",
    file: "runtime/rendering/mist.ts",
    from: "const count = Math.floor(time / STEP);",
    to: "const count = 1;",
    caughtBy: [[MIST, "moves the air in steps of a sixtieth of a second, whatever a frame takes", /./]],
  },
  {
    name: "mist-torn-by-a-jump",
    breaks: "Somebody who is put elsewhere tears the mist on the way",
    file: "runtime/rendering/mist.ts",
    from: "from: jumped ? { x, y } : before",
    to: "from: before",
    caughtBy: [[MIST, "finds out how fast somebody goes, and where they were in each step", /./]],
  },
  {
    name: "mist-through-closed-doors",
    breaks: "Air keeps the walls of the first frame",
    file: "runtime/rendering/mist.ts",
    from: "if (used.wallsKey !== wallsKey)",
    to: "if (fresh)",
    caughtBy: [[MIST, "keeps the same walls while none moves, so that a host can tell", /./]],
  },
  {
    name: "browser-mist-over-everything",
    breaks: "A browser draws mist over the layers above it",
    file: "runtime/browser/plan.ts",
    from: "return next < 0 ? items.length : next;",
    to: "return items.length;",
    caughtBy: [["runtime/browser/browser.test.ts", "put mist over all kinds of draws on its layer, without a step of its own", /./]],
  },
  {
    name: "browser-places-shifted",
    breaks: "A browser lights sprites as if they were where another one is",
    file: "runtime/browser/plan.ts",
    from: "sprites[before + places[at]].place",
    to: "sprites[before + at / PLACE_STRIDE].place",
    caughtBy: [[BROWSER, "light sprites in space apart from the others, each with its place", /./]],
  },
  {
    name: "silent-light-limit",
    breaks: "Lights that do not fit in a frame are left out without a word",
    file: "runtime/rendering/lighting.ts",
    from: "<= MAX_LIGHTS || warned",
    to: "<= Infinity || warned",
    caughtBy: [["runtime/rendering/lighting.test.ts", "says once that the seventeenth is left out, whatever kinds they are", /0 !== 1/]],
  },
  {
    name: "sprite-turns-around-its-corner",
    breaks: "A sprite of a turned scene node is placed as if it turned around its corner",
    file: "runtime/game/transform.ts",
    from: "(opts.originX ?? 0.5) * w",
    to: "0 * w",
    caughtBy: [["runtime/game/transform.test.ts", "puts a sprite in its place, whatever point it turns around", /\+\s+95,/]],
  },
  {
    name: "mirror-keeps-turn",
    breaks: "A child in a mirrored scene node turns the same way as outside of the mirror",
    file: "runtime/game/transform.ts",
    from: "scaleX * scaleY < 0 ? -rotation : rotation",
    to: "rotation",
    caughtBy: [["runtime/game/transform.test.ts", "turn their children the other way", /-   60,/]],
  },
  {
    name: "tiles-stretch",
    breaks: "The host is not told to repeat the texture of a tiled sprite, so its edge pixels go on instead",
    file: "runtime/rendering/sprites.ts",
    from: " | (tiled ? REPEAT : 0)",
    to: "",
    caughtBy: [["runtime/browser/browser.test.ts", "repeat the texture of tiled sprites and their shadows, and of no others", /-\s+true,\n-\s+1/]],
  },
  {
    name: "normals-as-colors",
    breaks: "Normal maps are converted from sRGB, which bends every normal",
    file: "runtime/rendering/material.ts",
    from: 'load("normal", normal, true)',
    to: 'load("normal", normal, false)',
    caughtBy: [["runtime/rendering/material.test.ts", "loads normals as values and emission as colors", /\+   raw: false,\n-   raw: true/]],
  },
  {
    name: "smooth-too-bright",
    breaks: "A browser takes the colors of a smooth image for linear light",
    file: "runtime/browser/host.ts",
    from: 'asset.path, { smooth: asset.filtering === "linear", srgb: !asset.raw',
    to: 'asset.path, { smooth: asset.filtering === "linear", srgb: asset.filtering === "nearest" && !asset.raw',
    caughtBy: [["runtime/browser/browser.test.ts", "takes smooth images as colors, and only raw ones as values", /srgb/]],
  },
  {
    name: "trail-colored-twice",
    breaks: "A trail without a texture multiplies its color with itself",
    file: "runtime/rendering/trail.ts",
    from: "color: { r: 1, g: 1, b: 1, a: 1 }, // Without",
    to: "color: cfg.color, // Without",
    caughtBy: [["runtime/rendering/trail.test.ts", "has its color once, from the head to the tail", /r: 0\.4/]],
  },
  {
    name: "one-image-two-meanings",
    breaks: "An image used for normals and for colors is loaded once, with whichever meaning came first",
    file: "runtime/host/headless.ts",
    from: "`pixels:${asset.filtering}:${!!asset.raw}:${asset.name}`",
    to: "`pixels:${asset.filtering}:${asset.name}`",
    caughtBy: [["runtime/rendering/material.test.ts", "does not mix up the values and the colors of one image", /./]],
  },
  {
    name: "material-beside-shader",
    breaks: "A sprite with a custom shader is recorded with a material that is not drawn",
    file: "runtime/rendering/sprites.ts",
    from: "opts.shaderId ? 0 : opts.materialId ?? 0",
    to: "opts.materialId ?? 0",
    caughtBy: [["runtime/rendering/material.test.ts", "is left out where a shader decides the look, and for the shadow", /./]],
  },
  {
    name: "endless-mask",
    breaks: "A mask goes on after withMask()",
    file: "runtime/host/frame.ts",
    from: "    owner.mask = within;\n",
    to: "",
    caughtBy: [[MASK, "does not outlast an error, or the frame", /\+     true\n-     false/]],
  },
  {
    name: "old-mask-area",
    breaks: "The area of a mask keeps what an earlier frame drew into it",
    file: "runtime/host/frame.ts",
    from: "      mask.area.clear();\n",
    to: "",
    caughtBy: [[MASK, "does not outlast an error, or the frame", /\+   \d+\n-   0/]],
  },
  {
    name: "unmasked-screen",
    breaks: "Masked draws in screen space are lost when nothing else is on the screen",
    file: "runtime/host/frame.ts",
    from: "|| each.usedMasks().some((mask) => !mask.draws[space].empty)",
    to: "",
    caughtBy: [[MASK, "limits sprites, shapes and text in both spaces, and nothing outside of it", /-     3,/]],
  },
  {
    name: "lost-depth",
    breaks: "Sprites reach the host with a depth of 0",
    file: "runtime/rendering/sprites.ts",
    from: "opts.depth ?? 0",
    to: "0",
    caughtBy: [[MASK, "is in the frame next to the blend mode, the flips and the material", /\+     0,\n-     -2.5,/]],
  },
  {
    name: "stale-target",
    breaks: "Render targets are drawn after the window that shows them",
    file: "runtime/host/frame.ts",
    from: "[...begun, mainSurface]",
    to: "[mainSurface, ...begun]",
    caughtBy: [["runtime/rendering/rendertarget.test.ts", "are drawn before the window, in the order they were begun", /\[\n\+     null,\n\+     'world'/]],
  },
  {
    name: "leftover-draws",
    breaks: "What a frame drew before it threw is drawn again in the next one, as before #81",
    file: "runtime/host/frame.ts",
    from: "for (const each of surfaces) each.clear();",
    to: "",
    caughtBy: [["runtime/host/host.test.ts", "holds what was drawn before an error, and leaves nothing for the next one", /\+   1,\n    2/]],
  },
  {
    name: "lenient-save-keys",
    breaks: "Tests accept save keys that the engine refuses, as before #81",
    file: "runtime/host/headless.ts",
    from: "storage: withFileKeys(createMemoryStorage())",
    to: "storage: createMemoryStorage()",
    caughtBy: [["runtime/persistence/storage.test.ts", "refuses the keys that a file on disk cannot have", /\+ 'no error'\n- 'InvalidKeyError'/]],
  },
  {
    name: "endless-recorder",
    breaks: "A recorder keeps every tick whatever its bound, as before #61",
    file: "runtime/sim/recording.ts",
    from: "latest = add(applied, latest);\n      drop();",
    to: "latest = add(applied, latest);",
    caughtBy: [[RETENTION, "never holds fewer ticks than asked for, and never many more", /keep 1: 3 at tick 3/]],
  },
  {
    name: "short-recorder",
    breaks: "A recorder drops ticks that it was asked to keep",
    file: "runtime/sim/recording.ts",
    from: "earliest(latest, world.tick - keep)",
    to: "earliest(latest, world.tick)",
    caughtBy: [[RETENTION, "never holds fewer ticks than asked for, and never many more", /keep \d+: \d+ at tick \d+/]],
  },
  {
    name: "partial-as-complete",
    breaks: "A recording does not say that its first ticks were dropped",
    file: "runtime/sim/recording.ts",
    from: "...(partial ? { missing: { from: startTick + 1, to: first } } : {}),",
    to: "",
    caughtBy: [
      [RETENTION, "holds the last ticks in order, says which are missing, and still replays", /undefined/],
      [SEEK, "says when a tick has expired, and how to keep it", /./],
    ],
  },
  {
    name: "shared-history",
    breaks: "A caller can change the recorder through a step result or a recording",
    file: "runtime/sim/recording.ts",
    from: "Object.freeze([...actions])",
    to: "actions",
    caughtBy: [
      [RETENTION, "cannot change what the recorder holds", /./],
      [RETENTION, "cannot change it through a step result either", /./],
    ],
  },
  {
    name: "unchecked-seek",
    breaks: "Seeking with changed rules gives a world that the run never had",
    file: "runtime/sim/seek.ts",
    from: "hashes[tick - first] !== _hashWorld(world)",
    to: "false",
    caughtBy: [[SEEK, "refuses other rules, also when nobody raised the revision", /./]],
  },
  {
    name: "seek-past-physics",
    breaks: "A game beside native physics goes back while its bodies stay",
    file: "runtime/sim/seek.ts",
    from: "if (_physicsWorld.exists) {",
    to: "if (false) {",
    caughtBy: [["runtime/sim/seek-physics.test.ts", "cannot seek or fork while a physics world exists, and nothing changes", /./]],
  },
  {
    name: "lost-lineage",
    breaks: "A branch of a branch forgets the first fork",
    file: "runtime/sim/seek.ts",
    from: "[...parents, entry]",
    to: "[entry]",
    caughtBy: [[SEEK, "writes down where each branch comes from", /./]],
  },
  {
    name: "rules-make-noise",
    breaks: "A rule can play sounds and write saves, so every seek repeats them",
    file: "runtime/sim/rule-scope.ts",
    from: 'refuse(call, "It would happen again',
    to: 'void ("It would happen again',
    caughtBy: [[SEEK, "are refused, because they would repeat on every seek", /./]],
  },
  {
    name: "shared-edge",
    breaks: "The edge between two floors belongs to both",
    file: "runtime/spatial/query.ts",
    from: "x >= area.x0 && x < area.x1",
    to: "x >= area.x0 && x <= area.x1",
    caughtBy: [[SPATIAL, "gives the edge between two floors to one of them", /east/], [CUBES, /random worlds/, /./]],
  },
  {
    name: "touch-collides",
    breaks: "An actor whose head touches the ceiling is stuck in it",
    file: "runtime/spatial/query.ts",
    from: "Math.max(volume.bottom, box.bottom) < Math.min(volume.top, box.top)",
    to: "Math.max(volume.bottom, box.bottom) <= Math.min(volume.top, box.top)",
    caughtBy: [
      [SPATIAL, "lets things touch on every side", /true/],
      // The ruin does not compile with this fault, so its own tests cannot start.
      [LEVEL, "lets solids touch, and lets a block stand in the hole of a floor", /It shares space with/],
    ],
  },
  {
    name: "holes-one-by-one",
    breaks: "Two holes that open an area together leave it blocked",
    file: "runtime/spatial/query.ts",
    from: "_cutOut(area, holes[i]).some((part) => remains(part, holes, i + 1))",
    to: "_cutOut(area, holes[i]).length > 0",
    caughtBy: [[SPATIAL, "count together, also where they overlap", /grate/], [CUBES, /random worlds/, /occupants|clearance/]],
  },
  {
    name: "ties-by-position",
    breaks: "The order of the data decides between equal surfaces",
    file: "runtime/spatial/query.ts",
    from: "return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;",
    to: "return 0;",
    caughtBy: [[SPATIAL, "go by ID in every query, for any order of the data", /B/]],
  },
  {
    name: "far-floor-first",
    breaks: "Clicking a solid upper floor picks the ground behind it",
    file: "runtime/spatial/iso-view.ts",
    from: "b.surface.top - a.surface.top",
    to: "a.surface.top - b.surface.top",
    caughtBy: [[RUIN, "picks the ground through the hole and the upper floor elsewhere", /upper/]],
  },
  {
    name: "height-out-of-order",
    breaks: "The drawing order forgets that something ends below something else, so who walks under a bridge is drawn over it",
    file: "runtime/spatial/iso-stack.ts",
    from: "(a.top - b.bottom) * tileZ);",
    to: "Infinity);",
    caughtBy: [
      [BRIDGE, "look like the three reference frames", /at 0/],
      [LINES_OF_SIGHT, "agree in 80 random worlds", /is drawn before/],
    ],
  },
  {
    name: "holes-drawn-shut",
    breaks: "A floor is drawn over its own holes",
    file: "runtime/spatial/iso-stack.ts",
    from: "flatMap((part) => _cutOut(part, hole))",
    to: "flatMap((part) => hole ? [part] : [])",
    caughtBy: [[STACK, "cuts along the tiles and around holes, and keeps the ID", /8 !== 7/]],
  },
  {
    name: "cuts-the-floor-behind",
    breaks: "The cutaway takes out what is behind an actor, and leaves the roof",
    file: "runtime/spatial/iso-stack.ts",
    from: "facing(part, box, view) > 0",
    to: "facing(part, box, view) < 0",
    caughtBy: [
      [STACK, "opens the bridge over an actor and the wall in front of it, and nothing for one on the bridge", /yard/],
      [LINES_OF_SIGHT, "agree in 80 random worlds", /still hides the hero/],
    ],
  },
  {
    name: "opens-the-floor-underfoot",
    breaks: "The cutaway opens the floor under the hero when someone is behind it",
    file: "runtime/spatial/iso-stack.ts",
    from: "part.top === bottom && _overlap(part.area, area)",
    to: "false && _overlap(part.area, area) && bottom",
    caughtBy: [
      [STACK, "keeps the floor under someone on the bridge, and opens the rest", /./],
      ["demos/two-storey-encounter/encounter-visual.test.ts", "opens the floor before the guard and the bat, but not under the hero", /./],
      ["demos/two-storey-ruin/hunt-visual.test.ts", "opens the floor before the ghoul, but not under the hero", /./],
    ],
  },
  {
    name: "click-behind-the-wall",
    breaks: "A click on the side of a wall selects the floor that the wall hides",
    file: "runtime/spatial/iso-stack.ts",
    from: "if (z < bottom ||",
    to: "if (z < top ||",
    caughtBy: [
      [STACK, "gives what is seen on the sides of a wall, a floor and a hole", /wall 4 3/],
      [LINES_OF_SIGHT, "agree in 80 random worlds", /pickSpots/],
    ],
  },
  {
    name: "pick-by-position",
    breaks: "The order of the data decides which of two equal floors is clicked",
    file: "runtime/spatial/iso-stack.ts",
    from: "b.z - a.z || _byId(a.volume, b.volume)",
    to: "b.z - a.z",
    caughtBy: [[STACK, "gives an edge between two tiles or two floors to one of them, for any order of the data", /a 0 0/]],
  },
  {
    name: "tile-corner-drawn",
    breaks: "The corner of a tile is drawn where old isometric maps draw its middle",
    file: "runtime/spatial/iso-view.ts",
    from: "isoToWorld(x / TILE_UNITS - 0.5, y / TILE_UNITS - 0.5, view)",
    to: "isoToWorld(x / TILE_UNITS, y / TILE_UNITS, view)",
    caughtBy: [[SPATIAL, "draws the middle of each tile where drawIsoTilemap does", /./]],
  },
  {
    name: "bottomless-drop",
    breaks: "A walker falls any distance, whatever it dares",
    file: "runtime/spatial/movement.ts",
    from: "(rise < 0 && -rise <= drop)",
    to: "rise < 0",
    caughtBy: [[NAVIGATION, "lets a walker drop as deep as it dares, and never up", /12 !== 16/], [PUSHED_CUBES, /random levels/, /steps from/]],
  },
  {
    name: "through-the-ceiling",
    breaks: "Going up looks only at the room at the top, so a floor in between does not stop it",
    file: "runtime/spatial/movement.ts",
    from: "low.z < high.z ?",
    to: "false ?",
    caughtBy: [
      [NAVIGATION, "never goes through a floor between two cells at the same XY", /upper/],
      [PUSHED_CUBES, /random levels/, /steps from/],
    ],
  },
  {
    name: "jump-to-the-next-tile",
    breaks: "A step looks only at its end, so a slim actor passes a wall between two tiles",
    file: "runtime/spatial/movement.ts",
    from: "x0: Math.min(from.x0, to.x0)",
    to: "x0: to.x0",
    caughtBy: [[NAVIGATION, "stops a slim actor at a wall between two tiles", /low-wall/], [PUSHED_CUBES, /random levels/, /steps from/]],
  },
  {
    name: "one-way-both-ways",
    breaks: "A one-way connection can be used backwards",
    file: "runtime/spatial/movement.ts",
    from: "(!oneWay && on(from, b)",
    to: "(on(from, b)",
    caughtBy: [[NAVIGATION, "uses a one-way connection only along its path", /16 !== null/], [PUSHED_CUBES, /random levels/, /steps from/]],
  },
  {
    name: "heads-are-floors",
    breaks: "Actors walk on the heads of other actors",
    file: "runtime/spatial/movement.ts",
    from: "heights(here.filter(",
    to: "heights([...here, ...row.obstacles].filter(",
    caughtBy: [[NAVIGATION, "notices blocked stairs, and says which step of an old path is affected", /2 !== 4/]],
  },
  {
    name: "same-place-twice",
    breaks: "The order of the data names a place where two floors have the same height",
    file: "runtime/spatial/movement.ts",
    from: ".sort((a, b) => a.top - b.top || _byId(a, b))",
    to: ".sort((a, b) => a.top - b.top)",
    caughtBy: [
      [MOVEMENT, "treats two names for one place as one place, and answers with the smaller ID", /carpet/],
      [PUSHED_CUBES, /random levels/, /another order/],
    ],
  },
  {
    name: "floor-by-height-only",
    breaks: "A floor can be named after any surface of the same height, so a key on a step is not found by who stands there",
    file: "runtime/spatial/movement.ts",
    from: "if (!flies && !supports(solid, tileArea(gx, gy)))",
    to: "if (false)",
    caughtBy: [
      [MOVEMENT, "takes only the name of a surface under the tile, although another one is as high", /far/],
      [PUSHED_CUBES, /random levels/, /true !== false/],
      [GATEHOUSE, "knows a step by one name only, although the low wall is as high", /low-wall/],
    ],
  },
  {
    name: "line-hits-upper-faces",
    breaks: "A line that only touches the top or the far side of a volume hits it",
    file: "runtime/spatial/trace.ts",
    from: "after: b < a ? 1 : 0",
    to: "after: b < a ? 0 : 1",
    caughtBy: [[TRACE, "touches the south-east edge, which does not", /./], [POINTS, /random worlds/, /./]],
  },
  {
    name: "line-ignores-holes",
    breaks: "A shot through the opening is stopped by the floor around it",
    file: "runtime/spatial/trace.ts",
    from: "if (!holes) return [box];",
    to: "return [box];",
    caughtBy: [[SIGHT, "straight down through the opening, past the bat", /upper/], [POINTS, /random worlds/, /./]],
  },
  {
    name: "blockers-by-position",
    breaks: "The order of the data decides which of two volumes at the same distance is hit first",
    file: "runtime/spatial/trace.ts",
    from: "distance(a.start, b.start) || _byId(a.volume, b.volume)",
    to: "distance(a.start, b.start)",
    caughtBy: [[TRACE, "sorts by distance, then by ID, for any order of the data", /a\.10/]],
  },
  {
    name: "limit-too-large",
    breaks: "Segments are accepted that are too long to compare exactly",
    file: "runtime/spatial/trace.ts",
    from: "TRACE_LIMIT = 2 ** 25",
    to: "TRACE_LIMIT = 2 ** 28",
    caughtBy: [[TRACE, /closest two fractions/, /./]],
  },
  {
    name: "glass-stops-sight",
    breaks: "Everything that stops a projectile stops sight too",
    file: "runtime/spatial/line.ts",
    from: "!volume.passes?.includes(kind)",
    to: "true",
    caughtBy: [[SIGHT, "sees through glass that stops an arrow", /./], [POINTS, /random worlds/, /sight|projectile/]],
  },
  {
    name: "guessed-writer",
    breaks: "An edited world is blamed on the next rule that runs",
    file: "runtime/sim/step.ts",
    from: "    watch?.state(state, null);\n",
    to: "",
    caughtBy: [
      [CHANGES, "a world that was edited between two steps", /reaction:wound|system:heal|action:strike/],
      [CHANGES, "an object edited in place, also while an action is looked at", /./],
    ],
  },
  {
    name: "unnoticed-edit",
    breaks: "A trace holds the live objects, so an edit inside one is not seen",
    file: "runtime/sim/trace.ts",
    from: "if (!_isObject(value) || settled.has(value)) return value;",
    to: "if (value !== settled) return value;",
    caughtBy: [[CHANGES, "an object edited in place, also while an action is looked at", /./]],
  },
  {
    name: "refused-action-blamed",
    breaks: "A change is put down to the action at the same place in the list, which was refused",
    file: "runtime/sim/trace.ts",
    from: "refused.filter((other) => other < index).length",
    to: "0",
    caughtBy: [[CHANGES, "leaves out refused actions and says which of several did it", /./]],
  },
  {
    name: "dropped-means-unchanged",
    breaks: "A tick that the trace no longer has is explained as one without changes",
    file: "runtime/sim/trace.ts",
    from: "tick >= first && tick <= latest.tick",
    to: "tick <= latest.tick",
    caughtBy: [[CHANGES, "a tick that was dropped, not played or before the start", /complete/]],
  },
  {
    name: "endless-trace",
    breaks: "A trace keeps every write whatever its bound",
    file: "runtime/sim/trace.ts",
    from: 'while (limit !== "all" && held > limit)',
    to: "while (false)",
    caughtBy: [
      [CHANGES, "never holds more than asked for, not even within one tick", /held/],
      [CHANGES, "a tick that was dropped, not played or before the start", /./],
    ],
  },
  {
    name: "mixed-traces",
    breaks: "After a rewind, a trace still has the ticks of the future that was left",
    file: "runtime/sim/trace.ts",
    from: "if (!latest || (world !== latest && (known.has(world) || world.tick !== latest.tick)))",
    to: "if (!latest)",
    caughtBy: [[CHANGES, "what came before a rewind or another run", /./]],
  },
  {
    name: "traced-game-differs",
    breaks: "A traced step does something else than a plain one",
    file: "runtime/sim/trace.ts",
    from: "_watchedStep(played, world, actions, {",
    to: "_watchedStep(played, world, [...actions].reverse(), {",
    caughtBy: [[CHANGES, "in random games, with dice, shuffles and refused actions", /./]],
  },
  {
    name: "explained-by-other-rules",
    breaks: "A tick that these rules play differently is explained anyway",
    file: "runtime/sim/trace.ts",
    from: "if (difference) {",
    to: "if (false) {",
    caughtBy: [[CHANGES, "refuses another revision and rules that play it differently", /none/]],
  },
  {
    name: "unverified-explanation",
    breaks: "An explanation is called complete although the recording has nothing to compare with",
    file: "runtime/sim/trace.ts",
    from: "if (hashes || checkpoints.some((checkpoint) => checkpoint.tick === tick))",
    to: "if (true)",
    caughtBy: [[CHANGES, "does not claim more than the recording can show", /complete/]],
  },
  {
    name: "stale-rule-trusted",
    breaks: "A rule with another text on the same line passes as the one that ran",
    file: "runtime/sim/trace.ts",
    from: 'found.code !== code ? [{ by, reason: "changed", was, now }] : ',
    to: "",
    caughtBy: [[CHANGES, "are named, whether they moved, changed or are gone", /moved/]],
  },
  {
    name: "tests-look-complete",
    breaks: "A list of tests does not say that others can fail too",
    file: "runtime/agent/queries.ts",
    from: 'selection: "approximate", note: TEST_NOTE,',
    to: 'selection: "approximate", note: "",',
    caughtBy: [[QUESTIONS, "still warns about tests when it knows none", /run all of them/]],
  },
  {
    name: "list-field-without-a-hint",
    breaks: "A question about guards.notice does not say that the field is guards[*].notice",
    file: "runtime/agent/queries.ts",
    from: 'other.replaceAll("[*]", "") === field',
    to: "false",
    caughtBy: [[QUESTIONS, "with a mistake is refused, with what is wrong", /Did you mean/]],
  },
  {
    name: "missing-field-never-changed",
    breaks: "explain answers for a misspelled field that it never changed",
    file: "runtime/agent/ask.ts",
    from: 'if (typeof at !== "number") mustExist(field, endOf(from, run));',
    to: "",
    caughtBy: [[QUESTIONS, "with a mistake is refused, with what is wrong", /200 !== 422/]],
  },
  {
    name: "missing-image-is-invisible",
    breaks: "A page shows nothing where an image could not be loaded",
    file: "runtime/browser/host.ts",
    from: "if (sampling.srgb) renderer.addPixels(id, MISSING, sampling);",
    to: "",
    caughtBy: [[BROWSER, "shows a missing image in pink, and a missing normal map not at all", /./]],
  },
  {
    name: "soft-edges-cut",
    breaks: "A page cuts the soft edges of a sprite with a depth",
    file: "runtime/browser/plan.ts",
    from: "soft.has(ints[at]) || blend",
    to: "blend",
    caughtBy: [[BROWSER, "draw sprites with a depth over those without one, first those that are cut out", /./]],
  },
  {
    name: "smooth-holes-are-hard",
    breaks: "A page forgets that smooth sampling makes soft pixels at the edge of a hole",
    file: "runtime/browser/renderer.ts",
    from: "(smooth || rgba[at] > 0)",
    to: "rgba[at] > 0",
    caughtBy: [[BROWSER, "are soft if a sample of the texture can be partly transparent", /./]],
  },
  {
    name: "copied-means-unused",
    breaks: "A rule that copied the object around a field is not mentioned",
    file: "runtime/agent/queries.ts",
    from: "else if (!possible.has(by))",
    to: "else if (false)",
    caughtBy: [[QUESTIONS, "follows armor over the hit to HP and everything behind it, nearest first", /action:stab/]],
  },
  {
    name: "cut-in-silence",
    breaks: "A list is cut without a count of what is missing",
    file: "runtime/agent/queries.ts",
    from: "if (list.length > limit) more[name] = list.length - limit;",
    to: "",
    caughtBy: [[QUESTIONS, "says how much a limit cut, and keeps what is unknown about the whole game", /./]],
  },
  {
    name: "no-reader-means-unused",
    breaks: "A field that nobody was seen to read looks unused",
    file: "runtime/agent/queries.ts",
    from: 'const unseen: Unknown = "field" in target &&',
    to: "const unseen: Unknown = false &&",
    caughtBy: [[QUESTIONS, "does not take a field without readers for unused", /That does not mean that none does/]],
  },
  {
    name: "filter-in-silence",
    breaks: "A narrowed impact looks like the whole one",
    file: "runtime/agent/queries.ts",
    from: "const narrowed = paths ?",
    to: "const narrowed = false ?",
    caughtBy: [[QUESTIONS, "follows only the chosen fields, and says so", /were not followed/]],
  },
  {
    name: "guessed-target",
    breaks: "A name that fits several things is taken for the first one",
    file: "runtime/agent/ask.ts",
    from: "if (found.length > 1) {",
    to: "if (false) {",
    caughtBy: [[QUESTIONS, "with a mistake is refused, with what is wrong", /200 !== 422/]],
  },
  {
    name: "unknown-field-unwritten",
    breaks: "A misspelt field is said to have no writers",
    file: "runtime/agent/ask.ts",
    from: "      mustExist(field, world().state);",
    to: "",
    caughtBy: [[QUESTIONS, "with a mistake is refused, with what is wrong", /200 !== 422/]],
  },
  {
    name: "frame-of-another-past",
    breaks: "A tick is said to be on a frame that showed another world",
    file: "runtime/agent/ask.ts",
    from: "entry.world.tick === tick && !_worldDifference(wanted, entry.world)",
    to: "entry.world.tick === tick",
    caughtBy: [[QUESTIONS, "are not those of the same tick before a rewind", /null/]],
  },
  {
    name: "hidden-frame-seen",
    breaks: "Frames that an agent played hidden look like shown ones",
    file: "runtime/agent/ask.ts",
    from: "...(found.hidden ? { hidden: true } : {})",
    to: "",
    caughtBy: [[QUESTIONS, "say when an agent played them hidden", /hidden/]],
  },
  {
    name: "unrecorded-change",
    breaks: "A live world that something else changed is explained as if its recording were right",
    file: "runtime/agent/ask.ts",
    from: "hash !== undefined && hash !== _hashWorld(world())",
    to: "false",
    caughtBy: [[QUESTIONS, "notices that the live world is not the recorded one", /not recorded/]],
  },
  {
    name: "question-reads-clock",
    breaks: "Evidence and views can read the keyboard or draw while a question is answered",
    file: "runtime/agent/ask.ts",
    from: "return known ??= _asRule(() => {",
    to: "return known ??= ((run) => run())(() => {",
    caughtBy: [[QUESTIONS, "refuses evidence that would touch the screen or the clock", /isKeyPressed/]],
  },
  {
    name: "foliage-takes-space",
    breaks: "Decoration is part of the space that rules use",
    file: "runtime/spatial/level.ts",
    from: "  return {\n    space,\n",
    to: "  return {\n    space: { ...space, solids: [...space.solids, ...decoration.map(({ id, density }) => ({ id, area: tileArea(9, 9), bottom: 0, top: 1 + density }))] },\n",
    caughtBy: [[RUIN_LEVEL, "changes neither the layout, nor the encounters, nor the dice", /ferns/]],
  },
  {
    name: "foliage-reshuffled",
    breaks: "Another density gives another arrangement, not more or fewer pieces",
    file: "runtime/spatial/decoration.ts",
    from: "const rng = streamOf(source);",
    to: "const rng = streamOf({ ...source, id: source.id + source.density });",
    caughtBy: [[LEVEL, "adds pieces for a higher density and moves none", /./]],
  },
  {
    name: "shared-foliage-stream",
    breaks: "All layers of decoration use the same random stream",
    file: "runtime/spatial/decoration.ts",
    from: "[...id].reduce(",
    to: "[...id.slice(0, 0)].reduce(",
    caughtBy: [[LEVEL, "does not depend on other layers, and differs from them", /not/]],
  },
  {
    name: "foliage-on-everything",
    breaks: "Decoration that runs out of space goes on tiles that are taken",
    file: "runtime/spatial/decoration.ts",
    from: "all.filter(isFree)",
    to: "all",
    caughtBy: [
      [LEVEL, "stops when the space runs out, and says how many it wanted", /density/],
      [RUIN_LEVEL, "stops at the last free tile of each floor", /25/],
    ],
  },
  {
    name: "overlap-in-a-hole",
    breaks: "The holes of the later of two solids are taken for solid",
    file: "runtime/spatial/level.ts",
    from: "holes: [...a.holes ?? [], ...b.holes ?? []]",
    to: "holes: a.holes ?? []",
    caughtBy: [[LEVEL, "makes one floor for each room, one solid for each kind of wall, and the blocks", /"cellar.bars": It shares space with "cellar.wall"/]],
  },
  {
    name: "problem-in-level-tiles",
    breaks: "A problem gives a tile of the level, which is not where the source says it",
    file: "runtime/spatial/level.ts",
    from: "[tile.gx - gx, tile.gy - gy]",
    to: "[tile.gx, tile.gy]",
    caughtBy: [[LEVEL, "finds a block in a wall, at the first tile that both take up", /./]],
  },
  {
    name: "stairs-with-a-gap",
    breaks: "Stairs whose steps are not side by side are accepted",
    file: "runtime/spatial/level.ts",
    from: 'return "they have no tiles side by side"',
    to: "return null",
    caughtBy: [[RUIN_LEVEL, "reports stairs in the wrong order", /side by side/]],
  },
  {
    name: "locked-in",
    breaks: "An exit that the walker cannot reach is accepted",
    file: "runtime/spatial/level.ts",
    from: "spotIn(roomOf(exit.room), exit)).found",
    to: "spotIn(roomOf(exit.room), exit)).truncated && false",
    caughtBy: [[LEVEL, "finds stairs that lead only out", /unreachable-exit/]],
  },
  {
    name: "dangling-room",
    breaks: "The room of an object is not checked",
    file: "runtime/spatial/level.ts",
    from: "if (!rooms.some((room) => room.id === origin.room))",
    to: "if (false)",
    caughtBy: [[LEVEL, "finds a block in a room that does not exist", /undefined/]],
  },
  {
    name: "rule-runs-differently",
    breaks: "The transfer adds as if numbers had 32 bits. The proof is about the rule, so it still holds",
    file: "demos/verified-transfer/interpret.ts",
    from: "add: (a, b) => exact(a + b)",
    to: "add: (a, b) => exact((a + b) | 0)",
    caughtBy: [[TRANSFER, "does the same as plain code at the edges of 32 bits", /2147483647/]],
  },
  {
    name: "unknown-is-proved",
    breaks: "A solver that gives up counts as one that found nothing wrong",
    file: "demos/verified-transfer/prove.ts",
    from: 'if (said === "sat" || said === "unsat") return said;',
    to: 'if (said === "sat" || said === "unsat") return said;\n    if (said === "unknown") return "unsat";',
    caughtBy: [[TRANSFER, "proves nothing after a timeout, an unknown, an error or silence", /inconclusive/]],
  },
  {
    name: "other-code-is-proved",
    breaks: "An action without its guards counts as made from the rule",
    file: "demos/verified-transfer/interpret.ts",
    from: "return rule && args && available && rules.get(args) === rule && rules.get(available) === rule ? rule : null;",
    to: "return rule ?? null;",
    caughtBy: [[TRANSFER, "says nothing about code that the rule does not describe", /unsupported/]],
  },
  {
    name: "sheet-published-last",
    breaks: "The module of a new asset build is written before the sheets that it names",
    file: "runtime/assets/build.ts",
    from: "  for (const { file, sheet } of newSheets) log.write(file, sheet);\n",
    to: "  log.write(`built/${id}.ts`, moduleText(definition, manifestPath));\n  for (const { file, sheet } of newSheets) log.write(file, sheet);\n",
    caughtBy: [[ASSETS, "leaves a whole build behind, wherever the disk fails", /write \d/]],
  },
  {
    name: "unchecked-sprites-published",
    breaks: "An asset build with a wrong attachment or pivot replaces the last valid one",
    file: "runtime/assets/build.ts",
    from: "for (const [name, sprite] of Object.entries(manifest.sprites)) problems.push(...spriteProblems(name, sprite, manifest, images));",
    to: "",
    caughtBy: [
      [ASSETS, "refuses an attachment outside the frame and keeps the last build", /expected .*outside the 4 x 4 frame.*, got \[\]/],
      [ASSETS, "refuses feet that leave the ground in one frame and keeps the last build", /expected .*feet end at y 3.*, got \[\]/],
    ],
  },
  {
    name: "shared-padding",
    breaks: "The last frame of a row has no padding at the edge of the sheet",
    file: "runtime/assets/sheet.ts",
    from: "const [stepX, stepY] = [frame.w + 2 * padding, frame.h + 2 * padding];",
    to: "const [stepX, stepY] = [frame.w + padding, frame.h + padding];",
    caughtBy: [[ASSETS, "has every frame at the place that the definition gives", /closer than 1 pixels to the edge/]],
  },
  {
    name: "everything-rebuilt",
    breaks: "Every sheet depends on all sources, so one change makes all of them again",
    file: "runtime/assets/build.ts",
    from: "const key = files.hash(JSON.stringify([COMPILER, name, frame, padding, layout, parts]));",
    to: "const key = files.hash(JSON.stringify([COMPILER, name, frame, padding, layout, parts, Object.values(images).map(files.hash)]));",
    caughtBy: [[ASSETS, "makes only what depends on the changed file", /sheet emissive/]],
  },
  {
    name: "stale-image-kept",
    breaks: "A generated image is used again after its settings changed",
    file: "runtime/assets/build.ts",
    from: "if (untouched && record.key === work.key) {",
    to: "if (untouched) {",
    caughtBy: [
      [ASSETS, "makes only what depends on the changed file", /./],
      [ASSETS, "has to run again when its input or settings change", /./],
    ],
  },
  {
    name: "hand-edit-overwritten",
    breaks: "A build replaces a generated image that someone edited by hand",
    file: "runtime/assets/build.ts",
    from: "if (stored && !untouched && files.hash(stored) !== files.hash(image)) throw new AssetError([edited(id, path)]);",
    to: "",
    caughtBy: [[ASSETS, "are not lost when someone edits the generated file itself", /./]],
  },
  {
    name: "stale-fix-applied",
    breaks: "A manual fix is applied in silence to a cell that it was not made for",
    file: "runtime/assets/build.ts",
    from: "if (fix.replaces !== current) {",
    to: "if (!fix.file) {",
    caughtBy: [[ASSETS, "stop the build when the cell below them changes", /./]],
  },
  {
    name: "flipped-off-the-pivot",
    breaks: "A flipped sprite is mirrored around its center, so it jumps when it turns",
    file: "runtime/rendering/atlas.ts",
    from: "return { x: flipX ? 1 - x : x, y: flipY ? 1 - y : y };",
    to: "return { x, y };",
    caughtBy: [
      [ATLAS, "puts the pivot at the position, also when flipped and scaled", /94/],
      [KNIGHT, "hits with the blade in front of it, only while the sword is forward", /./],
    ],
  },
  {
    name: "feet-not-compared",
    breaks: "A generated frame whose feet leave the ground looks as good as the hand-made one",
    file: "runtime/assets/compare.ts",
    from: "footY: mine.y - theirs.y,",
    to: "footY: 0,",
    caughtBy: [[COMPARE, "counts lost, added and recolored pixels, and feet that slide and lift", /footY/]],
  },
  {
    name: "same-name-same-promise",
    breaks: "A promise that kept its name counts as unchanged",
    file: "scripts/promises/inventory.ts",
    from: 'valueChanges(name, "", old[key], now[key])',
    to: "[] as Change[]",
    caughtBy: [
      [PROMISES, "shows a promise that applies to fewer cases, although its name and revision are the same", /0 !== 2/],
      [PROMISES, "tells a lower bound from a higher one", /0 !== 1/],
    ],
  },
  {
    name: "removed-promise-unseen",
    breaks: "Only what is there now is compared, so a removed promise goes unnoticed",
    file: "scripts/promises/inventory.ts",
    from: "Object.keys({ ...old, ...now })",
    to: "Object.keys(now)",
    caughtBy: [[PROMISES, "names a promise that was removed, and the check that lost it", /1 !== 2/]],
  },
  {
    name: "assumption-is-progress",
    breaks: "A new assumption is listed as something that was only added",
    file: "scripts/promises/inventory.ts",
    from: 'field === "assumptions" || ',
    to: "",
    caughtBy: [[PROMISES, "shows assumptions that came and went", /more: .*added to assumptions/]],
  },
  {
    name: "stale-proof-counts",
    breaks: "A proof still counts after the files that it is about changed",
    file: "scripts/promises/sources.mjs",
    from: "hashes[file] !== now[file]",
    to: "false",
    caughtBy: [[PULL_REQUEST, "that weakens promises fails, and still asks for a review once the copy is written", /removed from results/]],
  },
  {
    name: "unfinished-check-accepted",
    breaks: "The result of a check that ran out of time can be written as reviewed",
    file: "scripts/check-promises.mjs",
    from: "const report = run();\n    assertPassed(report);",
    to: "const report = run();",
    caughtBy: [[PULL_REQUEST, "cannot accept a check that ran out of time, or a proof without its evidence", /card-battler-random-play/]],
  },
  {
    name: "reload-restarts-dice",
    breaks: "New code goes on with the random cursor of a new game",
    file: "runtime/agent/reload.ts",
    from: "rng: _seal(kept.rng), state:",
    to: "rng: config.world().rng, state:",
    caughtBy: [[RELOAD, "goes on at the same tick with the same random draws", /rng|s0/]],
  },
  {
    name: "reload-skips-checks",
    breaks: "New code goes on from a state that its own checks refuse",
    file: "runtime/agent/reload.ts",
    from: "createSaveStore<unknown>({ ...saves, storage, prefix: \"\" })",
    to: "createSaveStore<unknown>({ version, migrations: saves.migrations, storage, prefix: \"\" })",
    caughtBy: [[RELOAD, "refuses a state that the checks or invariants of the new code reject", /it was accepted/]],
  },
  {
    name: "reload-hides-new-field",
    breaks: "A field that the state got under the same version is missing after a reload, and nobody says so",
    file: "runtime/agent/reload.ts",
    from: "if (old === undefined) return `${path} is new`;",
    to: "if (old === undefined) return null;",
    caughtBy: [
      [RELOAD, "refuses a state with another shape under the same version, and names the field", /it was accepted/],
      [RELOAD, "knows a changed shape also when the game registered again later on", /it was accepted/],
    ],
  },
  {
    name: "reload-breaks-invariant",
    breaks: "New code goes on from a world that breaks one of its invariants",
    file: "runtime/agent/reload.ts",
    from: "if (broken) throw",
    to: "if (false) throw",
    caughtBy: [[RELOAD, "refuses a state that the checks or invariants of the new code reject", /it was accepted/]],
  },
  {
    name: "loaded-state-unchecked",
    breaks: "A save that breaks an invariant of the game loads, and nobody is told",
    file: "runtime/sim/invariants.ts",
    from: "if (problem) throw new Error(problem);",
    to: "",
    caughtBy: [
      [INVARIANTS, "keeps a save that breaks an invariant from loading, and from being written", /./],
      [GATEHOUSE_SAVES, "neither loads nor saves a state that breaks a promise", /./],
    ],
  },
  {
    name: "reload-not-verified",
    breaks: "A game that drops the kept world counts as going on",
    file: "runtime/agent/reload.ts",
    from: "if (_hashWorld(config.world()) !== _hashWorld(world)) {",
    to: "if (false) {",
    caughtBy: [[RELOAD, "notices when the world did not become the live one", /.*/]],
  },
  {
    name: "branches-from-elsewhere",
    breaks: "The two branches do not start in the shared world",
    file: "runtime/testing/branches.ts",
    from: "fork(parent, from, plan.tick, name)",
    to: "fork(parent, from, plan.tick - 1, name)",
    caughtBy: [[ENCOUNTER_BRANCHES, "finds no difference between the usual rules and themselves, or the run that they came from", /.*/]],
  },
  {
    name: "difference-reported-late",
    breaks: "The first tick that differs is passed over",
    file: "runtime/testing/branches.ts",
    from: "if (_hashWorld(a[i]) === _hashWorld(b[i])) continue;",
    to: "if (i < 2 || _hashWorld(a[i]) === _hashWorld(b[i])) continue;",
    caughtBy: [[ENCOUNTER_BRANCHES, "shows that a skeleton with short sight does not follow at turn 3", /4/]],
  },
  {
    name: "refused-input-unreported",
    breaks: "An input that one branch refused leaves no reason",
    file: "runtime/testing/branches.ts",
    from: "refused.push(...result.rejected",
    to: "[].push(...result.rejected",
    caughtBy: [[ENCOUNTER_BRANCHES, "records an input that only one branch refuses, and how that branch went on", /.*/]],
  },
  {
    name: "control-not-played",
    breaks: "Rules that do not repeat themselves are compared as if they did",
    file: "runtime/testing/branches.ts",
    from: "[a.worlds, again.worlds]",
    to: "[a.worlds, a.worlds]",
    caughtBy: [[BRANCHES, "say that the control failed when the same rules do not play the same twice", /.*/]],
  },
  {
    name: "manifest-place-unchecked",
    breaks: "Manifests whose branches part elsewhere count as reproduced",
    file: "runtime/testing/branches.ts",
    from: "if (JSON.stringify(saved) !== JSON.stringify(place(first))) {",
    to: "if (false) {",
    caughtBy: [[BRANCHES, "are refused when the rules, the files or the place where they part changed", /Missing expected exception/]],
  },
  {
    name: "branch-steps-stay-in-parent",
    breaks: "Steps of a branch stay in the game that waited",
    file: "runtime/agent/branches.ts",
    from: "    recorder.rewind(world);\n",
    to: "",
    caughtBy: [[BRANCH_SESSION, "takes back steps that a wrong commit put into the game that waits", /.*/]],
  },
  {
    name: "branch-overwrites-save",
    breaks: "A branch can write over the save files of the game that waits",
    file: "runtime/persistence/file-storage.ts",
    from: "if (_branchScope.live === null) return;",
    to: "if (true) return;",
    caughtBy: [[BRANCH_SESSION, "keeps the save files of the game that waits", /.*/]],
  },
  {
    name: "reload-drops-parent",
    breaks: "A reload during a branch loses the game that waits",
    file: "runtime/agent/reload.ts",
    from: "if (branch) throw new BusyError",
    to: "if (false) throw new BusyError",
    caughtBy: [[BRANCH_SESSION, "refuses a reload, which would lose the game that waits", /.*/]],
  },
  {
    name: "browser-press-lost",
    breaks: "A key or click that ends before the next frame does nothing in a browser",
    file: "runtime/browser/input.ts",
    from: "KeyEvent): void {\n    this.#held.delete(code);",
    to: "KeyEvent): void {\n    this.#held.delete(code);\n    this.#pressed.clear();",
    caughtBy: [[BROWSER, "sees a press that ended before the frame", /a/]],
  },
  {
    name: "browser-key-stuck",
    breaks: "A key that is released with another name than it was pressed stays down",
    file: "runtime/browser/input.ts",
    from: "this.#held.set(event.code, names);",
    to: "this.#held.set(event.key, names);",
    caughtBy: [[BROWSER, "does not leave a key down when Shift changes in between", /a/]],
  },
  {
    name: "browser-button-stuck",
    breaks: "A button on the screen stays down after the finger has left it",
    file: "runtime/browser/input.ts",
    from: "&& !codes.includes(code)) this.#held.delete(code);",
    to: "&& false) this.#held.delete(code);",
    caughtBy: [[BROWSER, "holds a key until the last finger leaves it, and all keys of a finger until it moves on", /./]],
  },
  {
    name: "browser-small-picture-missed",
    breaks: "Taps and clicks land beside their target where the picture is made smaller",
    file: "runtime/browser/input.ts",
    from: "this.#mouse = { x: (clientX - left) / scale,",
    to: "this.#mouse = { x: clientX - left,",
    caughtBy: [[BROWSER, "counts in the units of the game where the picture is made smaller", /./]],
  },
  {
    name: "browser-cross-doubles",
    breaks: "A thumb between two directions walks two steps in a turn-based game",
    file: "runtime/browser/controls.ts",
    from: "const least = diagonals ? DIAGONAL : 1;",
    to: "const least = DIAGONAL;",
    caughtBy: [[BROWSER, "holds the nearest direction, and nothing in the middle or outside", /./]],
  },
  {
    name: "browser-gamepad-repeats",
    breaks: "A held button of a gamepad is pressed again in every frame",
    file: "runtime/browser/gamepad.ts",
    from: "down.filter((name) => !before.has(name))",
    to: "down",
    caughtBy: [[BROWSER, "has the names of the Xbox layout, and presses once", /./]],
  },
  {
    name: "stick-to-the-left-goes-right",
    breaks: "A stick that is pushed to the left moves the player to the right",
    file: "runtime/input/actions.ts",
    from: "Math.max(0, p.getGamepadAxis(source.axis) * source.direction)",
    to: "p.getGamepadAxis(source.axis)",
    caughtBy: [["runtime/input/actions.test.ts", "is from 0 to 1, whichever way a stick is pushed", /./]],
  },
  {
    name: "stick-pressed-in-every-frame",
    breaks: "A stick that is held moves the mark of a menu in every frame",
    file: "runtime/host/frame.ts",
    from: "  before = input;\n",
    to: "",
    caughtBy: [[HOST, "presses an action once when a stick is pushed, until it has come back", /./]],
  },
  {
    name: "unknown-binding-is-a-key",
    breaks: "A misspelled button in an input map is taken for a key that nobody can press",
    file: "runtime/input/actions.ts",
    from: "if (_isKeyName(name)) return;",
    to: "return;",
    caughtBy: [["runtime/input/actions.test.ts", "refuses a name that no key or button has, and says which there are", /./]],
  },
  {
    name: "finger-takes-the-place-of-another",
    breaks: "A new finger gets the name of one that was lifted, so a stick on the screen jumps to a button",
    file: "runtime/browser/input.ts",
    from: "id: ++this.#fingers,",
    to: "id: identifier + 1,",
    caughtBy: [[BROWSER, "sees a tap that ended before the frame, and never gives two fingers one name", /./]],
  },
  {
    name: "browser-tap-lost",
    breaks: "A tap that ends before the next frame does nothing in a browser",
    file: "runtime/browser/input.ts",
    from: "!(seen && lifted)",
    to: "!lifted",
    caughtBy: [[BROWSER, "sees a tap that ended before the frame, and never gives two fingers one name", /./]],
  },
  {
    name: "browser-order-of-calls-lost",
    breaks: "An image that was loaded later covers what the game draws on it",
    file: "runtime/browser/plan.ts",
    from: '(a.state.phase === "cutout" ? byState(a, b) : 0)',
    to: "byState(a, b)",
    caughtBy: [[BROWSER, "follow layers, then the order in which the game draws, and put shapes on top of their layer", /./]],
  },
  {
    name: "layer-rounded",
    breaks: "Layers such as 160.01 and 160.02 are the same one, without a word",
    file: "runtime/host/frame.ts",
    from: "if (Number.isInteger(layer)) return layer;",
    to: "return layer;",
    caughtBy: [[HOST, "is a whole number for everything that is drawn, and nothing of a refused draw is left", /./]],
  },
  {
    name: "touch-button-without-key",
    breaks: "A button on the screen takes the first binding of its action, which may be a gamepad",
    file: "runtime/input/touch.ts",
    from: 'found.sources.find((each) => each.type === "key")',
    to: "found.sources[0] as { key: string } | undefined",
    caughtBy: [["runtime/input/touch.test.ts", "gives each button the first key of its action, until it is set again", /./]],
  },
  {
    name: "browser-depth-ignored",
    breaks: "All sprites with a depth are equally near in a browser",
    file: "runtime/browser/plan.ts",
    from: "item.depth = (i + 1) / DEPTH_STEPS;",
    to: "item.depth = 1 / DEPTH_STEPS;",
    caughtBy: [[BROWSER, "draw sprites with a depth over those without one, first those that are cut out", /./]],
  },
  {
    name: "browser-mask-too-late",
    breaks: "A mask limits nothing in a browser, because it is drawn after what it should limit",
    file: "runtime/browser/plan.ts",
    from: "step.batches.unshift(",
    to: "step.batches.push(",
    caughtBy: [[BROWSER, "put a mask into the stencil before what it limits", /./]],
  },
  {
    name: "browser-masks-mixed",
    breaks: "Two masks share a stencil, so draws show where either of them is",
    file: "runtime/browser/plan.ts",
    from: "item.mask !== step.mask)",
    to: "false)",
    caughtBy: [[BROWSER, "hold one mask at a time, and draw it again when another was in between", /./]],
  },
  {
    name: "browser-shape-layers-mixed",
    breaks: "Shapes under and over a sprite share a layer, so one of them is drawn in the place of the other",
    file: "runtime/browser/plan.ts",
    from: "step.hasShapes && !isNextShape",
    to: "false",
    caughtBy: [[BROWSER, "draw shapes into one layer at a time, so a step has one batch of them", /./]],
  },
  {
    name: "browser-mesh-garbled",
    breaks: "A mesh is drawn with its ID as a texture coordinate",
    file: "runtime/browser/plan.ts",
    from: "state!.mesh ? [0, 0, 1, 1]",
    to: "false ? [0, 0, 1, 1]",
    caughtBy: [[BROWSER, "know which mesh to draw, and where its vertices are", /./]],
  },
  {
    name: "browser-new-draw-silent",
    breaks: "A kind of draw that a browser host has never heard of disappears without a word",
    file: "runtime/browser/unsupported.ts",
    from: "check(draws, PASS_FIELDS",
    to: "check({}, PASS_FIELDS",
    caughtBy: [[BROWSER, "names assets, draws and sounds that it has never heard of", /smoke/]],
  },
  {
    name: "browser-new-light-silent",
    breaks: "A kind of light that a browser host has never heard of shines nowhere without a word",
    file: "runtime/browser/unsupported.ts",
    from: "  check(frame.lighting, LIGHTING_FIELDS",
    to: "  check({}, LIGHTING_FIELDS",
    caughtBy: [[BROWSER, "says once what it cannot do, and goes on", /fog/]],
  },
  {
    name: "browser-gi-zoom",
    breaks: "Global illumination in a browser gets brighter with the zoom",
    file: "runtime/browser/radiance.ts",
    from: "scene[at] += r * intensity / zoom;",
    to: "scene[at] += r * intensity;",
    caughtBy: [[BROWSER, "has emission and what stops light, for each pixel of the view", /./]],
  },
  {
    name: "browser-sdf-garbled",
    breaks: "An SDF expression with a dollar sign is replaced by something else",
    file: "runtime/browser/sdf.ts",
    from: "() => shape.expr",
    to: "shape.expr",
    caughtBy: [[BROWSER, "has the expression as it is, and numbers as Rust writes them", /the expression was changed/]],
  },
  {
    name: "browser-shaders-old",
    breaks: "A shader of the native renderer changes, and browser builds keep the old one",
    file: "core/src/renderer/shaders/geom.wgsl",
    from: "    out.color = vec4<f32>(to_linear(vertex.color.rgb), vertex.color.a);",
    to: "    out.color = vertex.color;",
    caughtBy: [[BROWSER_BUILD, "is up to date", /generate-native\.mjs/]],
  },
  {
    name: "browser-publishes-anything",
    breaks: "A build publishes files from outside the project",
    file: "runtime/browser/build.mjs",
    from: "if (!inside(loaded[i], project))",
    to: "if (false)",
    caughtBy: [[BROWSER_BUILD, "refuses a game that loads what is not there, or lies outside", /Missing expected exception/]],
  },
  {
    name: "browser-saves-shared",
    breaks: "Two games on one site list each other's saves",
    file: "runtime/browser/storage.ts",
    from: ".filter((key) => key.startsWith(prefix))",
    to: "",
    caughtBy: [[BROWSER, "are apart from other games of the same site", /./]],
  },
  {
    name: "browser-agent-shipped",
    breaks: "Players get the agent protocol, which can change the game",
    file: "runtime/browser/probe.mjs",
    from: 'mode === "public" && ',
    to: "false && ",
    caughtBy: [[BROWSER_BUILD, "leaves out the agent and the test tools, unless it is for debugging", /engine\/agent/]],
  },
  {
    name: "browser-unsupported-built",
    breaks: "A game that a browser cannot show is packaged without a word",
    file: "runtime/browser/build.mjs",
    from: "if (refused.length) {",
    to: "if (false) {",
    caughtBy: [[BROWSER_BUILD, "stops at what a browser cannot show, until that is allowed", /Missing expected exception/]],
  },
  {
    name: "wrong-weights-accepted",
    breaks: "A vertex whose weights do not add up to 1 is accepted, so it lags behind its bones",
    file: "runtime/rig/compile.ts",
    from: "if (valid && Math.abs(sum - 1) > WEIGHT_TOLERANCE) report(",
    to: "if (false) report(",
    caughtBy: [[RIG, "says which triangles and weights are wrong", /add up to 0\.9/]],
  },
  {
    name: "bones-in-a-circle",
    breaks: "Bones that hang on each other in a circle are not reported",
    file: "runtime/rig/compile.ts",
    from: "if (parents.get(path.at(-1)) !== id || inCircle.has(id)) return;",
    to: "if (true) return;",
    caughtBy: [[RIG, "says which bones are missing, repeated or in a circle", /a -> c -> b -> a/]],
  },
  {
    name: "sword-not-mirrored",
    breaks: "What a mirrored character holds turns the wrong way",
    file: "runtime/rig/pose.ts",
    from: "rotation: rotation + (flipX ? -angle : angle), scale, flipX,",
    to: "rotation: rotation + angle, scale, flipX,",
    caughtBy: [
      [RIG, "mirrors, scales and turns the socket", /./],
      [RIG, "holds a sword where the drawn hand is, in any pose", /./],
    ],
  },
  {
    name: "blend-keeps-old-pose",
    breaks: "A bone that only the old motion moves stays there after the blend",
    file: "runtime/rig/pose.ts",
    from: "to[bone]?.[channel] ?? rest];",
    to: "to[bone]?.[channel] ?? from[bone]?.[channel] ?? rest];",
    caughtBy: [[RIG, "goes from the attack to idling, and to rest where idling says nothing", /./]],
  },
  {
    name: "mesh-uploaded-every-frame",
    breaks: "Every draw loads the triangles of a mesh again",
    file: "runtime/rendering/mesh.ts",
    from: "if (id === undefined) loaded.set(",
    to: "if (true) loaded.set(",
    caughtBy: [
      [MESH, "loads a mesh once, however often it is drawn", /./],
      [RIG, "bring only new positions when they move", /./],
    ],
  },
  {
    name: "meshes-share-vertices",
    breaks: "Every deformed mesh of a frame is drawn with the vertices of the first one",
    file: "runtime/rendering/mesh.ts",
    from: "first = start / 2 + 1;",
    to: "first = 1;",
    caughtBy: [[MESH, "keeps the vertices of each draw apart, in every place that can be drawn into", /./]],
  },
  {
    name: "gatehouse-gate-without-key",
    breaks: "The hero leaves the gatehouse without the key",
    file: "demos/two-storey-encounter/encounter.ts",
    from: 'return state.key === "hero" || "The gate is locked, and the hero does not have the key";',
    to: "return true;",
    caughtBy: [
      [GATEHOUSE, "keeps the gate shut without the key", /The hero left without the key/],
      [GATEHOUSE, "keeps its promises in random games", /./],
    ],
  },
  {
    name: "gatehouse-key-in-the-air",
    breaks: "A key stays where the floor under it broke",
    file: "demos/two-storey-encounter/encounter.ts",
    from: 'const key = typeof state.key === "object" && same(state.key, places.crack) ? below : state.key;',
    to: "const { key } = state;",
    caughtBy: [[GATEHOUSE, "drops the key with the floor that it lies on", /The key lies in the air/]],
  },
  {
    name: "gatehouse-one-hand",
    breaks: "Taking the shield puts the sword away, as before revision 2 of the gatehouse",
    file: "demos/two-storey-encounter/encounter.ts",
    from: "equipment: { ...state.hero.equipment, [SLOTS[item]]: item }",
    to: "equipment: { hand: null, arm: null, [SLOTS[item]]: item }",
    caughtBy: [
      [GATEHOUSE, "wears the shield beside the sword, so the same fight costs half", /./],
      [GATEHOUSE_HISTORY, 'plays "shield" of revision 1 as README.md says', /./],
    ],
  },
  {
    name: "gatehouse-save-gains-sword",
    breaks: "A hero who had put the sword away for the shield gets it back by loading a save",
    file: "demos/two-storey-encounter/saves.ts",
    from: 'hand: equipped === "sword" ? "sword" : null,',
    to: 'hand: "sword",',
    caughtBy: [
      [GATEHOUSE_HISTORY, "goes on from the saves of revision 1", /shield from turn 12/],
      [GATEHOUSE_SAVES, /version 1 held/, /./],
    ],
  },
  {
    name: "gatehouse-saves-keep-old-places",
    breaks: "Old saves get the new building, but whoever was on the stairs stays in the air",
    file: "demos/two-storey-encounter/saves.ts",
    from: "return step ? { surface: `stairs.${step}`, gx: step, gy: 0 } : spot;",
    to: "return spot;",
    caughtBy: [
      [GATEHOUSE_HISTORY, "goes on from the saves of revision 1", /encounter.everyone-fits/],
      [GATEHOUSE_SAVES, /anywhere in the old one/, /encounter.everyone-fits/],
    ],
  },
  {
    name: "gatehouse-two-on-one-step",
    breaks: "Moving the stairs puts the hero and the guard on one step",
    file: "demos/two-storey-encounter/saves.ts",
    from: "const meet = guard.hp > 0 &&",
    to: "const meet = false &&",
    caughtBy: [[GATEHOUSE_SAVES, /anywhere in the old one/, /is in the way/]],
  },
  {
    name: "reach-only-the-feet",
    breaks: "Someone whose head is level with the floor above cannot be reached there, and fliers go into the head",
    file: "runtime/spatial/movement.ts",
    from: '[{ id: "", ...body }]',
    to: '[{ id: "", ...body, top: body.bottom + 1 }]',
    caughtBy: [
      [MOVEMENT, "lets a body be reached where it is in the way of a step, not only where a step ends", /./],
      [GATEHOUSE, "keeps its promises in random games", /./],
    ],
  },
  {
    name: "gatehouse-bat-through-the-head",
    breaks: "The bat only bites a hero at the end of its step, so it flies into a hero who stands on the stairs",
    file: "demos/two-storey-encounter/encounter.ts",
    from: "inReach(space, MOVERS[enemy], enemies[enemy].at, bodyAt(space, MOVERS.hero, hero.at));",
    to: "stepProblem(space, MOVERS[enemy], enemies[enemy].at, hero.at) === null;",
    caughtBy: [
      ["demos/two-storey-encounter/failures.test.ts", /who reaches up to the floor above/, /./],
      [GATEHOUSE, "keeps its promises in random games", /./],
    ],
  },
  {
    name: "gatehouse-guard-into-bat",
    breaks: "The guard looks for its way without the bat, and walks into it",
    file: "demos/two-storey-encounter/encounter.ts",
    from: 'guard.at, goal, { obstacles: others(state, "guard", "hero") });',
    to: "guard.at, goal);",
    caughtBy: [[GATEHOUSE, "makes the guard go around the bat", /is in the way/]],
  },
  {
    name: "gatehouse-bat-on-someone",
    breaks: "Old saves get the bat on its perch, also when someone stands there",
    file: "demos/two-storey-encounter/saves.ts",
    from: "const at = [4, 3, 2].map(",
    to: "const at = [4].map(",
    caughtBy: [[GATEHOUSE_SAVES, "puts the bat of version 4 on its perch, or beside it if someone is there", /./]],
  },
  {
    name: "gatehouse-step-hides-guard",
    breaks: "A click on the guard behind a faded step hits the step",
    file: "demos/two-storey-encounter/encounter-view.ts",
    from: "if (actor && actor in MOVERS) return actor as Actor;",
    to: "",
    caughtBy: [[GATEHOUSE_WINDOW, /same "trick"/, /./]],
  },
  {
    name: "sound-from-afar",
    breaks: "playSoundAt() takes maxDistance and does nothing with it",
    file: "runtime/rendering/audio.ts",
    from: "const { x, y, maxDistance = 500,",
    to: "const maxDistance = 500, { x, y,",
    caughtBy: [[SOUND, "play a sound at a place with all that it asks for", /./]],
  },
  {
    name: "sound-that-stays-behind",
    breaks: "A sound at a place keeps its volume and its side when the listener moves",
    file: "runtime/browser/audio.ts",
    from: "sound.panner.pan.value = pan;",
    to: "",
    caughtBy: [[BROWSER, "are heard from where they are", /-0\.25/]],
  },
  {
    name: "echo-in-the-window-only",
    breaks: "A page plays a sound without its echo",
    file: "runtime/browser/audio.ts",
    from: "if (c.echo > 0) {",
    to: "if (false) {",
    caughtBy: [[BROWSER, "come back as an echo, which stops with them", /./]],
  },
  {
    name: "notes-out-of-time",
    breaks: "Each sound of a frame counts its delay from another moment",
    file: "runtime/browser/audio.ts",
    from: "if (buffers.has(c.sound)) start(c, now);",
    to: "if (buffers.has(c.sound)) start(c, context.currentTime);",
    caughtBy: [[BROWSER, "start when they should, counted from the same moment for a whole frame", /./]],
  },
  {
    name: "shader-without-blending",
    breaks: "A page forgets the blend mode of a sprite with a shader of its own",
    file: "runtime/browser/plan.ts",
    from: "else if (state.shader) state = { ...state, material: 0 };",
    to: "else if (state.shader) state = { ...state, blend: 0, material: 0 };",
    caughtBy: [[BROWSER, "have a batch for each blend mode, also with a custom shader", /./]],
  },
  {
    name: "shader-params-for-all",
    breaks: "What is set last for a shader counts for all sprites of the frame",
    file: "runtime/host/frame.ts",
    from: "draft.shaderUses.push({ shader, values: state.values.slice() })",
    to: "draft.shaderUses.push({ shader, values: state.values })",
    caughtBy: [[HOST, "are for the sprites that are drawn after them, and stay", /./]],
  },
  {
    name: "cells-bury-the-hit",
    breaks: "Tiles in sight are listed one by one until the list is full, and the lost HP behind them is cut",
    file: "runtime/agent/adapter.ts",
    from: "cells.length > MAX_CELLS ?",
    to: "cells.length > MAX_CHANGES * MAX_CHANGES ?",
    caughtBy: [[REQUESTS, "counts the cells of a list, so that tiles in sight do not hide what else changed", /seen\.0\.0/]],
  },
  {
    name: "cells-withheld",
    breaks: "Who asks for a list by name still gets only a count",
    file: "runtime/agent/adapter.ts",
    from: "const key = asked || _isObject(before)",
    to: "const key = _isObject(before)",
    caughtBy: [[REQUESTS, "counts the cells of a list, so that tiles in sight do not hide what else changed", /120|seen/]],
  },
  {
    name: "places-from-the-game-file",
    breaks: "A module's rule is found at ../encounter.ts, which no command takes from the project folder",
    file: "runtime/sim/source.ts",
    from: "PROJECT !== undefined && defined?.url.startsWith(PROJECT) ? PROJECT : defined?.url;",
    to: "defined?.url;",
    caughtBy: [
      [MANIFEST, "names a file from the project folder, or from the game if that lies elsewhere", /game\.ts:7/],
      [QUESTIONS, "explains a change with each modifier", /ask/],
    ],
  },
];

// For check-promises.mjs, which notices when a fault or one of its tests is gone.
if (process.argv[2] === "--list") {
  const caughtBy = (fault) => fault.caughtBy.map(([file, test]) => `${file} > ${test}`);
  console.log(JSON.stringify(faults.map((fault) => ({ name: fault.name, breaks: fault.breaks, caughtBy: caughtBy(fault) }))));
  process.exit();
}

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const copy = realpathSync(mkdtempSync(join(tmpdir(), "arcane-faults-"))); // On macOS it is behind a link
process.on("exit", () => rmSync(copy, { recursive: true, force: true }));
const folders = [
  "runtime", "scripts", "demos/roguelike", "demos/card-battler", "demos/isometric-dungeon", "demos/key-puzzle",
  "demos/two-storey-ruin", "demos/two-storey-encounter", "demos/verified-transfer", "demos/knight", "demos/tower-defense", "templates",
  "core/src/renderer", // Shaders and the font, which a browser build takes from there
];
for (const dir of folders) cpSync(join(root, dir), join(copy, dir), { recursive: true });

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
      failures.push({ file: relative(copy, data.file ?? "").replaceAll("\\", "/"), test: data.name, reason: String(error.cause?.message ?? error.message) });
    }
  }
  return { passed, failures };
}

const is = (expected, actual) => expected instanceof RegExp ? expected.test(actual) : expected === actual;
const show = ({ file, test, reason }) => `${file} > ${test}: ${reason.split("\n").slice(0, 3).join(" ")}`;

/** Describe everything that went wrong with one fault. An empty list means it was caught as expected. */
async function check({ file, from, to, caughtBy }) {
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
const control = await runTests(selected.flatMap((f) => f.caughtBy.map(([file]) => file)));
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
