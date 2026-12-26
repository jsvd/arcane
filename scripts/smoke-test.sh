#!/usr/bin/env bash
set -euo pipefail

# E2E smoke test: simulates the full user experience of
# `arcane new` + `arcane test` + `arcane describe`
#
# Run from repo root: scripts/smoke-test.sh
# ARCANE_BIN: binary to test. Default: builds a release binary

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
TMPDIR=$(mktemp -d)
PROJECT="$TMPDIR/smoke-game"

cleanup() {
  rm -rf "$TMPDIR"
}
trap cleanup EXIT

# The commands below skip their own type check, which needs a global tsc.
type_check() {
  (cd "$1" && npx -y -p typescript@5.9.3 tsc --noEmit -p .) || { echo "  FAIL: $1 has type errors"; exit 1; }
}

echo "=== Arcane E2E Smoke Test ==="
echo "Temp dir: $TMPDIR"
echo ""

# 1. Build release binary
if [ -z "${ARCANE_BIN:-}" ]; then
  echo "[1/7] Building release binary..."
  cargo build --release --quiet 2>&1
  ARCANE_BIN="${CARGO_TARGET_DIR:-$ROOT/target}/release/arcane"
fi
ARCANE="$ARCANE_BIN"
echo "  OK"

# 2. Scaffold a new project
echo "[2/7] Scaffolding project..."
"$ARCANE" new "$PROJECT"
echo "  OK"

# 3. Verify runtime was copied
echo "[3/7] Verifying runtime..."
if [ ! -d "$PROJECT/runtime/state" ]; then
  echo "  FAIL: runtime/state/ not found in project"
  exit 1
fi
# Verify no test files were copied
TEST_FILES=$(find "$PROJECT/runtime" -name '*.test.ts' 2>/dev/null | head -1)
if [ -n "$TEST_FILES" ]; then
  echo "  FAIL: test files found in runtime: $TEST_FILES"
  exit 1
fi
echo "  OK"

# 4. Run tests
echo "[4/7] Running arcane test..."
(cd "$PROJECT" && ARCANE_SKIP_TYPE_CHECK=1 "$ARCANE" test 2>&1)
# A test may print, and can run alone
echo 'import { it } from "@arcane/runtime/testing"; it("prints", () => console.log("printed"));' > "$PROJECT/src/print.test.ts"
type_check "$PROJECT"
(cd "$PROJECT" && ARCANE_SKIP_TYPE_CHECK=1 "$ARCANE" test --name prints) | grep -E "^printed$|^1 tests, 1 passed" | wc -l | grep 2 > /dev/null \
  || { echo "  FAIL: one test does not run alone and print"; exit 1; }
rm "$PROJECT/src/print.test.ts"
echo "  OK"

# What `arcane check` finds without the types of Node
mkdir -p "$PROJECT/tools"
cat > "$PROJECT/tools/pot.ts" <<'POT'
import { writeFileSync } from "node:fs";
import { encodePng } from "../runtime/assets/png.mjs";
const picture = { width: 1, height: 1, data: new Uint8Array(4) };
writeFileSync(new URL("../src/assets/pot.png", import.meta.url), encodePng(picture));
if (process.argv.length > 9) console.log(Buffer.from("many"));
POT
check() { (cd "$PROJECT" && npx -y -p typescript@5.9.3 "$ARCANE" check 2>&1); }
check || { echo "  FAIL: arcane check refuses a script in tools/ that is right"; exit 1; }
echo 'const wrong: string = picture.width;' >> "$PROJECT/tools/pot.ts"
{ check || true; } | grep "TS2322" > /dev/null || { echo "  FAIL: arcane check finds no mistake in tools/"; exit 1; }
rm "$PROJECT/tools/pot.ts"
# The script of the guide for sculpting has the types of the engine, and `arcane check` knows them
node -e 'const [, script] = /```typescript\n(\/\/ tools\/mole[^]*?)```/.exec(require("fs").readFileSync(process.argv[1], "utf8")); process.stdout.write(script)' "$PROJECT/docs/sculpting.md" > "$PROJECT/tools/mole.ts"
check || { echo "  FAIL: arcane check refuses the script of docs/sculpting.md"; exit 1; }
sed -i.bak 's/directions: 8/directions: "all"/' "$PROJECT/tools/mole.ts"
{ check || true; } | grep "TS2322" > /dev/null || { echo "  FAIL: arcane check finds no mistake in a sculpture"; exit 1; }
rm "$PROJECT/tools/mole.ts" "$PROJECT/tools/mole.ts.bak"
# The same for the scripts of the guide for sounds
for name in forge listen; do
  NAME=$name node -e 'const [, script] = new RegExp("```typescript\\n(// tools/" + process.env.NAME + "[^]*?)```").exec(require("fs").readFileSync(process.argv[1], "utf8")); process.stdout.write(script)' "$PROJECT/docs/making-sounds.md" > "$PROJECT/tools/$name.ts"
