#!/usr/bin/env bash
set -euo pipefail

# Usage: scripts/bump-version.sh <new-version>
# Example: scripts/bump-version.sh 0.27.0
#
# Changes the version everywhere in the working tree: both crates and the dependency between them,
# Cargo.lock, the runtime and its declarations. It does not commit, tag, push or publish.
# The other steps of a release are in docs/publishing-guide.md.

NEW="${1:-}"
if [ $# -ne 1 ] || ! [[ "$NEW" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]]; then
  echo "Usage: $0 <new-version>, such as 0.27.0"
  exit 1
fi
cd "$(dirname "$0")/.."

# With a suffix and without a space, -i works in both GNU and BSD sed
replace() {
  sed -i.bak -E "$1" "$2"
  rm "$2.bak"
}

# The first version in each manifest is that of the package
replace "1,/^version = /s/^version = \".*\"/version = \"$NEW\"/" core/Cargo.toml
replace "1,/^version = /s/^version = \".*\"/version = \"$NEW\"/" cli/Cargo.toml
replace "s/^(arcane-core = \{ version = )\"[^\"]*\"/\1\"$NEW\"/" cli/Cargo.toml
replace "s/(ENGINE_VERSION = )\".*\"/\1\"$NEW\"/" runtime/testing/version.ts

# Only the entries of the two crates change
cargo update --workspace --quiet
./scripts/generate-declarations.sh > /dev/null

node scripts/check-version.mjs
echo ""
git diff --stat
echo ""
echo "Next: the notes in CHANGELOG.md, then node scripts/check-version.mjs $NEW. See docs/publishing-guide.md"
