#!/usr/bin/env bash
#
# Stops whatever tools/perf/serve.sh started.
#
# Matching on the process name rather than `pkill -f next` on purpose: a
# pattern broad enough to catch the server is also broad enough to catch the
# shell that is running this script, which then kills itself.
set -u

ps -o pid=,comm= -e | awk '$2 == "next-server" { print $1 }' | xargs -r kill 2>/dev/null
ps -o pid=,args= -e |
  awk '/fake-github\.mjs/ && !/awk/ { print $1 }' | xargs -r kill 2>/dev/null
sleep 1
exit 0
