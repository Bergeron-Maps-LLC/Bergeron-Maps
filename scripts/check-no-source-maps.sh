#!/usr/bin/env bash
# Fails when a built folder holds a source map. A source map lets anyone turn the public, minified
# app files back into our readable source code. Vite makes none by default; this catches the day a
# setting or a plugin changes that, before anything goes live.
# Usage: scripts/check-no-source-maps.sh <built folder>
set -euo pipefail
dir="${1:?Usage: scripts/check-no-source-maps.sh <built folder>}"
if [ ! -d "$dir" ]; then
  echo "FAIL  $dir does not exist, so there is nothing to check. Build first."
  exit 1
fi

# Separate .map files, and maps written inside a script or stylesheet as a data: URL.
found=$(
  find "$dir" -type f -name '*.map'
  # grep answers 1 when nothing matches, which is the good case here.
  grep -rlE --include='*.js' --include='*.mjs' --include='*.css' 'sourceMappingURL=data:' "$dir" || [ $? = 1 ]
)
if [ -n "$found" ]; then
  echo "FAIL  source maps in $dir would publish our source code:"
  echo "$found"
  exit 1
fi
echo "ok    no source maps in $dir"
