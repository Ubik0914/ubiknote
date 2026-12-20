# Checks and tests

What CI runs, how the unit and end-to-end suites are split, and how to measure the app's GitHub traffic.

## Checks

CI (`.github/workflows/ci.yml`) runs these on every push/PR; run them locally
before pushing:

```bash
npm run lint       # ESLint (must be clean)
npm run typecheck  # `next typegen` then `tsc --noEmit`
npm test           # Vitest unit tests
npm run build      # production build
npm run test:e2e   # Playwright end-to-end, against the build above
```

> `typescript` is pinned to `^6`, not `^7`, and the pin is load-bearing:
> `typescript-eslint` (inside `eslint-config-next`) works through the TS 6
> compiler API, and TypeScript 7 does not ship one — its package exports only
> the new `unstable/*` surface. On TS 7 `npm run lint` does not report
> findings, it refuses to start: `typescript-eslint does not support TS 7.0`.
> Leave the pin until `typescript-eslint` supports TS ≥ 7.1
> ([typescript-eslint#10940](https://github.com/typescript-eslint/typescript-eslint/issues/10940)).
> `tsc` for `npm run typecheck` is the same TS 6, and the suite passes on it.

> `npm run typecheck` runs `next typegen` first on purpose: `PageProps` /
> `LayoutProps` are route types Next generates into `.next/types`, so a bare
> `tsc --noEmit` on a fresh checkout fails until they exist.

## Tests

Vitest runs two projects (`vitest.config.mts`), split by what a test needs
rather than by where it lives:

| Project | Environment | Picks up | For |
| --- | --- | --- | --- |
| `node` | plain Node | `**/*.test.ts` | pure functions, and network-boundary modules driven with a stubbed `fetch` |
| `dom` | jsdom | `**/*.test.tsx` | hooks and components that need a document |

The split is what keeps the suite fast: jsdom costs real startup time per file,
so a test opts into it by being named `.test.tsx`. Reach for the `node` project
by default — most logic worth testing is, or can be made, a pure function
(`components/note-view-helpers.ts` is the pattern: pull the decision out of the
component, test it there).

```bash
npm test                      # both projects
npx vitest run --project node # just the fast ones
npx vitest --project dom      # watch mode, DOM only
```

`test/setup-dom.ts` unmounts rendered trees between tests. It has to be
explicit: Testing Library only auto-cleans when Vitest's `globals` are on, and
this suite imports `describe`/`it`/`expect` by hand.

`.nvmrc` names the Node version, and CI reads it (`node-version-file`), so
`nvm use` here gives you the same runtime the pipeline uses. Keep them in step:
jsdom in particular raises its Node floor between majors, and a devDependency
that installs fine on a newer local Node can still fail `npm ci` on CI's.

Server-side modules start with `import "server-only"`, which throws outside a
server bundle — `test/server-only-stub.ts` is aliased in so they can still be
unit-tested. To test an API route, mock its collaborators (`@/auth`,
`@/lib/auth/token`, `@/lib/security/repo-access`) with `vi.mock` and call the
exported `GET`/`POST` directly; see `app/api/github/tree/route.test.ts`.

## End-to-end tests

`e2e/*.spec.ts` drive the built app in Chromium with Playwright (#888). They
run against the **local workspace** — notes in the browser's own IndexedDB,
written straight into it by `e2e/local.ts` — so they need no GitHub account,
token or network, and CI runs them on every pull request after the build.
Each test checks what the feature left in the workspace's files, not only
what is on screen: the slash menu, a table, moving a block, a task ticked in
read mode, a comment, a canvas card moved, a card moved on a database board.

```bash
npm run build && npm run test:e2e          # starts `next start` on :3100 itself
E2E_BASE_URL=http://localhost:3000 npm run test:e2e   # against a running `next dev`
npx playwright install chromium            # once, for Playwright's own browser
PW_CHROMIUM_PATH=/usr/bin/google-chrome npm run test:e2e   # or use a Chrome you have
```

A failed test keeps a trace in `test-results/`; open it with
`npx playwright show-trace <path>`.

## Measuring the GitHub traffic

How fast the app feels is mostly a question of how many times it calls GitHub
and which of those calls wait for which. `tools/perf/` measures both, running
the real application against an in-memory GitHub stand-in whose latency you
choose — so "six calls" becomes "720ms if they are serial, 240ms if they are
not", which is usually the thing worth knowing.

```bash
tools/perf/run.sh after        # build, measure, print the table
tools/perf/serve.sh            # or just bring it up and poke at it
```

Set `WEBSIDIAN_GH_TRACE=1` on any server to get the underlying log: one line
per GitHub call and one summary per request (`lib/github/trace.ts`). Paths are
normalised before anything is written — owner, repo, branch, blob SHA and file
path all become placeholders — and no token or file content ever reaches it.

See `tools/perf/README.md`, which is also honest about what a stand-in cannot
tell you.
