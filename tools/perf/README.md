# Measuring the GitHub traffic

UbikNote's speed is almost entirely a question of how many times it calls
GitHub and which of those calls wait for which. This directory measures both,
against the real application, without a real repository.

It is how the numbers in #542 were produced.

## Why a stand-in and not a real repo

Three reasons, in order of how much they matter:

- **A chosen latency.** Against real GitHub every reading is noise on top of
  noise. `fake-github.mjs` can be told to take exactly 120ms per call, which
  turns "six calls" into "720ms if they are serial, 240ms if they are not" —
  and that difference is the entire subject.
- **Repeatability.** The same forty notes, the same two installations, the same
  tree, every run. A before/after pair means something.
- **Writes.** The measurements commit, move and delete files. Pointing that at
  somebody's notes is not an option, and pointing it at a scratch repo makes
  every run depend on the network.

The cost is fidelity: the stand-in implements the endpoints the app uses and
GitHub's `409` on a stale blob SHA, and nothing else. **Anything that turns on
GitHub's actual semantics — secondary rate limits, read-after-write lag,
`truncated` trees — this cannot tell you about.** It counts calls and shows
which ones are waiting in line.

## Setup

An `.env.local` with an `AUTH_SECRET` is required. **Use a throwaway one.**
The harness forges a session cookie and an MCP token from that secret
(`session.mjs`); given a production secret it would mint credentials that work
against production. Nothing else in `.env.local` is read — there is no GitHub
App involved, because there is no GitHub.

```
AUTH_SECRET=<anything, e.g. `npx auth secret`>
AUTH_URL=http://127.0.0.1:3100
```

The three browser probes additionally need Playwright, which is deliberately
**not** a dependency of this app — it is used by three scripts and would put a
browser download in everyone's install. `npm i -g playwright`, or point
`PLAYWRIGHT_MODULE` at an `index.js` you already have.

## Taking a reading

```sh
tools/perf/run.sh after
```

That builds the app, then measures it twice: once with no injected latency, for
the call counts, and once at 120ms per call, for the wall clock. Readings land
in `tools/perf/.out/` (git-ignored) and the table is printed at the end.

For a before/after pair, measure the current tree, then check out the earlier
commit — **it has to already carry the Phase 0 tracing, or there is nothing to
read** — build it, measure again under another label, and compare:

```sh
node tools/perf/report.mjs tools/perf/.out/before tools/perf/.out/after
```

Each row is reported twice, cold and warm, because the app keeps process-local
caches (`lib/security/repo-access.ts`: repo metadata 60s, the installation
allowlist 5min). Cold is what someone opening the app waits for; warm is what
the next page view costs. Quoting one of them alone misleads.

## Poking at it by hand

```sh
tools/perf/serve.sh --latency 120   # or no flag for no latency
# http://127.0.0.1:3100/workspace/testuser/notes
tools/perf/stop.sh
```

The server runs with `WEBSIDIAN_GH_TRACE=1`, so `tools/perf/.out/server.log`
carries a line per GitHub call and a summary per request. Signing in needs the
forged cookie:

```sh
node tools/perf/session.mjs cookie
```

## The files

