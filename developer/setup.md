# Setup and deployment

The full walkthrough from a fresh clone to a deployed instance, and the reference tables it points to.

## From clone to running

Read this top to bottom once. Each step says what you should see, so you know
whether it worked before moving on. The reference tables live further down:
[Environment variables](#environment-variables), [GitHub App
setup](#github-app-setup), [Deploy to Vercel](#deploy-to-vercel).

### What you need first

| | |
| --- | --- |
| Node.js | The version in [`.nvmrc`](../.nvmrc). `nvm use` in the repo picks it up, and CI reads the same file — so this is the runtime the pipeline uses |
| npm | Ships with Node. The lockfile is npm's; there is no yarn/pnpm setup here |
| git | To clone |
| A GitHub account | For step 4 onward. Steps 1–3 need nothing |

No database, no Docker, no services to start. The install is about **786 MB in
`node_modules`** (868 packages), so give it a minute and some disk.

### 1. Clone and install

```bash
git clone https://github.com/Ubik0914/ubiknote.git
cd ubiknote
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

> Older instructions (including earlier versions of the README) said
> `npx auth secret`. **Do not rely on it now**: that package name today
> resolves to a different CLI, which prints `BETTER_AUTH_SECRET=…` to the
> terminal and writes no file. The value it prints is a fine random secret,
> but you must paste it in yourself and under the right name. `openssl` has
> no such ambiguity.

Leave `AUTH_URL=http://localhost:3000` as it is for local work. It is what
builds your OAuth callback URL, which you need in the next step.

### 5. Create the GitHub App

It must be a **GitHub App**, not a classic OAuth App — [the reason
why](./architecture.md#why-a-github-app-not-an-oauth-app) is that an App token is confined to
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

See [Checks](./testing.md#checks) for what each one does. In a clean checkout today:

| Command | Status |
| --- | --- |
| `npm run typecheck` | passes |
| `npm test` | passes |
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
  (see [NOTICE](../NOTICE)), so give it your own. `docs/design/rename-to-axisnote.md`
  maps what is safe to rename and what is already in users' hands.
- Japanese walkthrough of the same ground, plus operations: `docs/self-hosting.md`.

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
2. Set `AUTH_SECRET` to a fresh value (`openssl rand -base64 32`).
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

## Deploy to Vercel

1. Push this repo to GitHub and import it into Vercel.
2. Add the environment variables above in **Project → Settings → Environment
   Variables**. Set `AUTH_URL` to your production domain.
3. Update the GitHub App's callback URL to the production domain.
4. (Recommended) Attach a **log drain** so `vaulter_audit` records are
   retained append-only for incident response.
5. Deploy. `next build` runs on Turbopack by default.
## Android app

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