done
check || { echo "  FAIL: arcane check refuses the scripts of docs/making-sounds.md"; exit 1; }
rm "$PROJECT/tools/forge.ts" "$PROJECT/tools/listen.ts"

# 5. Run describe (headless agent protocol)
echo "[5/7] Running arcane describe and building for browsers..."
DESCRIBE_OUT=$(cd "$PROJECT" && ARCANE_SKIP_TYPE_CHECK=1 "$ARCANE" describe src/visual.ts 2>&1)
if echo "$DESCRIBE_OUT" | grep -qi "error\|failed\|panic"; then
  echo "  FAIL: describe returned error:"
  echo "  $DESCRIBE_OUT"
  exit 1
fi
(cd "$PROJECT" && node --no-warnings runtime/browser/build.mjs src/visual.ts --out dist/web) || { echo "  FAIL: no browser build"; exit 1; }
echo "  OK: $DESCRIBE_OUT"

# 6. The structured template
echo "[6/7] Scaffolding, testing and describing a structured project..."
STRUCTURED="$TMPDIR/smoke-structured"
"$ARCANE" new "$STRUCTURED" --structured > /dev/null
grep -q defineGame "$STRUCTURED/src/game.ts" || { echo "  FAIL: src/game.ts is not the structured one"; exit 1; }
# Every module of the runtime must resolve from a project
for index in "$ROOT"/runtime/*/index.ts; do
  module=$(basename "$(dirname "$index")")
  echo "import * as $module from \"@arcane/runtime/$module\"; if (Object.keys($module).length === 0) throw new Error(\"$module is empty\");"
done > "$STRUCTURED/src/modules.test.ts"
(cd "$STRUCTURED" && ARCANE_SKIP_TYPE_CHECK=1 "$ARCANE" test 2>&1)
rm "$STRUCTURED/src/modules.test.ts"
type_check "$STRUCTURED"
# Not grep -q: it closes the pipe early, and describe then fails on the closed output
(cd "$STRUCTURED" && ARCANE_SKIP_TYPE_CHECK=1 "$ARCANE" describe src/visual.ts 2>&1) | grep inventory > /dev/null \
  || { echo "  FAIL: describe does not show the inventory"; exit 1; }
(cd "$STRUCTURED" && ARCANE_SKIP_TYPE_CHECK=1 "$ARCANE" explain hero.hp --writers) | grep "system:enemyTurn .* runs random-1" > /dev/null \
  || { echo "  FAIL: explain does not name the rule that hurts the hero"; exit 1; }
(cd "$STRUCTURED" && ARCANE_SKIP_TYPE_CHECK=1 "$ARCANE" impact weapon) | grep "view:screen .* src/visual.ts" > /dev/null \
  || { echo "  FAIL: impact does not say that the weapon is on the screen"; exit 1; }
# A script in tools/ plays the rules in Node, also from a worker
cat > "$STRUCTURED/tools/play.ts" <<'EOF'
import { Worker, isMainThread, parentPort } from "node:worker_threads";
import { createWorld } from "@arcane/runtime/sim";
import { game } from "../src/game.ts";
if (isMainThread) new Worker(new URL(import.meta.url)).on("message", console.log);
else parentPort!.postMessage(`tick ${createWorld(game, { seed: 1 }).tick}`);
EOF
(cd "$STRUCTURED" && node --no-warnings --import ./runtime/node.mjs tools/play.ts) | grep "^tick 0$" > /dev/null \
  || { echo "  FAIL: a script in tools/ cannot import the game"; exit 1; }
echo "  OK"

# 7. The guides are checked against the source of the CLI. Is this binary the same?
echo "[7/7] Comparing the commands in the guides with this binary..."
node "$ROOT/scripts/check-guides.mjs" --static --binary "$ARCANE" || { echo "  FAIL: see above"; exit 1; }
echo "  OK"

echo ""
echo "=== All smoke tests passed! ==="
