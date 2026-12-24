#!/usr/bin/env bash
set -euo pipefail

# Run the renderer tests that are marked #[ignore] because they need a GPU.
# A software Vulkan driver works too (Ubuntu: mesa-vulkan-drivers, libvulkan1).
# CI does this. WGPU_BACKEND=vulkan rules out other backends.

# Name the adapter first. This fails if there is none.
cargo test -p arcane-core --lib -- --ignored --exact --nocapture \
  renderer::test_harness::tests::test_gpu_context_creation

cargo test -p arcane-core --lib --test renderer_gpu_tests -- --ignored --test-threads=1 "$@"
