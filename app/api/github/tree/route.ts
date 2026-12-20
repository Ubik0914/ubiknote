import { getTree } from "@/lib/github/tree";
import { githubErrorResponse } from "@/lib/github/errors";
import { withWorkspaceRoute } from "@/lib/security/route";
import { buildFileTree } from "@/lib/workspace/tree";

// Returns the nested file tree for a repo branch.
//
// The session / token / repo-access preamble is the wrapper's (#470); a read
// admits a public read-only viewer, which is why `access` is "read".
export const GET = withWorkspaceRoute(
  { access: "read", target: "query" },
  async ({ token, owner, repo, branch, meta }) => {
    // A read may omit the ref, in which case it means the default branch.
    const ref = branch || meta!.default_branch;
    try {
      const tree = await getTree(token, owner, repo, ref);
      return Response.json({
        ref,
        truncated: tree.truncated,
        tree: buildFileTree(tree.tree),
      });
    } catch (error) {
      return githubErrorResponse(error);
    }
  },
);
