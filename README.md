# UbikNote

Read and write the Markdown notes in a GitHub repository from your browser.

Sign in with GitHub, pick a repository (private ones too), and edit its notes.
Every save is a Git commit to that repository, so your notes stay plain
Markdown files that you own.

**Try it:** <https://note.ubikgear.com> · **Docs:** <https://note.ubikgear.com/docs>

## What it does

- **Edit** — a Markdown editor with read, edit and side-by-side modes, a
  toolbar, and an editable title that renames the note.
- **Link** — `[[wiki links]]`, backlinks, a graph view and image embeds.
- **Render** — tables, task lists, Mermaid diagrams, math and frontmatter.
- **Find** — a command palette (`⌘K`) that searches file names, note bodies
  and tags.
- **Organize** — create, rename, move and delete notes from the file tree;
  tick tasks where you read them.
- **Connect AI** — an MCP connector lets AI clients read and write your notes.
- **Customize** — dark mode, 40 color themes, fonts and plugins.
- **Work without an account** — `/local` keeps notes in your browser or a
  folder on disk, with no sign-in and no server.

## Run it locally

You need Node.js 24 (see [`.nvmrc`](./.nvmrc)) and npm.

```bash
git clone https://github.com/Ubik0914/ubiknote.git
cd ubiknote
npm ci
npm run dev
```

Open <http://localhost:3000/local>. The local workspace needs no
configuration, so you can try the editor right away.

Signing in with GitHub needs an `.env.local` and your own GitHub App. The
step-by-step guide is in [developer/setup.md](./developer/setup.md).

## How your GitHub token is protected

- You sign in through a **GitHub App**, so you never paste a personal access
  token.
- The token lives only inside an encrypted session cookie. Browser JavaScript
  never sees it.
- Every GitHub API call runs on the server, and only for repositories you
  granted to the App.
- Writes are limited to Markdown notes (plus small `.meta` files), so the app
  cannot change code, workflows or lockfiles in your repository.

The full model is in [developer/architecture.md](./developer/architecture.md).
To report a vulnerability, see [SECURITY.md](./SECURITY.md).

## Developer guides

| Guide | What is in it |
| --- | --- |
| [developer/setup.md](./developer/setup.md) | From clone to signed in, environment variables, GitHub App, deploying to Vercel, Android app |
| [developer/architecture.md](./developer/architecture.md) | Security model, MCP connector, routes, SEO, limitations |
| [developer/testing.md](./developer/testing.md) | The checks CI runs, unit and end-to-end tests |
| [docs/](./docs/) | The user docs shown at `/docs` (Japanese) |

Before opening a pull request, run the same checks as CI:

```bash
npm run lint && npm run typecheck && npm test && npm run build
```

Built with Next.js (App Router), TypeScript, Auth.js and Tailwind CSS.

## Contributing

Issues and pull requests are welcome. Start with
[CONTRIBUTING.md](./CONTRIBUTING.md).

## License

The code is [MIT](./LICENSE). The name "UbikNote" and its icon are not part
of that grant, so a copy you run yourself needs its own name. See
[NOTICE](./NOTICE).
