#!/usr/bin/env bash
set -euo pipefail

# Run the renderer tests that are marked #[ignore] because they need a GPU.
# A software Vulkan driver works too (Ubuntu: mesa-vulkan-drivers, libvulkan1).
# CI does this. WGPU_BACKEND=vulkan rules out other backends.
# Exits 77 with a SKIPPED line when there is no usable adapter, so a skip never looks like a pass.

# Name the adapter first.
if ! probe=$(cargo test -p arcane-core --lib -- --ignored --exact --nocapture \
  renderer::test_harness::tests::test_gpu_context_creation 2>&1); then
  if grep -q "Failed to create GPU context" <<<"$probe"; then
    echo "SKIPPED: no usable GPU adapter. Renderer output was not checked."
    exit 77
  fi
  echo "$probe"
  exit 1
fi
grep "GPU adapter:" <<<"$probe"

cargo test -p arcane-core --lib --test renderer_gpu_tests -- --ignored --test-threads=1 "$@"
