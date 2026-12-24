#!/usr/bin/env bash
set -euo pipefail

# Usage: scripts/prepublish.sh
#
# Copy the runtime, templates and catalog into cli/data/, and check the copy. Run it right before
# cargo publish -p arcane-engine --allow-dirty. Cargo packs cli/data/ as it finds it, before it builds
# anything, and Git ignores that folder. A copy from an older build would be published without a word.

cd "$(dirname "$0")/.."

echo "Copying with cli/build.rs..."
touch cli/build.rs
cargo check -p arcane-engine --quiet

diff -rq --exclude='*.test.ts' runtime cli/data/runtime
for dir in templates/default templates/structured catalog; do
  diff -rq "$dir" "cli/data/$dir"
done
echo "cli/data/ is up to date: $(grep -o 'ENGINE_VERSION = .*' cli/data/runtime/testing/version.ts)"
