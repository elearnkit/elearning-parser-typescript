#!/usr/bin/env bash
set -euo pipefail
if [[ $# -ne 1 ]]; then
  echo "Usage: $0 /path/to/elearning-parser-spec" >&2
  exit 2
fi
spec=$(cd "$1" && pwd)
cd "$(dirname "$0")/.."
if [[ -f "$spec/bindings/elements.py" ]]; then
  python3 "$spec/bindings/elements.py" typescript | diff -u src/elements.ts -
fi
if [[ -f "$spec/bindings/generate.py" ]]; then
  python3 "$spec/bindings/generate.py" typescript | diff -u src/bindings.ts -
fi
npm run build
if [[ -f "$spec/runner/capabilities.py" ]]; then
  python3 "$spec/runner/capabilities.py" node scripts/capability-adapter.mjs
fi
# Older spec revisions predate the storage profile.
if [[ -f "$spec/runner/storage.py" ]]; then
  python3 "$spec/runner/storage.py" node scripts/storage-adapter.mjs
fi
python3 "$spec/runner/run.py" -- ./scripts/parser-adapter.sh
# The central matrix only installs Node. Library CI also verifies every portable target.
if [[ "${PARSER_ALL_RUNTIMES:-}" == 1 ]]; then
  unset PARSER_REPORT
  # Exercise Deno's positional filesystem reads in addition to the portable byte adapter.
  PARSER_NAME="TypeScript (Deno filesystem)" python3 "$spec/runner/run.py" -- \
    deno run --no-lock --allow-read scripts/adapter.mjs
  for target in deno bun browser workerd; do
    case "$target" in
      deno) command=(deno run --no-lock --allow-read) ;;
      bun) command=(bun run) ;;
      *) command=(node) ;;
    esac
    PARSER_NAME="TypeScript ($target)" python3 "$spec/runner/run.py" -- \
      "${command[@]}" scripts/runtime-adapter.mjs "$target"
  done
fi
