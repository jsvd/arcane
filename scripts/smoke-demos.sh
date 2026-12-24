#!/usr/bin/env bash
set -euo pipefail

# Start demos in a real window under Xvfb and check that they render.
#
# A demo passes when it serves two frame captures 2 s apart, the last frame is not
# a single flat color, and the log has no script, render or GPU error. This does not
# check that the picture is right. Look at the saved PNGs for that.
#
# Usage: scripts/smoke-demos.sh [entry.ts ...]
#   Entry paths are relative to the repo root. Default: every demo that opens a window.
#   ARCANE_BIN  arcane binary to use (default: builds a debug binary)
#   SMOKE_OUT   directory for logs and PNGs (default: a new temp dir)
#
# Requires: xvfb-run, curl, node and a Vulkan driver. Without a GPU, use Mesa's
# software driver (apt: mesa-vulkan-drivers).

cd "$(dirname "$0")/.."

if [ -z "${ARCANE_BIN:-}" ]; then
  cargo build --quiet
  ARCANE_BIN="${CARGO_TARGET_DIR:-target}/debug/arcane"
fi
OUT="${SMOKE_OUT:-$(mktemp -d)}"
mkdir -p "$OUT"

if [ $# -gt 0 ]; then
  ENTRIES=("$@")
else
  # Entry files are the ones that start a frame loop.
  mapfile -t ENTRIES < <(grep -rlE '^\s*(\w+\.)?(onFrame|startSceneManager)\(' demos \
    --include='*.ts' --exclude='*.test.ts' | sort)
fi

ERRORS='\[frame\] Error|Render error|Frame callback error|panicked|\[watchdog\]|Validation Error|SPIR-V ERROR|Shader .*[Ee]rror|^ +Error: '

# Exit 0 if the PNG (8-bit RGBA, as the engine writes it) has more than one color.
has_content() {
  node -e '
    const b = require("fs").readFileSync(process.argv[1]);
    const w = b.readUInt32BE(16), h = b.readUInt32BE(20), idat = [];
    for (let p = 8; p < b.length; p += b.readUInt32BE(p) + 12)
      if (b.toString("latin1", p + 4, p + 8) === "IDAT") idat.push(b.subarray(p + 8, p + 8 + b.readUInt32BE(p)));
    const d = require("zlib").inflateSync(Buffer.concat(idat)), n = w * 4 + 1;
    const at = (x, y) => (x < 1 || y < 0 ? 0 : d[y * n + x]);
    for (let y = 0; y < h; y++)
      for (let x = 1; x < n; x++) {
        const a = at(x - 4, y), u = at(x, y - 1), c = x > 4 ? at(x - 4, y - 1) : 0;
        const e = a + u - c, pa = Math.abs(e - a), pu = Math.abs(e - u), pc = Math.abs(e - c);
        d[y * n + x] += [0, a, u, (a + u) >> 1, pa <= pu && pa <= pc ? a : pu <= pc ? u : c][d[y * n]];
        if (d[y * n + x] !== d[1 + ((x - 1) % 4)]) process.exit(0);
      }
    process.exit(1);
  ' "$1"
}

capture() { # port, output file
  curl -sf -m 10 "http://localhost:$1/capture" | base64 -d > "$2" 2>/dev/null && [ -s "$2" ]
}

check_demo() { # entry, log, png; prints the failure reason
  local entry=$1 log=$2 png=$3 pid port reason=""
  rm -f "$png"
  : > "$log" # The loop below reads it before xvfb-run starts
  setsid xvfb-run -a -s "-screen 0 1280x800x24" \
    env ARCANE_SKIP_TYPE_CHECK=1 "$ARCANE_BIN" dev "$entry" --inspector 0 > "$log" 2>&1 &
  pid=$!
  trap 'kill -- "-$pid" 2>/dev/null || true' EXIT

  for _ in $(seq 30); do
    port=$(sed -n 's/^\[arcane\] Inspector on .*://p' "$log")
    if [ -n "$port" ] && capture "$port" "$png"; then break; fi
    if ! kill -0 "$pid" 2>/dev/null; then break; fi
    sleep 1
  done
  if ! kill -0 "$pid" 2>/dev/null; then
    reason="exited at startup"
  elif [ ! -s "$png" ]; then
    reason="no frame within 30 s"
  else
    sleep 2
    if ! capture "$port" "$png"; then
      reason="stopped rendering"
    elif ! has_content "$png"; then
      reason="blank frame"
    fi
  fi
  kill -- "-$pid" 2>/dev/null || true
  wait "$pid" 2>/dev/null || true
  trap - EXIT

  if grep -qE "$ERRORS" "$log"; then
    reason="${reason:+$reason; }$(grep -m1 -E "$ERRORS" "$log")"
  fi
  echo "$reason"
}

echo "Logs and frames: $OUT"
FAILED=0
for entry in "${ENTRIES[@]}"; do
  name=$(echo "${entry%.ts}" | tr '/' '-')
  reason=$(check_demo "$entry" "$OUT/$name.log" "$OUT/$name.png")
  if [ -z "$reason" ]; then
    echo "ok    $entry"
  else
    echo "FAIL  $entry: $reason"
    FAILED=$((FAILED + 1))
  fi
done

echo "${#ENTRIES[@]} demos, $FAILED failed"
[ "${#ENTRIES[@]}" -gt 0 ] && [ "$FAILED" -eq 0 ]