| | |
| --- | --- |
| `fake-github.mjs` | The stand-in. In memory, content-addressed blobs, real commit parents, a branch ref that moves. `POST /__reset?notes=N` rebuilds it. |
| `session.mjs` | Forges the Auth.js session cookie and the MCP access token. |
| `serve.sh` / `stop.sh` | Bring the pair up and down. |
| `run.sh` | A full run: build, measure at 0ms and 120ms, print the table. |
| `measure.mjs` | Drives the operations and writes the readings. |
| `trace-log.mjs` | Reads the trace lines and attributes them to an operation. |
| `report.mjs` | The table, for one run or two. |
| `save-cost.mjs` | What a manual save costs **end to end in a browser** — see below. |
| `save-rounds.mjs` | Three saves in a row with no page load between: the acceptance check for the save guard. |
| `autosave-rounds.mjs` | Two autosaves with a pause between: the acceptance check for the amend sequence. |
| `move-correctness.mjs` | A three-note move, comparing the bytes at every new and old path. |
| `client-errors.mjs` | Any client-side error on the workspace and note pages. |
| `fake-gitlab.mjs` | A GitLab stand-in: one bare repository behind `git-http-backend`, Basic auth on a token. `POST /__reset`, `GET /__refs`. |
| `gitlab-backup-e2e.mjs` | The GitLab 退避コピー end to end — see the header of the file for the three processes it needs. |
| `daily-note-e2e.mjs` | Today's note from the outside: the button, `⌘⇧J`, and the unset case. Reseed (`serve.sh`) before each run — it writes a format to the workspace. |
| `note-toolbar-e2e.mjs` | The cluster: the arranged row (not beside the sidebar's, there when the sidebar is shut, drawn whole) and the open note's own Export/Save/pen beside it — same component, so the check is that they are the same shape. |
| `empty-repo-e2e.mjs` | A repository with no commits: the screen offers to make the first note instead of showing GitHub's error, and pressing it writes the first commit. Reseed before each run. |
| `search-e2e.mjs` | Opening Search and typing into it: the first visit (no stored index), the return visit (stored but not in memory) and a broad query answered against a warm one. Also checks that the result rows are rationed and that scrolling still reaches the rest. Wants a workspace with weight — `NOTES=400`, and the stand-in's notes are paragraphs now, because four-line notes make 400 of them 46KB and every scan 0ms. |
| `first-paint-e2e.mjs` | How long until the workspace is readable, in wall clock rather than GitHub calls — the snapshot removes no call, so `measure.mjs` cannot see it. Compares a first visit against a return one with the server warm throughout, on the median of several runs, because measuring cold-then-warm in one browser measures the server warming up. |
| `motion-e2e.mjs` | The motion tokens, read as computed styles with `prefers-reduced-motion` off and on. Catches the two failures that are invisible: a token that stops resolving (an empty duration is not an error, it is zero) and the one rule that answers the preference for every animation at once. Also presses a real button and reads the scale back. |
| `remote-moved-e2e.mjs` | Somebody else writing to the note you have open, as a real `contents` PUT: a clean buffer comes forward, an edited one is never overwritten and is told, and the reload swaps the content without a page load. A marker on `window` is what tells a swap from a reload. |
| `footnotes-e2e.mjs` | Footnotes at both ends: the mark beating CodeMirror's own link styling in the editor, ⌘-click between a reference and its note, and the read view's links landing on ids that exist. |
| `word-motion-e2e.mjs` | ⌃←/→ in the editor, pressed for real: Japanese stopping word by word, English unchanged. The binding has to beat the default keymap, which no unit test can see. |

#
### Probes that write leave the workspace changed

`remote-moved-e2e.mjs` rewrites `Note0.md` through the stand-in's contents
API, because that is the thing it exists to measure. `first-paint-e2e.mjs`
then looks for that note's original body and fails — not because anything is
broken, but because the note really did change.

`serve.sh` reseeds the stand-in every time it runs, so the fix is to run it
between probes rather than to run them back to back. A failure naming content
that another probe writes is this, not a regression.

## Some things a call count cannot see

Three of the probes exist because the table above would stay flat while the
app broke:

- **`autosave-rounds.mjs`** — `lib/github/amend.ts` coalesces consecutive
  autosaves into one commit (#369). If it stops amending it stacks a commit per
  idle pause, and if it amends against the wrong base it loses the newer text.
  Both cost the same number of calls. This types, pauses, types, pauses, and
  asserts **one** new commit holding both lines.
- **`move-correctness.mjs`** — a move has to find the sha of the blob it is
  moving. Take it from the wrong place and the batch still commits, still
  returns 200, and still leaves a file at the new path — holding the wrong
  note. This gives three notes distinct bodies and compares the bytes.
- **`save-rounds.mjs`** — the blob and commit SHAs guarding a save come from
  the previous save's own response. If they go stale the second save is a 409
  and the third never lands, which no count of the first save would reveal.

### `measure.mjs` cannot see everything

It measures server requests, so it sees a save's own route and stops there. It
cannot see a `router.refresh()` — that is a *second* request the browser makes
after the first one answers. Before #542 that second request re-ran the
workspace layout and the note page and was most of what saving cost: the route
showed 10 calls, the browser showed 10 and then 0.

**So any change that moves work between the server and the client has to be
checked with `save-cost.mjs`, not just `measure.mjs`.** A reading that looks
flat in one and halves in the other is the normal shape of such a change, not a
contradiction.

### Readings that cannot be trusted

Trace lines are attributed to an operation by how many have been consumed, not
by a byte offset into the log, because a slice can start mid-line and lose the
first call of a request — undercounting silently, in the flattering direction.
Every reading is cross-checked against the count each request summary keeps for
itself, and `report.mjs` names any disagreement and exits non-zero. A `!!` line
means the breakdown beside it is short; do not quote it.
