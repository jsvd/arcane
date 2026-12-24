#!/usr/bin/env bash
# Run the renderer tests that need a GPU adapter. CI does not run them.
# Exits 77 with a SKIPPED line when there is no usable adapter, so a skip never looks like a pass.
set -euo pipefail

if ! probe=$(cargo test -p arcane-core --lib test_gpu_context_creation -- --ignored 2>&1); then
  if grep -q "Failed to create GPU context" <<<"$probe"; then
    echo "SKIPPED: no usable GPU adapter. Renderer output was not checked."
    exit 77
  fi
  echo "$probe"
  exit 1
fi

cargo test -p arcane-core --lib --test renderer_gpu_tests -- --ignored --test-threads=1 "$@"
