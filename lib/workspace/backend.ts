// Which backend a workspace is on (#467).
//
// The app has always had two backends — a GitHub repository and a browser-only
// store — but the choice between them was made by asking `isLocalWorkspace()`
// at fifteen sites across nine files. That question is a boolean about one
// specific backend rather than a property of *a* backend, with two costs:
//
//  - A third backend (GitLab, Gitea, S3, WebDAV, a self-hosted API) could not
//    be added without visiting every one of those sites.
//  - The UI could only ever say "the local workspace can't do this", never
//    "this backend can't do this" — so the reason an affordance was hidden was
//    spelled out afresh, differently, at each site.
//
// `lib/workspace/local-store-types.ts` already does exactly this one level
// down: IndexedDB and a linked folder on disk satisfy one interface while every
// caller stays unaware of which is answering. This is the same idea one level
// up. The contract is lib/workspace/backend-types.ts.

import { githubBackend } from "@/lib/workspace/backend-github";
import { localBackend } from "@/lib/workspace/backend-local";
import type { WorkspaceBackend, WorkspaceCapabilities } from "@/lib/workspace/backend-types";

export type { WorkspaceBackend, WorkspaceCapabilities } from "@/lib/workspace/backend-types";

/**
 * Every backend, asked in order; the first whose `matches` answers yes serves
 * the workspace. Adding a backend is one file implementing WorkspaceBackend and
 * one line here, above the GitHub catch-all.
 */
const BACKENDS: readonly WorkspaceBackend[] = [
  localBackend,
  githubBackend, // Matches everything: keep it last.
];

/** The backend a workspace is on. */
export function backendFor(owner: string, repo: string): WorkspaceBackend {
  return BACKENDS.find((backend) => backend.matches(owner, repo)) ?? githubBackend;
}

/** Sugar for the common case of asking one question about a workspace. */
export function capabilitiesFor(owner: string, repo: string): WorkspaceCapabilities {
  return backendFor(owner, repo).capabilities;
}
