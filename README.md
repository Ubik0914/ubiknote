# UbikNote

A web editor for **Markdown workspaces stored in a GitHub repository**.
Sign in with GitHub, pick a repo, and read and write its Markdown notes
from the browser — including private repositories. Edits are committed
straight back to the repo; wiki links, embedded images, frontmatter,
Mermaid diagrams and an outline are all supported out of the box.

Built with **Next.js (App Router) + TypeScript + Auth.js (NextAuth v5) +
Tailwind CSS** and designed to deploy on **Vercel**.

## Setting it up (clone → running)

Read this top to bottom once. Each step says what you should see, so you know
whether it worked before moving on. The reference tables live further down:
[Environment variables](#environment-variables), [GitHub App
setup](#github-app-setup), [Deploy to Vercel](#deploy-to-vercel).

### What you need first

| | |
| --- | --- |
| Node.js | The version in [`.nvmrc`](./.nvmrc). `nvm use` in the repo picks it up, and CI reads the same file — so this is the runtime the pipeline uses |
| npm | Ships with Node. The lockfile is npm's; there is no yarn/pnpm setup here |
| git | To clone |
| A GitHub account | For step 4 onward. Steps 1–3 need nothing |

No database, no Docker, no services to start. The install is about **786 MB in
`node_modules`** (868 packages), so give it a minute and some disk.

### 1. Clone and install

```bash
git clone https://github.com/<you>/<your-fork>.git
cd <your-fork>
nvm use                 # or switch to the .nvmrc version however you like
npm ci                  # not `npm install` — see below
```

Use **`npm ci`**: it installs exactly the lockfile and leaves it untouched.
`npm install` works, but if your npm is older than the one that wrote the
lockfile it rewrites parts of it, and you get a dirty `package-lock.json` you
did not mean to change.

### 2. Start it with no configuration at all

```bash
npm run dev
```

Open <http://localhost:3000>. You will land on `/docs` — that redirect is
correct, because you are not signed in yet.

> **If `npm run dev` stops immediately** with a Next.js security-upgrade
> notice instead of starting, the installed Next version is covered by a
> published advisory. That is Next's own nudge (this repo opts into it with
> `experimental.agentUpgrade: "security"` in `next.config.ts`), not a failure
> of your setup. Run the same command again and it continues; `npm run build`
> does the same thing once. The real fix is to upgrade Next — the notice names
> the target version.

### 3. See it actually work, before touching GitHub

Go to **<http://localhost:3000/local>**.

This is the sign-in-free workspace: notes live in your browser (IndexedDB) or
in a folder you pick on disk, and no server is involved. It runs the *same*
editor, file tree, command palette and renderer as the GitHub workspace, so
it is the fastest honest answer to "does this thing work on my machine".
Create a note, rename it, link to another with `[[...]]`.

Everything up to here needs **no `.env.local`, no GitHub App, no secrets**.
If `/local` works, your toolchain is fine and anything that breaks later is
configuration.

What does *not* work yet: signing in. `/login` renders, but pressing the
button fails, and the server log says:

```
[auth][error] MissingSecret: Please define a `secret`.
```

That is step 4.

### 4. Create your environment file

```bash
cp .env.example .env.local
```

Then generate a session secret and put it in `AUTH_SECRET`:

```bash
openssl rand -base64 32
```

