// Reads the `gh.call` / `gh.request` lines lib/github/trace.ts writes to the
// server's stdout, and hands out the ones that appeared since the last read.
//
// Attribution is by *count consumed*, not by byte offset into the log. An
// offset is tempting and wrong: a slice can begin mid-line, and the first call
// of a request then goes missing — which undercounts silently, in the one
// direction that makes a change look better than it is. Every reading is
// cross-checked against the `calls` each `gh.request` line counts for itself,
// and a disagreement is reported rather than averaged away.
import { readFileSync, statSync } from "node:fs";

const MARKER = '{"t":"gh.';

export class TraceLog {
  constructor(path) {
    this.path = path;
    this.consumed = 0;
  }

  size() {
    try {
      return statSync(this.path).size;
    } catch {
      return 0;
    }
  }

  /** Every trace object in the log so far, in order. */
  all() {
    const out = [];
    let text;
    try {
      text = readFileSync(this.path, "utf-8");
    } catch {
      return out;
    }
    for (const line of text.split("\n")) {
      // Interleaved writes can put two objects on one line, and the app's own
      // output can prefix the first one, so scan rather than parse the line.
      let at = line.indexOf(MARKER);
      while (at >= 0) {
        const next = line.indexOf(MARKER, at + 1);
        const chunk = next >= 0 ? line.slice(at, next) : line.slice(at);
        try {
          out.push(JSON.parse(chunk));
        } catch {
          // A partial object — the server is mid-write. It will be complete on
          // the next read, and `settle` is what waits for that.
        }
        at = next;
      }
    }
    return out;
  }

  /** Waits until the log stops growing, so nothing in flight is missed. */
  async settle({ quietMs = 150, maxTries = 40 } = {}) {
    let last = -1;
    for (let i = 0; i < maxTries && this.size() !== last; i++) {
      last = this.size();
      await new Promise((r) => setTimeout(r, quietMs));
    }
  }

  /** Marks everything written so far as belonging to no measurement. */
  async skip() {
    await this.settle();
    this.consumed = this.all().length;
  }

  /** Runs `fn` and returns it alongside the trace objects it produced. */
  async around(fn) {
    const result = await fn();
    await this.settle();
    const all = this.all();
    const fresh = all.slice(this.consumed);
    this.consumed = all.length;
    return {
      result,
      calls: fresh.filter((o) => o.t === "gh.call"),
      requests: fresh.filter((o) => o.t === "gh.request"),
    };
  }
}

/** One measurement, flattened for the report. */
export function summarise(traced) {
  const { result, calls, requests } = traced;
  return {
    status: result.status,
    calls: calls.length,
    ghTotalMs: calls.reduce((n, c) => n + c.ms, 0),
    // The longest boundary, not the sum: a page is a layout and a page
    // rendering inside one request, so adding their walls double-counts.
    wallMs: requests.reduce((n, q) => Math.max(n, q.wallMs), 0),
    byPath: calls.reduce((acc, c) => {
      const key = `${c.method} ${c.path}`;
      acc[key] = (acc[key] ?? 0) + 1;
      return acc;
    }, {}),
    boundaries: requests.map((q) => `${q.label}:${q.calls}`),
    /** What the summaries counted. Must equal `calls` — see the file header. */
    boundaryCalls: requests.reduce((n, q) => n + q.calls, 0),
    error: result.status >= 400 ? String(result.body ?? "").slice(0, 300) : undefined,
  };
}
