#!/usr/bin/env bash
#
# Brings up the stand-in GitHub and a production server pointed at it, with
# tracing on and stdout going to tools/perf/.out/server.log. Restarts both, so
# every call it serves belongs to the run about to be measured and the app's
# process-local caches start empty.
#
#   tools/perf/serve.sh                  no injected latency
#   tools/perf/serve.sh --latency 120    120ms per GitHub call
#
# Leave it running and point a browser at http://127.0.0.1:3100 to poke at the
# app by hand; tools/perf/stop.sh shuts both down.
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT="$(cd "$HERE/../.." && pwd)"
OUT="$HERE/.out"
PORT="${PERF_PORT:-3100}"
GH_PORT="${PERF_GH_PORT:-7777}"
LATENCY=0
[ "${1:-}" = "--latency" ] && LATENCY="${2:?--latency needs a number}"

mkdir -p "$OUT"
"$HERE/stop.sh"

LATENCY_MS="$LATENCY" PORT="$GH_PORT" \
  nohup node "$HERE/fake-github.mjs" >"$OUT/fake-github.log" 2>&1 &
for _ in $(seq 1 20); do
  curl -sf -o /dev/null "http://127.0.0.1:$GH_PORT/user/installations" && break
  sleep 1
done

cd "$ROOT"
set -a
# shellcheck disable=SC1091
. ./.env.local
set +a

rm -f "$OUT/server.log"
AXISNOTE_GH_TRACE=1 \
GITHUB_API_URL="http://127.0.0.1:$GH_PORT" \
AUTH_URL="http://127.0.0.1:$PORT" \
  nohup ./node_modules/.bin/next start -p "$PORT" >"$OUT/server.log" 2>&1 &

for i in $(seq 1 40); do
  # Any status at all means it is listening; / redirects when signed out.
  if [ "$(curl -s -o /dev/null -w '%{http_code}' "http://127.0.0.1:$PORT/" || true)" != "000" ]; then
    echo "   up on :$PORT, GitHub stand-in on :$GH_PORT at ${LATENCY}ms, after ${i}s"
    exit 0
  fi
  sleep 1
done

echo "tools/perf: the server did not come up" >&2
tail -20 "$OUT/server.log" >&2
exit 1