> Older instructions (including elsewhere in this README's history) said
> `npx auth secret`. **Do not rely on it now**: that package name today
> resolves to a different CLI, which prints `BETTER_AUTH_SECRET=…` to the
> terminal and writes no file. The value it prints is a fine random secret,
> but you must paste it in yourself and under the right name. `openssl` has
> no such ambiguity.

Leave `AUTH_URL=http://localhost:3000` as it is for local work. It is what
builds your OAuth callback URL, which you need in the next step.

### 5. Create the GitHub App

It must be a **GitHub App**, not a classic OAuth App — [the reason
why](#why-a-github-app-not-an-oauth-app) is that an App token is confined to
the repositories you select, and an OAuth App's `repo` scope is not.

Full field-by-field steps are in [GitHub App setup](#github-app-setup). The
two values people get wrong:

- **Callback URL** — it is `AUTH_URL` + `/api/auth/callback/github`. Rather
  than assembling it by hand, ask the running app what it will send:

  ```bash
  curl -s localhost:3000/api/auth/providers
  ```

  ```json
  {"github":{"id":"github","name":"GitHub","type":"oauth",
   "signinUrl":"http://localhost:3000/api/auth/signin/github",
   "callbackUrl":"http://localhost:3000/api/auth/callback/github"}}
  ```

  Paste that `callbackUrl` verbatim. (If this endpoint 500s, `AUTH_SECRET` is
  still missing — back to step 4.)
- **"Request user authorization (OAuth) during installation"** — switch it
  **on**. Without it the install finishes but sign-in never gets a user token.

Permissions: `Contents: Read & write`, `Metadata: Read-only`, and
`Administration: Read & write` only if you want to create repositories from
inside the app. Webhooks: off.

Copy the **Client ID** into `AUTH_GITHUB_ID` and generate a **Client Secret**
into `AUTH_GITHUB_SECRET`.

### 6. Install the App on your own account

On the App's page, **Install App** → your account → **Only select
repositories** → pick the repo(s) you want to edit as workspaces.

**This selection is the allowlist the server enforces.** It is not a
convenience; `lib/security/repo-access.ts` checks every API call against the
installation by repository id, so a repo you did not tick here is rejected
with 403 even though your token could technically reach it. If a workspace is
missing later, this is almost always why.

Optionally set `GITHUB_APP_SLUG` (the App's URL slug) in `.env.local`, and the
landing page will show a direct "install on more repositories" link for it.

### 7. Restart and sign in

```bash
npm run dev
```

Restart it — `.env.local` is read at startup, not watched. Then:

1. <http://localhost:3000/login> → **Sign in with GitHub**.
2. You should be sent to `github.com/login/oauth/authorize` and come back.
   The only scope requested is `read:user`; repository access comes from the
   App installation, not from OAuth scopes.
3. You land on **`/workspaces`** listing the repositories you ticked in step 6.
4. Open one, create a note, save it. Check the repo's commit history on
   GitHub — your save is a commit there. That is the whole app proven
   end to end.

### 8. Run the checks before you push anything

See [Checks](#checks) for what each one does. In a clean checkout today:

| Command | Status |
| --- | --- |
| `npm run typecheck` | passes |
| `npm test` | passes — 127 files, 1,456 tests, about 12 s |
| `npm run build` | passes |
| `npm run lint` | passes — 2 warnings, 0 errors |

The two warnings are `@next/next/no-location-assign-relative-destination` in
`components/new-repo-button.tsx` and `components/repositories-tree.tsx`. They
are warnings, so `npm run lint` exits 0 and CI is green; they are also real,
and fixing them is a reasonable first contribution.

> **If `npm run lint` dies with `typescript-eslint does not support TS 7.0`**,
> something has moved `typescript` back to 7. `typescript-eslint` only speaks
> the TS 6 compiler API — TypeScript 7 does not export one — so `package.json`
> pins `typescript: ^6` on purpose. A dependabot major bump to 7 broke lint for
> two and a half weeks before anyone noticed, precisely because the thing it
> broke was the check that would have reported it.

### Then what

- Deploying: [Deploy to Vercel](#deploy-to-vercel). The only extra step beyond
  the env vars is pointing the GitHub App's callback URL at the production
  domain.
- Renaming your fork: the name and icon are **not** covered by the MIT grant
  (see [License](#license)), so give it your own. `docs/design/rename-to-flint.md`
  maps what is safe to rename and what is already in users' hands.
- Japanese walkthrough of the same ground, plus operations: `docs/self-hosting.md`.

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
  exception is the per-folder **`.meta`** file (see _Tasks_ below), whose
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
  `UPSTASH_REDIS_REST_TOKEN` (see _Environment variables_) to enforce the budget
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

## Features

### Editing

- **In-place Markdown editor** (CodeMirror 6) with live syntax styling,
  three modes — view / edit / side-by-side split preview — and a mobile
  preview toggle
- **Markdown toolbar**: headings, bold/italic/strikethrough, inline code,
  lists, task lists, blockquotes, code blocks, links and wiki links; floats
  above the soft keyboard on mobile
- **Inline title**: the note's name shows as an editable heading at the top of
  the note (Obsidian-style); editing it renames the note, and a new note is
  named straight from its title
- **Commit-on-save**: every save is a Git commit to the workspace repo (with an
  audit log entry); renames are committed as atomic batch operations
- **File management from the tree**: create, rename and delete notes and
  folders (context menu / long-press on touch), drag & drop to move files

### Navigation & search

- **Command palette** (`⌘G` / `⌘K`): fuzzy file search with sort by name,
  recently opened or recently updated
- **Three-pane workspace layout**: file tree, note, and outline + frontmatter
  properties sidebar; the open note's path shows in the browser tab title
- **Split pane**: open a wiki-linked note side by side with the current one
- Sidebar state (width, open folders, hidden-dotfile toggle) persists across
  sessions

### Rendering

- Markdown with GFM (tables, task lists, …) and code-block copy buttons
- `[[wiki link]]` / `[[Note|Alias]]` resolution to internal routes
- `![[image.png]]` embeds served via the server-side asset route
- Mermaid diagram rendering
- YAML frontmatter parsing (gray-matter) shown as collapsible properties

### Tasks

- **Tick boxes where you read**: a `- [ ]` item can be ticked in the read view.
  The box changes at once; the commit waits until you leave the note, so a run
  of ticks is one commit.
- **Across the workspace**: a ```` ```dataview ```` block with a `TASK` query
  (beta) lists task items from many notes, and the MCP connector's
  `list_tasks` / `complete_task` read and tick them from an AI client.
- **Opt-in per folder via `.meta`** (for `list_tasks`): scanning is off by
  default. A folder's `.meta` (the same file that lets an empty folder survive
  in git) is promoted to a small JSON document; setting
  `{"tasks":{"scan":"include"}}` opts that folder **and its descendants** in.
  Unknown keys are preserved, so `.meta` can grow to hold other per-folder
  settings later.

### Appearance & platform

- Dark mode plus 40 switchable color themes (Kanagawa, Nord, Dracula, Gruvbox,
  Catppuccin, Tokyo Night, Solarized, Rosé Pine, One Dark, Harbor, Monokai,
  Ayu, Everforest, Flexoki, Charcoal, Workbench, Tomorrow, Dark Modern,
  Oxocarbon, Nightfox, and more, …) stored in `.axisnote/`
- Responsive mobile layout with touch gestures (swipe left to close the sidebar)
- GitHub sign-in / sign-out (with server-side token revocation);
  unauthenticated users are redirected to `/login`

The outline sidebar also lists **backlinks** (every note that links to the
open one, with the line it is on), and the command palette searches note
bodies and tags as well as file names.

### Android app

`tools/android/` builds an APK: a Trusted Web Activity, so the page runs in the
user's own Chrome — same engine, same storage, same session as the browser —
with no browser chrome around it and a launcher icon in front of it. There is
no native code, and so no capability the installed PWA doesn't already have;
what it adds is an app-drawer entry, an install that survives a browser data
clear, and something you can sideload or put on Play.

`twa-manifest.json` is the tracked source of truth (mirroring `app/manifest.ts`);
the Gradle project Bubblewrap generates around it is build output. Running
`tools/android/build.sh` needs a JDK and reachable Google servers for the
Android SDK and androidx, so the APK is built on a real machine rather than in
this repo's agent sandbox, whose network policy denies `dl.google.com`.

Set `ANDROID_PACKAGE_NAME` and `ANDROID_CERT_FINGERPRINTS` on the deployment
afterwards: they are what `/.well-known/assetlinks.json` serves, which is how
Chrome decides the app really belongs to this site. Until both are set the path
404s and the app launches with a URL bar across the top. See
`tools/android/README.md`.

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

## MCP connector (beta)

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

## Environment variables

Copy `.env.example` to `.env.local` and fill in:

| Variable                      | Description                                                                |
| ----------------------------- | -------------------------------------------------------------------------- |
| `AUTH_SECRET`                 | Session encryption secret. Generate with `openssl rand -base64 32`. (Not `npx auth secret` — that package name now resolves to another CLI, which prints `BETTER_AUTH_SECRET` and writes nothing.) |
| `AUTH_SECRET_PREVIOUS`        | (Optional) Previous secret, set only while rotating `AUTH_SECRET`.         |
| `AUTH_GITHUB_ID`              | GitHub **App** Client ID.                                                  |
| `AUTH_GITHUB_SECRET`          | GitHub **App** Client Secret.                                              |
| `GITHUB_API_URL`              | (Optional) GitHub REST API base. Default: `https://api.github.com`. On GitHub Enterprise Server, typically `https://<host>/api/v3`. |
| `GITHUB_WEB_URL`              | (Optional) GitHub web base, for OAuth token exchange and the App installation link. Default: `https://github.com`. |
| `GITHUB_APP_SLUG`             | (Optional) Your GitHub App's URL slug. Set it and the landing page shows a direct link to install the App on more repositories (`app/page.tsx`); unset, there is no link. |
| `AUTH_URL`                    | App URL (e.g. `http://localhost:3000` or your Vercel URL). Also the OAuth **issuer** advertised to MCP connectors, so it must match the origin they connect to. |
| `BLOCK_DEFAULT_BRANCH_WRITES` | (Optional) `true` to reject commits to the default branch. Default: off (Markdown-only writes may go straight to main). |
| `DISABLE_REPO_ALLOWLIST`      | (Optional, **dev only**) `true` to skip the installation allowlist check when testing with a classic OAuth App. Never set in production. |
| `UPSTASH_REDIS_REST_URL`      | (Optional) Upstash Redis REST URL. Set with the token below to enforce write rate limits across all serverless instances (issue #169), to make MCP connector authorization codes strictly single-use, to share who has a note open across instances, and to keep the copies of notes published to the web (`/p/…`, #867). Unset → per-instance in-memory fallback for the first three; publishing is unavailable in production without it. |
| `UPSTASH_REDIS_REST_TOKEN`    | (Optional) Upstash Redis REST token. Required together with the URL above.  |

> Keep Production / Preview / Development environment variables separated and
> never reuse the production `AUTH_SECRET` in preview deployments.

When `UPSTASH_REDIS_REST_URL` + `UPSTASH_REDIS_REST_TOKEN` are set, the per-user
write budget is enforced in shared Redis (a fixed window per user), so the limit
holds across a multi-instance serverless deployment instead of scaling with the
instance count. If the store is unreachable the app degrades to the in-memory
limiter rather than blocking writes. Any Upstash-compatible Redis REST endpoint
(e.g. Vercel KV) works.

### Rotating `AUTH_SECRET`

Anyone holding `AUTH_SECRET` can decrypt session cookies (and the GitHub
tokens inside them), so rotate it periodically and immediately after any
suspected leak:

1. Set `AUTH_SECRET_PREVIOUS` to the current value of `AUTH_SECRET`.
2. Set `AUTH_SECRET` to a fresh value (`npx auth secret`).
3. Deploy. Existing sessions keep working (decrypted with the old secret);
   new/refreshed sessions are encrypted with the new one.
4. After the session lifetime (30 days — `auth.ts`) has passed, remove
   `AUTH_SECRET_PREVIOUS` and deploy again.

## GitHub App setup

1. Go to **GitHub → Settings → Developer settings → GitHub Apps → New GitHub App**.
2. **Homepage URL**: your app URL (e.g. `http://localhost:3000`).
3. **Callback URL**:
   - Local: `http://localhost:3000/api/auth/callback/github`
   - Vercel: `https://<your-app>.vercel.app/api/auth/callback/github`
   - Enable **"Request user authorization (OAuth) during installation"**.
4. **Webhook**: can be disabled for this app.
5. **Permissions**: `Contents: Read & write`, `Metadata: Read-only`, and
   `Administration: Read & write`.
   `Administration` is required to create new repositories from within the app
   (`POST /user/repos`) and to attach them to the installation so they are
   immediately usable; omit it if you do not need in-app repo creation. Nothing
   else.

   Changing an existing App's permissions requires each installation to accept
   the update (GitHub shows a "review and accept new permissions" prompt)
   before the new access takes effect.
6. Create the app, copy the **Client ID** and generate a **Client Secret**
   into your env vars.
7. **Install the App** on your account and select **Only select repositories**,
   picking the repo(s) you want to use as workspaces. This selection is the
   allowlist the server enforces.

## Local development

```bash
npm ci                       # exact lockfile; `npm install` may rewrite it
cp .env.example .env.local   # then fill in the values
npm run dev
```

Open http://localhost:3000. First run from a clean checkout: see
[Setting it up](#setting-it-up-clone--running) for the ordered walkthrough,
including what works before you have any credentials at all.

### Checks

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

### Tests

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

### End-to-end tests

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

### Measuring the GitHub traffic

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

## Deploy to Vercel

1. Push this repo to GitHub and import it into Vercel.
2. Add the environment variables above in **Project → Settings → Environment
   Variables**. Set `AUTH_URL` to your production domain.
3. Update the GitHub App's callback URL to the production domain.
4. (Recommended) Attach a **log drain** so `vaulter_audit` records are
   retained append-only for incident response.
5. Deploy. `next build` runs on Turbopack by default.

## Notes & limitations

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

## License

MIT — see [LICENSE](./LICENSE). Fork it, change it, ship it.

Two things the MIT grant does not reach, spelled out in [NOTICE](./NOTICE):

- **The name and the icon are not licensed.** "UbikNote", the app icon and the
  project's visual identity stay with the author. Release your fork under its
  own name. (#472 tracks pulling the name out of the code so that renaming is
  an edit rather than a search-and-replace.)
- **Moral rights survive the licence.** The author is in Japan, where moral
  rights are personal to the author and cannot be waived by contract. This does
  not restrict modifying or redistributing the software — MIT permits both and
  the author treats both as fine. It reaches only presenting a modified version
  as the author's own unmodified work.

Article 9 of the terms ([docs/terms.md](./docs/terms.md)) says the same thing in
the author's own words.
