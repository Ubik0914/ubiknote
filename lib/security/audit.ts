import "server-only";
import { BRAND } from "@/lib/branding";

/**
 * Append-only audit trail for GitHub write operations (VAULT-006).
 *
 * Entries are emitted as single-line JSON on stdout with a stable
 * `type: "vaulter_audit"` marker. On Vercel, attach a log drain (which is
 * append-only from the application's point of view) to retain and search
 * them; locally they land in the dev server output. Every committed write
 * MUST produce exactly one entry per affected path so an incident can be
 * reconstructed from `commit_sha` alone.
 *
 * Never include tokens, cookies, or file contents in an entry.
 */
type AuditCommon = {
  user_login: string | null;
  user_id: number | null;
  repo_id: number;
  repo_full_name: string;
  ip: string | null;
  user_agent: string | null;
};

/** A file/folder write committed to the repo. */
export type FileAuditEntry = AuditCommon & {
  op: "put" | "delete" | "move";
  branch: string;
  path: string;
  before_sha?: string | null;
  commit_sha: string | null;
  github_request_id?: string | null;
  /**
   * True when this write amended (replaced) the previous commit instead of
   * stacking a new one on top — see lib/github/amend.ts (consecutive silent
   * autosaves squashed into one commit). `amended_from` is the commit SHA
   * that got replaced: it stops being part of the branch's history after
   * this write (though still fetchable by SHA for a while), so an incident
   * reconstruction needs this to follow the actual chain of edits.
   */
  amended?: boolean;
  amended_from?: string | null;
};

/** Repository creation via the app. */
export type RepoAuditEntry = AuditCommon & {
  op: "create-repo";
  branch: string;
  repo_name: string;
};

/**
 * An OAuth connector (MCP client) being granted access to one workspace, or
 * exchanging that grant for tokens. Handing a third party standing access to
 * a workspace is exactly the kind of event an incident reconstruction needs, and
 * it is the only way that access is ever created.
 */
export type ConnectorAuditEntry = AuditCommon & {
  op: "oauth-authorize" | "oauth-token" | "oauth-refresh";
  /** The registered client_name, when the client supplied one. */
  client_name: string | null;
};

/**
 * The server fetching an address a connector asked for (`fetch_page`, and
 * `save_image` when it is given a URL). Not a workspace write, but it is the
 * one operation that points the deployment's own network at somewhere the user
 * did not type, so an incident reconstruction needs to see it — including the
 * attempts the fence turned away, which is what probing for an open door looks
 * like. The address is recorded; nothing the response contained ever is.
 *
 * An image that is saved is audited twice over, and deliberately: once here for
 * the fetch, and once as a FileAuditEntry for the commit that followed.
 */
export type OutboundFetchAuditEntry = AuditCommon & {
  op: "fetch-page" | "fetch-image";
  url: string;
  outcome:
    | "ok"
    | "unsupported-url"
    | "not-html"
    | "not-image"
    | "too-large"
    | "unreachable"
    | "no-article";
};

/**
 * One run of the GitLab 退避コピー. The copy leaves the deployment carrying
 * the workspace's contents, so an incident reconstruction needs to see that it
 * happened, where it went and what it carried — by commit, never by content.
 * The GitLab token is not in this shape and cannot be put in it.
 */
export type GitlabBackupAuditEntry = AuditCommon & {
  op: "gitlab-backup";
  ok: boolean;
  /** Host-qualified, so two GitLab instances are told apart. */
  gitlab_project: string;
  source_sha: string | null;
  backup_sha: string | null;
};

// Discriminated on `op` so each operation carries only the fields that make
// sense for it — no `branch: ""` placeholders shoved into entries that don't
// touch a branch.
/** A note or folder published or unpublished as a public page (#867). */
export type PublishAuditEntry = AuditCommon & {
  op: "publish" | "unpublish";
  branch: string;
  /** The note or folder; "/" for the whole workspace. */
  path: string;
  kind: "note" | "folder";
};

export type AuditEntry =
  | FileAuditEntry
  | PublishAuditEntry
  | RepoAuditEntry
  | ConnectorAuditEntry
  | OutboundFetchAuditEntry
  | GitlabBackupAuditEntry;

export function auditLog(entry: AuditEntry): void {
  console.log(
    JSON.stringify({
      type: BRAND.auditType,
      ts: new Date().toISOString(),
      ...entry,
    }),
  );
}

/** Extracts client IP / User-Agent for audit entries. */
export function requestClientInfo(request: Request): {
  ip: string | null;
  userAgent: string | null;
} {
  const forwarded = request.headers.get("x-forwarded-for");
  return {
    ip: forwarded ? forwarded.split(",")[0].trim() : null,
    userAgent: request.headers.get("user-agent"),
  };
}
