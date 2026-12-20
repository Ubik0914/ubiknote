// Prints a readings file as a table, or two of them side by side.
//
//   node report.mjs .out/after            one run
//   node report.mjs .out/before .out/after   before and after
//
// Each argument names a run, and a run is a pair of files written by run.sh:
// <run>-0.json (no injected latency — read the call counts from this) and
// <run>-120.json (120ms per call — read the wall clock from this).
import { readFileSync } from "node:fs";

const RUNS = process.argv.slice(2);
if (RUNS.length === 0) {
  console.error("usage: node report.mjs <run> [otherRun]");
  process.exit(2);
}

const load = (run, ms) => JSON.parse(readFileSync(`${run}-${ms}.json`, "utf-8"));

const ROWS = [
  ["cold", "open workspace"],
  ["cold", "open note"],
  ["warm", "open workspace"],
  ["warm", "open note"],
  ["warm", "save existing note"],
  ["warm", "manual save (guarded)"],
  ["warm", "autosave (amends)"],
  ["warm", "mcp write_note"],
  ["warm", "batch put x5"],
  ["warm", "mcp move_note"],
  ["warm", "batch move x3"],
];

const runs = RUNS.map((run) => ({
  name: run.split("/").pop(),
  counts: load(run, 0),
  timed: load(run, 120),
}));

const head = [
  "phase",
  "operation",
  ...runs.flatMap((r) => [`${r.name} calls`, `${r.name} ms@120`]),
];

const rows = ROWS.map(([phase, op]) => [
  phase,
  op,
  ...runs.flatMap((r) => {
    const c = r.counts[phase]?.[op];
    const t = r.timed[phase]?.[op];
    return [c ? String(c.calls) : "-", t ? String(t.wallMs) : "-"];
  }),
]);

const widths = head.map((h, i) =>
  Math.max(h.length, ...rows.map((row) => row[i].length)),
);
const line = (cells) => cells.map((c, i) => c.padEnd(widths[i])).join("  ");

console.log(line(head));
console.log(widths.map((w) => "-".repeat(w)).join("  "));
for (const row of rows) console.log(line(row));

// Anything that failed or came back short is named, not quietly folded in.
let suspect = 0;
for (const run of runs) {
  for (const [phase, op] of ROWS) {
    for (const [ms, set] of [[0, run.counts], [120, run.timed]]) {
      const v = set[phase]?.[op];
      if (!v) continue;
      if (v.status !== 200) {
        console.log(`!! ${run.name}@${ms} ${phase}/${op}: HTTP ${v.status} ${v.error ?? ""}`);
        suspect += 1;
      }
      if (v.calls !== v.boundaryCalls) {
        console.log(
          `!! ${run.name}@${ms} ${phase}/${op}: read ${v.calls} call lines but the` +
            ` request summaries counted ${v.boundaryCalls} — the breakdown is short`,
        );
        suspect += 1;
      }
    }
  }
}
if (suspect > 0) {
  console.log(`\n${suspect} reading(s) above are not trustworthy.`);
  process.exitCode = 1;
}
