/** Each mistake is put into a copy of a real guide. Where it is and what is wrong must be named. */
import { readFileSync } from "node:fs";
import { assert, describe, it } from "../runtime/testing/harness.ts";
import { checkExamples, checkStatic, commandSurface, commands, repository, withoutIntended } from "./check-guides.mjs";

const read = (file) => readFileSync(new URL(`../${file}`, import.meta.url), "utf8");
const GAME = "templates/default/AGENTS.md";
const ENGINE = "docs/agent-tooling.md";

/** The problems of this checkout after adding `text` at the end of a guide. The guide ends with a line break. */
const added = (file, text) => ({ line: read(file).split("\n").length, problems: checkStatic(repository({ [file]: `${read(file)}${text}\n` })) });

function finds(file, text, reason, fix, offset = 0) {
  const { line, problems } = added(file, text);
  assert.deepEqual(problems.map((problem) => [problem.file, problem.line]), [[file, line + offset]]);
  assert.match(problems[0].reason, reason);
  assert.match(problems[0].fix, fix);
}

describe("scripts/check-guides.mjs", () => {
  it("accepts this checkout", () => assert.deepEqual(checkStatic(repository()), []));

  it("finds a missing module", () => {
    finds(GAME, "Import from `@arcane/runtime/systems`.", /no module @arcane\/runtime\/systems/, /Known modules: agent, /);
    finds(GAME, '```typescript\n\nimport { step } from "@arcane/runtime/simulation";\n```', /no module @arcane\/runtime\/simulation/, /Known modules/, 2);
  });

  it("finds a stale path of a declaration", () => {
    finds(GAME, "All of it is in `types/arcane.d.ts`.", /types\/arcane\.d\.ts does not exist/, /Did you mean templates\/default\/types\/agent\.d\.ts/);
    finds(ENGINE, "```bash\ngit diff templates/default/types/render.d.ts\n```", /types\/render\.d\.ts does not exist/, /Did you mean templates\/default\/types\/rendering\.d\.ts/, 1);
  });

  it("finds commands that arcane does not have", () => {
    finds(ENGINE, "```bash\n# In a window\narcane dev game.ts --inspect 4321\n```", /arcane dev has no option --inspect$/, /Did you mean inspector\?/, 2);
    finds(ENGINE, "`arcane dev --inspector on`", /needs a number, not on/, /number/);
    finds(ENGINE, "`arcane sprites list`", /no command "sprites"/, /Known commands: .*catalog/);
    finds(ENGINE, "```bash\narcane inspect game.ts\n```", /arcane inspect needs <path>/, /arcane help inspect/, 1);
    finds(ENGINE, "```bash\ncargo run -- describe game.ts --verbose\n```", /no option --verbose/, /Known options of arcane describe: help, set, verbosity/, 1);
    finds(ENGINE, "```bash\narcane call game.ts list_action\n```", /no MCP tool "list_action"/, /Did you mean list_actions\?/, 1);
    finds(ENGINE, "```bash\nnpx arcane test\n```", /not an npm package/, /Write arcane test/, 1);
    finds(ENGINE, "```bash\nnode scripts/verify.mjs headles\n```", /no check "headles"/, /Did you mean headless\?/, 1);
  });

  it("finds names that arcane docs and arcane api cannot print", () => {
    finds(GAME, "`arcane docs phisics`", /no guide "phisics"/, /Did you mean physics\?/);
    finds(GAME, "`arcane docs saves.md#test-them`", /no section #test-them/, /Known headings: .*test-it/);
    finds(ENGINE, "```bash\narcane api rendering drawSprit\n```", /nothing called "drawSprit"/, /drawSprite/, 1);
    assert.deepEqual(added(GAME, "`arcane docs hitstop`, `arcane docs <name>`, `arcane docs saves#test-it`, `arcane api physics castRay`").problems, []);
  });

  it("finds a headless build that has the renderer, also in the workflows", () => {
    finds("CONTRIBUTING.md", "```bash\ncargo check --no-default-features\n```", /renderer back on/, /cargo check -p arcane-core --no-default-features/, 1);
    finds(".github/workflows/ci.yml", "      - run: cargo test --workspace --no-default-features", /renderer back on/, /-p arcane-core/);
  });

  it("finds a broken import in an example", () => {
    finds("templates/default/docs/input.md", '```typescript\nimport {\n  drawRect,\n  drawSprite,\n} from "@arcane/runtime/rendering";\n```', /does not export drawRect/, /It is in @arcane\/runtime\/ui/, 1);
    finds(".claude/agents/ts-runtime.md", '```typescript\nimport { createStore } from "../state/index.ts";\n```', /does not export createStore/, /./, 1);
  });

  it("finds broken links, headings, functions and skills", () => {
    finds("README.md", "[Old](docs/recipes.md)", /docs\/recipes\.md leads nowhere/, /./);
    finds("README.md", "[Tests](CONTRIBUTING.md#run-tests)", /no heading for #run-tests/, /Known headings: .*running-tests/);
    finds(GAME, "[Simulation](../../docs/simulation.md)", /leaves the project/, /GitHub/);
    finds(GAME, "[Saves](docs/saves.md)", /which a game does not have/, /arcane docs saves/);
    finds("docs/glossary.md", "Call `applyRuleSet(state)`.", /applyRuleSet\(\) is nowhere/, /./);
    finds("AGENTS.md", "Run `/verfy`.", /no skill \/verfy/, /Did you mean verify\?/);
  });

  it("compares the code map with the files", () => {
    const gone = checkStatic(repository({ "runtime/sim/step.ts": null })).filter(({ file }) => file === "docs/code-map.md");
    assert.match(gone[0].reason, /runtime\/sim\/step\.ts does not exist/);
    const fresh = checkStatic(repository({ "runtime/sim/stamina.ts": "", "runtime/sim/stamina.test.ts": "" }));
    assert.equal(fresh.length, 1); // Tests need no line
    assert.match(fresh[0].reason, /runtime\/sim\/stamina\.ts is not in the map/);
    // It points at the place where the line belongs
    assert.match(read("docs/code-map.md").split("\n")[fresh[0].line - 1], /index\.ts/);
  });

  it("finds a module that a list forgot", () => {
    const list = "templates/default/docs/building.md";
    const problems = checkStatic(repository({ [list]: read(list).replace("`sim`, ", "") }));
    assert.deepEqual(problems.map(({ file, reason }) => [file, reason]), [[list, 'The module "sim" is missing in the list of modules']]);
  });

  it("lets history name what is gone, but not link to nothing", () => {
    const old = "`createStore()` in `runtime/systems/rule.ts`, `arcane sprites list`, `@arcane/runtime/systems`";
    for (const file of ["CHANGELOG.md", "docs/roadmap.md", "docs/technical-decisions.md", "docs/rfcs/0001-one-step.md", "docs/audits/state-ownership.md"]) {
      assert.deepEqual(added(file, old).problems, []);
    }
    assert.equal(added("docs/glossary.md", old).problems.length, 4);
    finds("CHANGELOG.md", "[Gone](docs/recipes.md)", /leads nowhere/, /./);
  });

  it("does not keep an excuse that nothing needs", () => {
    const [problem] = withoutIntended(repository(), [], [{ file: "README.md", text: "an old mistake" }]);
    assert.match(problem.reason, /README\.md that nothing needs/);
  });

  it("reads commands and never runs them", () => {
    assert.deepEqual(commands(["$ ARCANE_X=1 arcane call g.ts tool '{\"a\": \"b # c\"}' | head  # why", "output: rm -rf /"], 7), [
      { line: 7, words: ["ARCANE_X=1", "arcane", "call", "g.ts", "tool", '{"a": "b # c"}'] },
      { line: 7, words: ["head"] },
    ]);
  });

  it("reads the options of the CLI from its source", () => {
    const explain = commandSurface(repository()).get("explain");
    assert.deepEqual([...explain.options.keys()].sort(), ["entry", "help", "json", "limit", "path", "run", "tick", "writers"]);
    assert.deepEqual(explain.positionals.map(({ name }) => name), ["field"]);
  });

  it("type-checks and loads examples", () => {
    const all = repository();
    const files = new Set([...all.files].filter((file) => /^templates\/(default\/(types|src)|structured\/src)\//.test(file)));
    const page = "docs/page.md";
    const text = ["Text", "```ts", 'import { hex } from "@arcane/runtime/rendering";', 'hex("1", 2);', "```",
      "```ts", "drawSprite({ x: hero.x, y: 1 });", "```",
      "```ts", 'import { createRng } from "@arcane/runtime/state";', 'if (createRng(1).int(1, 6) > 0) throw new Error("oops");', "```",
      "```ts", "hex(1, 2) → { q: 1 }", "```"].join("\n");
    const repo = { ...all, files: files.add(page), read: (file) => file === page ? text : all.read(file) };
    const { skipped, problems } = checkExamples(repo, { intended: [] });
    if (skipped) return assert.match(skipped, /tsc is not installed/); // The command says so too, and exits with 77
    assert.deepEqual(problems.map(({ file, line }) => [file, line]), [[page, 4], [page, 7], [page, 10]]);
    assert.match(problems[0].reason, /'string' is not assignable to parameter of type 'number'/);
    assert.match(problems[1].reason, /not assignable to parameter of type 'SpriteOptions'/); // No w and h. `hero` is unknown, and drawSprite has no import
    assert.match(problems[2].reason, /throws: oops/);
  });
});
