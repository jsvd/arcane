#!/usr/bin/env bash
# Generate per-module .d.ts files — API declarations for scaffolded projects.
#
# Usage: ./scripts/generate-declarations.sh
#
# This script:
# 1. Runs tsc to generate individual .d.ts files from runtime source
# 2. Writes one declaration file per module to templates/default/types/
# 3. Removes old bundled arcane.d.ts if present

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
ROOT_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
DIST_DIR="$ROOT_DIR/dist-types"
OUT_DIR="$ROOT_DIR/templates/default/types"

cd "$ROOT_DIR"

# Step 1: Generate .d.ts files
echo "Generating declarations..."
npx -p typescript tsc -p tsconfig.declarations.json

# Step 2: Write per-module declaration files
echo "Writing per-module declaration files..."
mkdir -p "$OUT_DIR"

# Remove old bundled file if present
if [ -f "$OUT_DIR/arcane.d.ts" ]; then
  rm "$OUT_DIR/arcane.d.ts"
  echo "Removed old arcane.d.ts"
fi

# Module order matches documentation priority
MODULES=(
  "rendering:Rendering"
  "game:Game"
  "input:Input"
  "ui:UI"
  "state:State"
  "sim:Simulation"
  "physics:Physics"
  "tweening:Tweening"
  "particles:Particles"
  "spatial:Spatial"
  "rig:Rig"
  "pathfinding:Pathfinding"
  "scenes:Scenes"
  "persistence:Persistence"
  "procgen:Procedural Generation"
  "agent:Agent"
  "testing:Testing"
  "host:Host"
)

for entry in "${MODULES[@]}"; do
  dir="${entry%%:*}"
  label="${entry##*:}"

  module_dir="$DIST_DIR/$dir"
  if [ ! -d "$module_dir" ]; then
    echo "WARNING: Module $dir not found, skipping"
    continue
  fi

  out_file="$OUT_DIR/$dir.d.ts"

  {
    echo "// Arcane Engine — $label Module Declarations"
    echo "// Generated from runtime source. Do not edit manually."
    echo "// Regenerate with: ./scripts/generate-declarations.sh"
    echo "//"
    echo "// Import from: @arcane/runtime/$dir"
    echo ""
    echo "declare module \"@arcane/runtime/$dir\" {"

    # Collect all .d.ts files in the module (except index.d.ts)
    # Process types.d.ts first so type definitions appear before usage
    dts_files=()
    if [ -f "$module_dir/types.d.ts" ]; then
      dts_files+=("$module_dir/types.d.ts")
    fi
    for f in "$module_dir"/*.d.ts; do
      bn=$(basename "$f")
      if [ "$bn" = "index.d.ts" ] || [ "$bn" = "types.d.ts" ]; then
        continue
      fi
      # A file whose first comment has @internal is for the engine alone
      if awk '/@internal/ { found = 1 } /\*\// { exit } END { exit !found }' "$f"; then
        continue
      fi
      # Games see the host only through types that other modules mention
      if [ "$dir" = "host" ] && [ "$bn" != "physics.d.ts" ]; then
        continue
      fi
      dts_files+=("$f")
    done

    # Keep the types that come from other modules. Without them TypeScript reads each one as `any`.
    { grep -hE '^import .* from "\.\./' "${dts_files[@]}" || true; } |
      sed -E 's/^import (type )?\{ (.*) \} from "\.\.\/([a-z]+)\/.*/\3, \2/; s/, type /, /g' |
      awk -F', ' '{ for (i = 2; i <= NF; i++) print $i, $1 }' | LC_ALL=C sort -u |
      while read -r name module; do
        # rendering declares its own Color
        grep -qE "^(export )?(declare )?(type|interface) $name\b" "${dts_files[@]}" && continue
        echo "  import type { $name } from \"@arcane/runtime/$module\";"
      done

    for dts_file in "${dts_files[@]}"; do
      # Read the file and indent, removing import/export from statements,
      # converting exports to plain declarations
      while IFS= read -r line; do
        # Skip empty import lines (import type { ... } from "./...")
        if [[ "$line" =~ ^import ]]; then
          continue
        fi
        # Skip re-export lines (export { ... } from "./...")
        if [[ "$line" =~ ^export\ \{.*\}\ from ]]; then
          continue
        fi
        # Skip export type re-exports
        if [[ "$line" =~ ^export\ type\ \{.*\}\ from ]]; then
          continue
        fi
        # Convert "export function" to "  export function"
        if [[ "$line" =~ ^export ]]; then
          echo "  $line"
        # Convert "declare " to "  export "
        elif [[ "$line" =~ ^declare\  ]]; then
          echo "  export ${line#declare }"
        # Pass through JSDoc and other lines with indentation
        elif [ -n "$line" ]; then
          echo "  $line"
        else
          echo ""
        fi
      done < "$dts_file"
      echo ""
    done

    # What the index passes on from other modules, and what it renames. The host stays hidden, see above.
    if [ "$dir" != "host" ]; then
      sed -nE 's#^(export .*\}) from "\.\./([a-z]+)/.*#  \1 from "@arcane/runtime/\2";#p' "$module_dir/index.d.ts"
      sed -nE '/^export .*\} from "\.\//s/^export (type )?\{ (.*[^,]),? \} from.*/, \1\2/p' "$module_dir/index.d.ts" |
        awk -F', ' '{ type = $2 ~ /^type / ? "type " : ""; for (i = 2; i <= NF; i++) if ($i ~ / as /) { sub(/^type /, "", $i); print "  export " type "{ " $i " };" } }'
    fi

    echo "}"
  } > "$out_file"

  # Strip internal exports: _-prefixed functions and constants.
  # Uses sed for single-line removals (safe and predictable).
  # Compatible with both macOS (BSD sed) and Linux (GNU sed).
  # A _-prefixed declaration can span lines. It ends at the first line that is indented as little.
  sed -E '/^  export declare (function|const) _.*[^;]$/,/^  [^ ].*;$/d' "$out_file" > "$out_file.tmp" && mv "$out_file.tmp" "$out_file"
  sed '/export.*function _/d; /export.*const _/d' "$out_file" > "$out_file.tmp" && mv "$out_file.tmp" "$out_file"

  lines=$(wc -l < "$out_file")
  echo "  $dir.d.ts ($lines lines)"
done

# Step 3: Clean up
rm -rf "$DIST_DIR"

echo ""
echo "Done. Per-module declarations written to $OUT_DIR/"
