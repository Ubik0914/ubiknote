# Architecture and security

How the app keeps a GitHub token off the browser, how the MCP connector and the local workspace work, and the limits that follow.

## Security model

The whole point of UbikNote is that **the GitHub access token never reaches the
browser**:

- You never paste a Personal Access Token. Auth happens via a **GitHub App**
  (NOT a classic OAuth App — see below).
- The access token is stored **only inside the encrypted Auth.js JWT**
  (the session cookie). It is intentionally left out of the `session` object.
- `/api/auth/session` therefore **does not** contain the access token.
- All GitHub API calls run **server-side only**. Every module under
  `lib/github/*`, `lib/security/*` and `lib/auth/token.ts` starts with
  `import "server-only"`, so a build fails if any client component imports them.
- Embedded images are streamed through `/api/github/asset`, so even binary
  assets from private repos are fetched server-side with the token.

Additional protections:

- **Repository allowlist** (`lib/security/repo-access.ts`): every API route
  verifies that the target repository (by **GitHub repository id**, so renames
  don't bypass it) belongs to the user's GitHub App installation. Repos the
  user did not explicitly grant are rejected with 403 even if the token could
  technically reach them.
- **Markdown-only writes** (plus `.meta`): `PUT`/`DELETE`/batch operations
  accept `.md` paths and reject protected paths (`.github/`, dotfiles,
  lockfiles, `package*.json`, Dockerfile, YAML, shell scripts, …). The sole
  exception is the per-folder **`.meta`** file (see the docs page on tasks), whose
  content writes are allowed but validated as a small JSON document and capped
  in size. Because the writable surface is limited to Markdown notes and
  `.meta`, committing directly to the default branch is allowed by default — a
  workspace is a notes repo, not a codebase.
- **Optional default-branch write guard**: set
  `BLOCK_DEFAULT_BRANCH_WRITES=true` to reject writes to the default branch
  with 403 (for deployments that prefer a dedicated edits branch + PR flow).
- **Same-origin enforcement**: write routes reject cross-origin requests via
  `Sec-Fetch-Site`/`Origin` checks on top of SameSite cookies.
- **Rate limits & size caps**: per-user write budget (30/min), batch caps
  (max 50 operations, 1 MiB total content), 1 MiB per note, and a budget +
  60 s cache on the API-hungry `recent-files` route. The limiter is in-memory
  (per serverless instance) by default; set `UPSTASH_REDIS_REST_URL` +
  `UPSTASH_REDIS_REST_TOKEN` (see [Environment variables](./setup.md#environment-variables)) to enforce the budget
  in shared Redis across instances, which degrades back to in-memory if the
  store is unreachable.
- **In-memory state is per-instance (best-effort)**: the allowlist/repo-metadata
  caches (`lib/security/repo-access.ts`), and the rate limiter unless a shared
  store is configured, are process-local. On a multi-instance serverless
  deployment each warm instance caches independently, so cache invalidation
  doesn't fan out across instances (and, without the shared store, the effective
  rate limit scales with the instance count). This is a deliberate best-effort
  tradeoff: GitHub's own token-scoped API rate limits and its App-installation
  access control are the real backstop (a stale positive cache can't grant
  access GitHub itself refuses), and the allowlist check already re-reads on a
  miss so newly-granted repos aren't stuck behind a stale cache. The rate limiter
  can be backed by shared Redis (see above); moving the allowlist cache to a
  shared store is still open in issue #169.
- **Audit log**: every committed write emits a single-line JSON record
  (`type: "vaulter_audit"`) with user id/login, repo id, branch, path, op,
  before/commit SHAs, GitHub request id, IP and user agent. On Vercel, attach
  a **log drain** to retain these append-only.
- **Sign-out revokes the GitHub token** server-side
  (`DELETE /applications/{client_id}/token`), so a signed-out session leaves
  no usable credential behind.
- **Session lifetime** is 30 days (`auth.ts`), and rolling — Auth.js re-issues
  it on activity, so an active user stays signed in and only a month of
  inactivity ends the session.

## Why a GitHub App (not an OAuth App)?

A classic OAuth App needs the `repo` scope to touch private repos, which
grants read/write to **every** private repository the user can access. A
GitHub App user token is automatically limited to the repositories the user
selected when installing the App, so a leaked token's blast radius is only
the repos explicitly connected. The server-side allowlist mirrors that
installation list and fails closed if it cannot be read.

## MCP connector

A workspace can be attached to an MCP host — claude.ai's custom connectors, Claude
Desktop, or anything else that speaks MCP — by pointing it at
`https://<your-deployment>/api/mcp`. Those hosts require OAuth 2.1 with
Dynamic Client Registration and PKCE (a URL plus a hand-pasted bearer token is
not accepted), so this app is a small authorization server as well as an MCP
server. The client discovers everything it needs from the 401 the endpoint
answers with; there is nothing to configure by hand beyond the URL.

Signing in during that flow lands on a consent screen that asks **which single
workspace** to connect. The token issued covers that one repository and nothing
else, and the workspace tools it unlocks are built on the same `lib/github/*`
and `lib/workspace/*` helpers as every other route: `search_notes`,
`list_notes`, `read_note`, `backlinks` and `note_history` to find and read;
`write_note`, `append_note`, `edit_notes`, `move_note`, `delete_note` and
`undo_change` to change; `list_tasks` and `complete_task` for the workspace's
`- [ ]` lines. A
connector is therefore just another authenticated caller of an already-audited
surface: Markdown-only, protected paths excluded, the repository allowlist
checked on every call, one audit line per written path. It gets no shell and no
GitHub token.

`search_notes` matters more than its size suggests: without it, finding a note
meant listing every path and reading each one, which for a few hundred notes is
a few hundred calls and the whole workspace through the model's context.
`backlinks` resolves links the way the renderer and the rename do, so what it
reports is exactly the set a rename would rewrite. `edit_notes` puts several
changes in one commit, so reorganising a folder leaves one history entry
describing the change rather than one per file. `undo_change` reverts a change
as a new change on top, which is what makes it safe to hand to something that
writes on its own.

A connector reads, thinks, and only then writes, so `read_note` reports the
note's version and `write_note` takes it back as `expected_sha`: the write is
refused, with nothing written, if the note changed in between, rather than
replacing a change the connector never saw. Omitting it overwrites as before,
which is what creating a note needs. `append_note` covers the common case
without a version at all — it does not send the note's existing text back and
forth, and it is guarded the same way underneath.

One more tool, `fetch_page`, reads one public web page and returns its article
as Markdown, so a connector can clip a page into the workspace through this
app's own extractor rather than its own fetcher. It is the only tool that
reaches outside the workspace, and it reaches through `lib/net/fetch-page.ts`
— the same SSRF fence the in-app URL import has always used: public http(s)
only, every resolved address checked, each redirect hop re-checked, capped and
timed out, HTML read as text. It is refused outright once the App loses access
to the connected workspace, rate limited per account (10/min), and audited on
every call including the refusals; the entry records the address and the
outcome, never the page.

**What "no database" costs here.** This app has no persistent store, so every
OAuth artifact is a *sealed value* rather than a row: encrypted and
authenticated with a key derived from `AUTH_SECRET` (`lib/auth/sealed.ts`), so
the value itself is the record. The client_id carries its own registration;
the access token carries the user, the workspace, and the GitHub token it acts
with. Two consequences follow, and both are deliberate:

- **Individual tokens cannot be revoked.** An access token stays valid until
  it expires (1 hour; never longer than the GitHub token inside it). What does
  revoke everything at once is the GitHub side — signing out revokes the
  GitHub token server-side, as does removing the App's authorization on
  GitHub, and either kills every connector token derived from it immediately.
  Rotating `AUTH_SECRET` invalidates them all too.
- **Single-use authorization codes are enforced best-effort.** With
  `UPSTASH_REDIS_REST_URL` + `_TOKEN` configured, redemption is an atomic
  `SET NX` in the shared store and a replay is refused outright. Without it, a
  per-instance memory catches replays that land on the same warm instance and
  misses the rest. Either way a code lives 60 seconds, is bound to one client
  and one exact redirect URI, and needs the PKCE verifier to redeem — so a
  replay is only useful to whoever already holds the verifier, which is the
  legitimate client. **Set Upstash if you want the spec-strict guarantee.**

## Routes

| Path                                       | Purpose                          |
| ------------------------------------------ | -------------------------------- |
| `/`                                        | Landing page                     |
| `/login`                                   | GitHub sign-in                   |
| `/local`                                   | Local workspace (IndexedDB, no sign-in) |
| `/local/note/[...path]`                    | Local note deep link             |
| `/local/new`                               | New local note (draft)           |
| `/workspaces`                                  | Repository list                  |
| `/workspace/[owner]/[repo]`                    | Workspace shell (tree + welcome)     |
| `/workspace/note/[owner]/[repo]/[...path]`    | Note (view / edit)               |
| `/workspace/[owner]/[repo]/new`                | New note draft                   |
| `/api/auth/[...nextauth]`                  | Auth.js endpoints                |
| `/api/github/repos` `tree` `file` `asset` `batch` `recent-files` | Server-side GitHub proxies |
| `/api/mcp`                                 | MCP endpoint for external connectors |
| `/oauth/authorize` `/oauth/token` `/oauth/register` | OAuth 2.1 authorization server |
| `/.well-known/oauth-authorization-server` `/.well-known/oauth-protected-resource` | OAuth discovery (RFC 8414 / RFC 9728) |
| `/robots.txt` `/sitemap.xml`               | Crawler directives (app/robots.ts, app/sitemap.ts) |
| `/opengraph-image` `/og/docs/[slug]`       | Generated social cards            |

## SEO and social previews

The public surface is the docs (`/docs`, `/docs/<slug>`) and `/contact`.
Everything else renders someone's own notes, is a form, or is an endpoint —
so it is kept out of search results in both of the ways that matter:
`robots.txt` asks a crawler not to fetch it, and the pages carry
`robots: { index: false }` for a crawler that fetched anyway, following a
link from somewhere we don't control. `lib/seo/site.ts` holds the one list
those two read from.

- **Address.** `lib/seo/site.ts`'s `siteUrl()` decides the site's public
  address once, for `metadataBase`, canonical links, the sitemap and the
  absolute URLs inside JSON-LD. `NEXT_PUBLIC_SITE_URL`, else `AUTH_URL`, else
  Vercel's *production* domain — so a preview deployment's metadata points at
  production rather than competing with it in an index.
- **Titles and descriptions.** Each docs page takes them from its own
  Markdown frontmatter. `/docs` and `/docs/<first-slug>` render the same page,
  so the bare `/docs` is the canonical of the pair.
- **Social cards.** `app/opengraph-image.tsx` for the site;
  `app/og/docs/[slug]/route.tsx` for each doc, carrying that doc's title. Both
  draw with the docs site's own Kanagawa palette. The docs are in Japanese and
  `next/og` ships only a Latin face, so `lib/seo/og-font.ts` fetches a Noto
  Sans JP subset containing exactly the characters on the card — see the file
  for why the User-Agent is a stale one. A fetch failure degrades to a
  Latin-only card rather than a broken image route.
  - The doc cards are a route handler rather than an `opengraph-image.tsx`
    beside the page because the docs live under an optional catch-all
    (`/docs/[[...slug]]`), and Next refuses any segment after one.
- **Structured data.** `lib/seo/structured-data.ts`: `WebSite` +
  `SoftwareApplication` on every page (from the root layout), and
  `TechArticle` + `BreadcrumbList` on each doc, referencing the site nodes by
  `@id`.
- **404.** `app/not-found.tsx` lists every documentation page by name, read
  from the same loader the sidebar uses, so it cannot drift out of date.

## Notes and limitations

- Only `.md` files are treated as notes; only `.md` files can be written or
  deleted through the API. That restriction is why default-branch commits are
  allowed out of the box; set `BLOCK_DEFAULT_BRANCH_WRITES=true` if you want
  a dedicated-branch/PR flow instead.
- The file tree uses a single recursive `git/trees` call; very large repos may
  be reported as `truncated` by GitHub.
- Full-text search and backlinks read the workspace's search index, which
  covers up to 5,000 notes of 256 KiB each. The local workspace reads its
  notes directly.
- The rate limiter and allowlist cache are per serverless instance
  (best-effort). For strict global limits, back them with a shared KV store.
- **Local workspace** (`/local`): a sign-in-free workspace whose notes live entirely on
  the device — nothing is sent to a server. It reuses the *same* components as
  the GitHub workspace — the same `WorkspaceShell`, file tree, `NoteView` editor,
  command palette and Markdown renderer — so it behaves identically:
  create/rename/delete/move notes and folders (context menu, drag & drop), the
  inline-title rename, lock/edit modes, autosave, `[[wiki link]]` navigation and
  rewrite-on-rename, the outline aside, split view and `⌘K` fuzzy search all
  work. The single switch is the storage layer: `lib/workspace/file-api.ts` and
  `lib/workspace/save-note.ts` detect the reserved local owner/repo (see
  `lib/workspace/workspace-ref.ts`) and read/write through `lib/workspace/local-store.ts`
  instead of the GitHub API. It's private to that device, so clearing site
  storage (or leaving a linked folder untouched) doesn't sync across devices.
  Server-only features are unavailable there: workspace-wide full-text search,
  commit history (Undo, "recently updated"), and the MCP connector.

  Two storage backends. Which one is a question the workspace asks before it
  opens (`components/local/local-storage-picker.tsx`), and the answer is
  remembered, so it is asked once rather than on every visit; the sidebar
  account menu changes it later.
  - **A linked folder on disk** — offered first, and what "local" is really
    for. See below.
  - **Browser storage**: notes live in **IndexedDB**
    (`lib/workspace/local-store-idb.ts`) as copies, private to that browser on
    that device. Entered only by choosing it. It used to be the silent
    default, which meant notes people meant to keep sat somewhere a cleared
    cache erases and no other program can see, without anyone having picked
    that. `lib/workspace/local-store-choice.ts` holds the rule, on its own and
    unit-tested.
  - **A linked folder on disk** (Chromium only, via the File System Access
    API — `lib/workspace/local-store-fs.ts`): notes are the *actual files* under a
    folder you pick with "Open a folder on this device", so editing one here
    changes the same file another app on the machine would see. Only `.md`
    files (plus the `.meta` empty-folder marker) are tracked — everything
    else already in the folder (images, `.git`, other documents) is left
    completely alone. The linked folder is remembered across reloads; when
    the browser needs to re-confirm write access, the picker (and the menu)
    offers a one-click reconnect instead of silently falling back to browser
    storage. Safari and Firefox don't implement the File System Access API, so
    there the folder option explains itself and browser storage is the
    available answer.

  `lib/workspace/local-store.ts` is the dispatcher between the two — every other
  module (`file-api.ts`, `save-note.ts`, the `/local` route, the command
  palette, …) calls the same functions either way and has no idea which
  backend is answering.
