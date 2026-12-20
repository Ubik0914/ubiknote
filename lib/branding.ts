// What this deployment calls itself, in one place (#472).
//
// A fork that renames the product edits this file and nothing else. Before it
// existed the name was written out in eighty-odd places, and the same word
// did five jobs at once — the display name, the app's config directory, the
// browser-storage namespace, the outbound User-Agent and the audit-log tag —
// so renaming the display name risked renaming the others with it. The audit
// tag shows what happens then: it is still `vaulter_audit`, from a name the
// product had two names ago, because pulling it out by hand missed it.
//
// The fields fall into two groups, and the difference matters to a fork:
//
//  - **Free to change.** `name`, `shortName`, `docsName`, `description`,
//    `userAgent`. Shown to people or sent to other servers; nothing stored
//    depends on them.
//  - **Stored under.** `storagePrefix`, `appConfigDir`, `auditType`. Changing
//    one moves where things are kept: every browser's saved preferences under
//    the old prefix stop being read (each person sees defaults once), a
//    deployment's `.axisnote/` directory has to be renamed in the same
//    commit, and log searches for the old tag stop matching. None of them is
//    migrated automatically — do it on purpose or leave them.
//
// Not here, on purpose: identifiers that name stored data in ways a rename
// should never touch — the outbox's IndexedDB database,
// the GitLab backup tags, and the derivation label in lib/auth/sealed.ts (a
// change there makes every sealed token unreadable). They read as names but
// they are keys. Also not here: the workspace's own config directory, which
// is `.workspace-md` precisely so that it is not named after any editor
// (lib/workspace/config-dir.ts), and the CSS prefixes `--wsd-*` and
// `.websidian-prose`, which are internal and never seen.
//
// Deliberately importing nothing, so any module — server, client, the inline
// theme script in app/layout.tsx — can read it.

export const BRAND = {
  /** The product's name, as it appears in titles, OG tags and JSON-LD. */
  name: "UbikNote",
  /** The name under an installed app's icon. */
  shortName: "UbikNote",
  /** The documentation site's title. */
  docsName: "UbikNote Docs",
  description:
    "Open a GitHub repository as a Markdown workspace and read, edit and commit notes from the browser.",
  /** Sent as (the start of) the User-Agent on requests this server makes. */
  userAgent: "axisnote",
  /** The app's own config directory in the deployment's repository. */
  appConfigDir: ".axisnote",
  /** Namespace of every key this app keeps in localStorage / sessionStorage. */
  storagePrefix: "websidian:",
  /** The `type` every audit-log line carries (lib/security/audit.ts). */
  auditType: "vaulter_audit",
} as const;

/** A browser-storage key in this app's namespace: `storageKey("theme")`. */
export function storageKey(name: string): string {
  return `${BRAND.storagePrefix}${name}`;
}
