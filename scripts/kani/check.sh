#!/usr/bin/env bash
# All claims must hold, and each deliberate mistake must break its claim. Needs Kani, see
# .github/workflows/kani.yml. Changes narrowphase.rs for a moment, and puts it back.
set -euo pipefail
cd "$(dirname "$0")"

limits=(-Z stubbing -Z unstable-options --harness-timeout 20m)
cargo kani "${limits[@]}" -j 4 --output-format terse

while read -r mistake claim; do
  patch="scripts/kani/mistakes/$mistake.patch"
  git -C ../.. apply "$patch"
  trap 'git -C ../.. apply -R "$patch"' EXIT
  output=$(cargo kani "${limits[@]}" -Z concrete-playback --concrete-playback=print --harness "$claim" 2>&1) || true
  git -C ../.. apply -R "$patch"
  trap - EXIT
  # A claim that did not end or did not compile is not a mistake found.
  if ! grep "^Failed Checks: " <<< "$output"; then
    printf '%s\n' "$output" | tail -40
    echo "$mistake: $claim did not notice it"
    exit 1
  fi
  echo "$mistake: found by $claim. $(grep "^Verification Time" <<< "$output")"
  # The numbers of each counterexample, with their bytes
  grep -E "^/// Check for|^ {8}(//|vec!)" <<< "$output"
done <<< "\
before-155 triangle_overlap_is_finite
touching-ball-is-dropped block_holds_a_ball_that_reaches_it
edge-without-end edge_point_is_on_the_edge
short-edge-divides-by-zero edge_point_is_finite"
