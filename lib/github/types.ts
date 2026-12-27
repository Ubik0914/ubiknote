// Shapes for the subset of GitHub REST responses we consume.

export type GithubRepo = {
  id: number;
  name: string;
  full_name: string;
  owner: { login: string };
  private: boolean;
  description: string | null;
  default_branch: string;
  updated_at: string;
  pushed_at: string | null;
  html_url: string;
  /** Repository size as GitHub reports it, in KiB. Used by the backup's
   *  size guard, which refuses a repository too big to carry. */
  size?: number;
  /** What the person asking may do in the repository. GitHub sends it on a
   *  single-repository read made with a user token. */
  permissions?: { push?: boolean };
};

export type GithubTreeEntry = {
  path: string;
  mode: string;
  type: "blob" | "tree" | "commit";
  sha: string;
  size?: number;
  url?: string;
};

export type GithubTreeResponse = {
  sha: string;
  url: string;
  tree: GithubTreeEntry[];
  truncated: boolean;
};

export type GithubContentFile = {
  type: "file";
  encoding: "base64" | string;
  name: string;
  path: string;
  sha: string;
  size: number;
  content: string;
};

/**
 * One commit that touched a note, as the save-time integrity check reports it
 * (lib/github/history.ts). Lives here rather than beside that check because
 * the conflict dialog is a client component and must not import a
 * `server-only` module, even for a type.
 */
export type PathCommit = {
  sha: string;
  message: string;
  author: string | null;
  date: string | null;
};
