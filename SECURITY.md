# Security policy

## Reporting a vulnerability

Please do not open a public issue for a security problem.

Report it privately through GitHub's
[private vulnerability reporting](https://docs.github.com/en/code-security/security-advisories/guidance-on-reporting-and-writing-information-about-vulnerabilities/privately-reporting-a-security-vulnerability)
("Security" tab → "Report a vulnerability") on this repository.

Include what you can of:

- what an attacker can do, and what they need first (an account, a shared
  workspace, a crafted note or link)
- the steps to reproduce it
- the version or commit you tested

You will get an answer once the report has been read. Fixes are released as
a normal version and noted in the changelog after users have had time to
update.

## Scope

In scope: this repository's code, including the GitHub App flow, the MCP
endpoint, note rendering and sandboxed HTML, and the server API routes.

Out of scope: a deployment's own configuration (its secrets, GitHub App
settings, hosting), and problems that need an already-compromised account or
device.

## Secrets

Never put a token, `AUTH_SECRET` or a note's private content in an issue, a
pull request or a log you share.
