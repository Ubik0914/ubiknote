# Contributing

Thanks for wanting to help. Issues and pull requests are welcome.

## Before you start

- For a bug, open an issue with the steps to reproduce it, what you expected
  and what happened. Never paste tokens or private notes.
- For a feature or a larger change, open an issue first so the idea can be
  agreed before you spend time on code.
- Security problems go through [SECURITY.md](./SECURITY.md), not issues.

## Development

Setup is in the [README](./README.md#setting-it-up-clone--running). The checks
a pull request has to pass are the same ones CI runs:

```sh
npm run lint
npm run typecheck
npm test
npm run build
npm run test:e2e
```

## Pull requests

- One change per pull request, with a description of what changes for the
  user and how you checked it.
- Add or update tests for behaviour you change.
- Japanese text in `docs/` and in `lib/i18n/messages.ts` follows the writing
  rules in [CLAUDE.md](./CLAUDE.md).

## License

By contributing you agree that your contribution is released under the
[MIT License](./LICENSE). The name "UbikNote" and the app icon are not part
of that grant; see [NOTICE](./NOTICE).
