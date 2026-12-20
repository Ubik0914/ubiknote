#!/usr/bin/env bash
#
# One measurement run: build the app, then measure it twice — once with no
# injected GitHub latency (for call counts) and once with 120ms per call (for
# the wall clock, which is where serial waiting shows up).
#
#   tools/perf/run.sh after              build, then measure
#   tools/perf/run.sh after --no-build   reuse the build already in .next
#
# Readings land in tools/perf/.out/<label>-0.json and -120.json, and the table
# is printed at the end. Compare two runs with:
#
#   node tools/perf/report.mjs tools/perf/.out/before tools/perf/.out/after
#
# To get a before/after pair, measure the current tree, then check out the
# earlier commit — it must already carry the Phase 0 tracing, or there is
# nothing to read — build it, and measure again under another label.
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT="$(cd "$HERE/../.." && pwd)"
OUT="$HERE/.out"
LABEL="${1:?usage: run.sh <label> [--no-build]}"
BUILD="${2:-}"

mkdir -p "$OUT"
cd "$ROOT"

if [ ! -f .env.local ]; then
  echo "tools/perf: .env.local is required (AUTH_SECRET at least); see README.md" >&2
  exit 1
fi

if [ "$BUILD" != "--no-build" ]; then
  echo "== building"
  npm run build >"$OUT/build-$LABEL.log" 2>&1 ||
    { tail -20 "$OUT/build-$LABEL.log"; exit 1; }
fi

set -a
# shellcheck disable=SC1091
. ./.env.local
set +a

export PERF_COOKIE
export PERF_MCP_TOKEN
PERF_COOKIE="$(node "$HERE/session.mjs" cookie)"
PERF_MCP_TOKEN="$(node "$HERE/session.mjs" mcp)"

for MS in 0 120; do
  echo "== measuring at ${MS}ms per GitHub call"
  "$HERE/serve.sh" --latency "$MS"
  node "$HERE/measure.mjs" "$OUT/server.log" "$OUT/$LABEL-$MS.json"
done

"$HERE/stop.sh"
node "$HERE/report.mjs" "$OUT/$LABEL"
