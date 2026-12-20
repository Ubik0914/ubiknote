// A GitHub stand-in, big enough for every endpoint UbikNote touches on the
// read and write paths. In memory; blobs are content-addressed, commits have
// parents, the branch ref moves, and the Contents API enforces the `sha` guard.
//
// It exists so the app's GitHub traffic can be counted and timed without a real
// repository, and so a latency figure can be *chosen* — the point of the
// measurements is which calls wait for which, and that only shows up when each
// call costs something. See ./README.md.
//
//   PORT=7777 LATENCY_MS=120 NOTES=40 REPO_COUNT=1 node fake-github.mjs
//
// TEMPLATES is a comma-separated list of template names to seed under
// `.workspace-md/template/` — empty by default, so a run that is not about
// templates counts the same calls it always did.
//
// Control endpoints (outside the GitHub surface):
//   POST /__reset?notes=N   rebuild the repo with N markdown notes
//   GET  /__log             every request this process has served
//   POST /__log/clear       forget them
//   POST /__branch-sha      {sha} — what `commits/main` reports as the head,
//                           for probes that pair this with a real Git server
//   POST /__private         {private} — repo visibility, for the probes that
//                           check what the app refuses on a public repository
//   POST /__tree-lag        {ms} — how long a read of `git/trees/<branch>`
//                           keeps answering with the pre-commit tree. GitHub
//                           serves the git data API from replicas, so a read
//                           right after a write can be behind; in memory it
//                           never is, and a stale sidebar cannot be
//                           reproduced without this
import { createHash } from "node:crypto";
import { createServer } from "node:http";

const PORT = Number(process.env.PORT ?? 7777);
const OWNER = "testuser";
const REPO = "notes";
/** A second repository with no commits in it, for the empty-workspace screen. */
const EMPTY_REPO = "empty";
const EMPTY_REPO_ID = 2;
/** Its tree — nothing until the first contents PUT, which is the point. */
const emptyRepo = new Map();
const BRANCH = "main";
const LATENCY_MS = Number(process.env.LATENCY_MS ?? 0);
const REPO_COUNT = Number(process.env.REPO_COUNT ?? 1);

const sha1 = (s) => createHash("sha1").update(s).digest("hex");

/** blobSha -> content */
const blobs = new Map();
/** Trees created by POST /git/trees, awaiting a commit that references them. */
const pendingTrees = new Map();
/** commitSha -> { sha, message, parents, tree: Map<path, blobSha> } */
const commits = new Map();
let head = null;
/** Set by `/__branch-sha`: the head of `main` lives in another process. */
let branchSha = null;
/** Set by `/__private`: what the repo metadata reports for visibility. */
let repoPrivate = true;
/** Set by `/__tree-lag`: how long a branch read stays behind after a write. */
let treeLagMs = 0;
/** The tree a branch read answers with while the lag is in force. */
let laggedTree = null;
let laggedUntil = 0;
const log = [];

function putBlob(content) {
  const sha = sha1(`blob ${Buffer.byteLength(content)}\0${content}`);
  blobs.set(sha, content);
  return sha;
}

/**
 * Creates a commit *object*. It does not move the branch.
 *
 * Keeping those two apart is not pedantry: `lib/github/amend.ts` creates a
 * commit and then re-reads the ref to check nothing moved while it worked. A
 * stand-in that moved the branch on `POST /git/commits` failed that re-check
 * every time, so an amending autosave looked like it needed eight calls and
 * then fell back — a defect purely of the stand-in. Only the Contents API and
 * `PATCH /git/refs` move a branch here, which is what GitHub does.
 */
function createCommit(treeMap, message, parents) {
  const sha = sha1(
    `commit ${message} ${[...treeMap.entries()].map(([p, b]) => p + b).join("")} ${parents.join(",")} ${Math.random()}`,
  );
  const c = { sha, message, parents, tree: new Map(treeMap), date: new Date().toISOString() };
  commits.set(sha, c);
  return c;
}

/** Creates a commit and fast-forwards the branch onto it. */
function commitAndMove(treeMap, message, parents) {
  // What a read of the branch keeps answering with for `treeLagMs`: the tree
  // as it was *before* this commit. Captured here rather than at read time
  // because the point is to be behind by one write, which is what a replica
  // that has not caught up looks like.
  if (treeLagMs > 0) {
    laggedTree = headTree();
    laggedUntil = Date.now() + treeLagMs;
  }
  const c = createCommit(treeMap, message, parents);
  head = c.sha;
  return c;
}

/** The tree a read of the branch should answer with, lag included. */
function branchTree() {
  if (laggedTree && Date.now() < laggedUntil) return laggedTree;
  return headTree();
}

function headTree() {
  return head ? commits.get(head).tree : new Map();
}

function treeSha(treeMap) {
  return sha1([...treeMap.entries()].sort().map(([p, b]) => p + b).join("|"));
}

/** A tree by its sha — one a commit points at, or one POSTed and not yet used. */
function treeBySha(sha) {
  if (!sha) return null;
  const pending = pendingTrees.get(sha);
  if (pending) return pending;
  for (const c of commits.values()) {
    if (treeSha(c.tree) === sha) return c.tree;
  }
  return null;
}

/**
 * One note's text.
 *
 * `NOTE_LINES` exists because the four-line notes this used to generate make
 * a 400-note workspace 46KB, and a workspace that size cannot measure
 * anything about search — every scan is 0ms whatever the code does. A real
 * note is paragraphs, so the default is paragraphs, and the knob is there for
 * the runs that want a workspace of a particular weight.
 *
 * The words repeat on a cycle rather than being random: a probe that greps
 * for a term needs to know how many notes hold it, and a stand-in whose
 * content changes between runs cannot be compared against itself.
 */
const NOTE_LINES = Number(process.env.NOTE_LINES ?? 60);
const WORDS = [
  "workspace", "commit", "markdown", "repository", "branch", "editor",
  "search", "index", "note", "folder", "token", "session", "render",
  "cache", "request", "history", "preview", "outline", "backlink", "task",
];
function noteBody(i) {
  const lines = [`# Note ${i}`, "", `body of note ${i}`, ""];
  for (let n = 0; n < NOTE_LINES; n++) {
    const w = [];
    for (let k = 0; k < 12; k++) w.push(WORDS[(i + n * 3 + k * 7) % WORDS.length]);
    lines.push(w.join(" "));
  }
  return lines.join("\n") + "\n";
}

function reset(notes) {
  blobs.clear();
  commits.clear();
  head = null;
  const tree = new Map();
  for (let i = 0; i < notes; i++) {
    tree.set(`Note${i}.md`, putBlob(noteBody(i)));
  }
  tree.set(".workspace-md/settings.json", putBlob(JSON.stringify({ betaFeatures: false })));
  tree.set(".workspace-md/appearance.json", putBlob(JSON.stringify({ cssTheme: "tomorrow" })));
  tree.set(".workspace-md/keybindings.json", putBlob(JSON.stringify({})));
  for (const name of (process.env.TEMPLATES ?? "").split(",").filter(Boolean)) {
    tree.set(
      `.workspace-md/template/${name}.md`,
      putBlob(`## ${name}\n\n- date: {{date}}\n- body\n`),
    );
  }
  commitAndMove(tree, "Initial commit", []);
}
reset(Number(process.env.NOTES ?? 40));

const json = (res, status, body, headers = {}) => {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    "content-type": "application/json",
    "x-ratelimit-remaining": "4999",
    "x-github-request-id": Math.random().toString(16).slice(2, 10),
    ...headers,
  });
  res.end(payload);
};

const REPO_META = (name = REPO, id = 1) => ({
  id,
  name,
  full_name: `${OWNER}/${name}`,
  private: repoPrivate,
  default_branch: BRANCH,
  owner: { login: OWNER, id: 1, avatar_url: "" },
  html_url: `http://localhost:${PORT}/${OWNER}/${name}`,
  pushed_at: new Date().toISOString(),
  updated_at: new Date().toISOString(),
  permissions: { push: true, admin: true },
});

createServer(async (req, res) => {
  const url = new URL(req.url, `http://127.0.0.1:${PORT}`);
  const p = decodeURIComponent(url.pathname);
  let body = "";
  for await (const chunk of req) body += chunk;
  const parsed = body ? JSON.parse(body) : null;
  if (!p.startsWith("/__")) log.push(`${req.method} ${req.url}`);
  if (LATENCY_MS && !p.startsWith("/__")) {
    await new Promise((r) => setTimeout(r, LATENCY_MS));
  }

  // ── control ──────────────────────────────────────────────────────────────
  if (p === "/__reset" && req.method === "POST") {
    reset(Number(url.searchParams.get("notes") ?? 40));
    log.length = 0;
    return json(res, 200, { ok: true });
  }
  if (p === "/__tree-lag" && req.method === "POST") {
    treeLagMs = Number(parsed?.ms ?? 0);
    laggedTree = null;
    laggedUntil = 0;
    return json(res, 200, { ok: true, ms: treeLagMs });
  }
  if (p === "/__private" && req.method === "POST") {
    repoPrivate = parsed?.private !== false;
    return json(res, 200, { ok: true, private: repoPrivate });
  }
  if (p === "/__branch-sha" && req.method === "POST") {
    branchSha = parsed?.sha ?? null;
    return json(res, 200, { ok: true });
  }
  if (p === "/__log") return json(res, 200, log);
  if (p === "/__log/clear" && req.method === "POST") {
    log.length = 0;
    return json(res, 200, { ok: true });
  }

  const prefix = `/repos/${OWNER}/${REPO}`;

  // ── a second repository, with nothing in it ──────────────────────────────
  //
  // A real repository that has never been committed to: GitHub answers a tree
  // read with 409 and "Git Repository is empty", and a contents PUT is what
  // gives it its first commit and its branch. Only the handful of calls that
  // path makes are answered here; everything else about it 404s, which is what
  // the app already treats as best-effort.
  const emptyPrefix = `/repos/${OWNER}/${EMPTY_REPO}`;
  if (p === emptyPrefix) return json(res, 200, REPO_META(EMPTY_REPO, EMPTY_REPO_ID));
  if (p.startsWith(`${emptyPrefix}/git/trees/`) && req.method === "GET") {
    if (emptyRepo.size === 0) {
      return json(res, 409, { message: "Git Repository is empty." });
    }
    return json(res, 200, {
      sha: treeSha(emptyRepo),
      truncated: false,
      tree: [...emptyRepo.entries()].map(([path, sha]) => ({
        path,
        mode: "100644",
        type: "blob",
        sha,
        size: blobs.get(sha)?.length ?? 0,
      })),
    });
  }
  if (p.startsWith(`${emptyPrefix}/contents/`)) {
    const path = decodeURIComponent(p.slice(`${emptyPrefix}/contents/`.length).split("?")[0]);
    if (req.method === "PUT") {
      emptyRepo.set(
        path,
        putBlob(Buffer.from(parsed?.content ?? "", "base64").toString("utf-8")),
      );
      return json(res, 201, {
        content: { path, sha: emptyRepo.get(path) },
        commit: { sha: treeSha(emptyRepo) },
      });
    }
    const sha = emptyRepo.get(path);
    if (!sha) return json(res, 404, { message: "Not Found" });
    return json(res, 200, {
      path,
      sha,
      content: Buffer.from(blobs.get(sha) ?? "").toString("base64"),
      encoding: "base64",
    });
  }

  // ── user-level ───────────────────────────────────────────────────────────
  if (p === "/user/installations") {
    return json(res, 200, { total_count: 2, installations: [{ id: 11 }, { id: 22 }] });
  }
  if (/^\/user\/installations\/\d+\/repositories$/.test(p)) {
    // 250 repos per installation = 3 pages, so the paging loop is exercised.
    const page = Number(url.searchParams.get("page") ?? 1);
    const total = 250;
    const start = (page - 1) * 100;
    const repositories = [];
    for (let i = start; i < Math.min(start + 100, total); i++) {
      repositories.push({ id: i === 0 ? 1 : i === 1 ? EMPTY_REPO_ID : 1000 + i });
    }
    return json(res, 200, { total_count: total, repositories });
  }
  if (p === "/user/repos") {
    const page = Number(url.searchParams.get("page") ?? 1);
    const perPage = Number(url.searchParams.get("per_page") ?? 100);
    const all = [];
    for (let i = 0; i < REPO_COUNT; i++) {
      all.push(i === 0 ? REPO_META() : REPO_META(`other-${i}`, 1000 + i));
    }
    const slice = all.slice((page - 1) * perPage, page * perPage);
    const hasNext = page * perPage < all.length;
    const headers = hasNext
      ? {
          link: `<http://127.0.0.1:${PORT}/user/repos?per_page=${perPage}&page=${page + 1}>; rel="next"`,
        }
      : {};
    return json(res, 200, slice, headers);
  }

  // ── graphql ──────────────────────────────────────────────────────────────
  // Only what lib/github/bulk-read.ts asks for: a repository, and one aliased
  // `object(expression: "<ref>:<path>")` per note. Enough that a measurement of
  // the batched read measures the batched read — without this endpoint the app
  // falls back to one request per note and the saving silently disappears,
  // which is the whole thing being measured.
  if (p === "/graphql" && req.method === "POST") {
    const vars = parsed?.variables ?? {};
    const tree = headTree();
    const repository = {};
    for (const [key, value] of Object.entries(vars)) {
      // Two shapes, because two callers: `e<N>` is a `<ref>:<path>` expression
      // (lib/github/bulk-read.ts readManyFiles), `o<N>` is a blob's own object
      // id (readManyBlobs, which is how the search index asks).
      const byPath = /^e(\d+)$/.exec(key);
      const byOid = /^o(\d+)$/.exec(key);
      if (byPath) {
        const path = String(value).split(":").slice(1).join(":");
        const sha = tree.get(path);
        repository[`f${byPath[1]}`] = sha
          ? { oid: sha, text: blobs.get(sha), isTruncated: false }
          : null;
      } else if (byOid) {
        const sha = String(value);
        repository[`f${byOid[1]}`] = blobs.has(sha)
          ? { oid: sha, text: blobs.get(sha), isTruncated: false }
          : null;
      }
    }
    return json(res, 200, { data: { repository } });
  }

  // ── repo ─────────────────────────────────────────────────────────────────
  if (p === prefix && req.method === "GET") return json(res, 200, REPO_META());

  if (p.startsWith(`${prefix}/git/trees/`) && req.method === "GET") {
    // By the sha asked for, not HEAD's. Anything that compares two commits —
    // lib/github/revert.ts walks a commit's tree against its parent's — sees
    // no difference at all if every read answers with the same tree, so an
    // undo looks like a no-op and the test of it passes for the wrong reason.
    const ref = p.slice(`${prefix}/git/trees/`.length).split("?")[0];
    // A read by sha is of an immutable object and is never behind; only a read
    // by branch name goes through a replica that can be.
    const tree = treeBySha(ref) ?? branchTree();
    return json(res, 200, {
      sha: treeSha(tree),
      truncated: false,
      tree: [...tree.entries()].map(([path, sha]) => ({
        path,
        mode: "100644",
        type: "blob",
        sha,
        size: blobs.get(sha)?.length ?? 0,
      })),
    });
  }

  if (p.startsWith(`${prefix}/contents/`)) {
    const path = p.slice(`${prefix}/contents/`.length);
    // `?ref=` names a commit (or the branch): reading a file as it was then
    // is how the version history shows an old version.
    const ref = url.searchParams.get("ref");
    const tree = ref && commits.has(ref) ? commits.get(ref).tree : headTree();
    if (req.method === "GET") {
      const sha = tree.get(path);
      if (!sha) return json(res, 404, { message: "Not Found" });
      const blob = Buffer.from(blobs.get(sha));
      // GitHub answers this same URL with the file's own bytes when asked for
      // the raw media type, and that is how the app serves an attachment
      // (lib/github/file.ts, getRawAsset). Answering JSON regardless would
      // leave a probe unable to tell a working image from a broken one.
      if ((req.headers.accept ?? "").includes("raw")) {
        res.writeHead(200, {
          "Content-Type": contentTypeFor(path),
          "Content-Length": blob.length,
        });
        return res.end(blob);
      }
      return json(res, 200, {
        path,
        sha,
        encoding: "base64",
        content: blob.toString("base64"),
      });
    }
    if (req.method === "PUT") {
      const existing = tree.get(path);
      if (parsed.sha && parsed.sha !== existing) {
        return json(res, 409, { message: "does not match" });
      }
      const next = new Map(tree);
      // Notes are stored as text, as everything else here expects. An image
      // is not text: decoding it as UTF-8 replaces every byte that is not a
      // character, so attachments would come back corrupt and a probe could
      // not tell a broken upload from a working one. Keep the raw bytes when
      // the round trip is lossy, which is exactly when the content is binary.
      const raw = Buffer.from(parsed.content, "base64");
      const text = raw.toString("utf-8");
      const blobSha = putBlob(Buffer.from(text, "utf-8").equals(raw) ? text : raw);
      next.set(path, blobSha);
      const c = commitAndMove(next, parsed.message, head ? [head] : []);
      return json(res, 200, { commit: { sha: c.sha }, content: { sha: blobSha, path } });
    }
    if (req.method === "DELETE") {
      const next = new Map(tree);
      next.delete(path);
      const c = commitAndMove(next, parsed.message, head ? [head] : []);
      return json(res, 200, { commit: { sha: c.sha }, content: null });
    }
  }

  if (p === `${prefix}/commits`) {
    const path = url.searchParams.get("path");
    const perPage = Number(url.searchParams.get("per_page") ?? 30);
    // `page` and `since` as GitHub reads them: the activity graph walks pages
    // of a year's history, and without them every page was the first one.
    const skip = (Math.max(1, Number(url.searchParams.get("page") ?? 1)) - 1) * perPage;
    const since = url.searchParams.get("since");
    const out = [];
    let skipped = 0;
    let cur = head;
    while (cur && out.length < perPage) {
      const c = commits.get(cur);
      if (since && c.date < since) break;
      // Like GitHub's `commits?path=`: the commits that changed the file, not
      // every commit it was present in.
      const parent = c.parents[0] ? commits.get(c.parents[0]) : null;
      const changed = path && c.tree.get(path) !== parent?.tree.get(path);
      if ((!path || changed) && skipped++ >= skip) {
        out.push({
          sha: c.sha,
          commit: { message: c.message, author: { name: "t", date: c.date } },
          author: { login: OWNER },
        });
      }
      cur = c.parents[0] ?? null;
    }
    return json(res, 200, out);
  }

  // The REST commit detail (not `git/commits/{sha}`): the only endpoint that
  // says which files a commit touched. /api/github/recent-files reads exactly
  // this to date each file, and a stand-in without it answered every call with
  // a 404 — so the route returned an empty map and "recently updated" looked
  // like a sort that did nothing, when nothing had been asked of it.
  if (p.startsWith(`${prefix}/commits/`) && req.method === "GET") {
    const ref = p.slice(`${prefix}/commits/`.length).split("?")[0];
    // GitHub takes a ref here, not just a sha: `commits/main` is how a caller
    // asks for the head of the default branch.
    // A branch asked for while `/__branch-sha` is in force answers with that
    // sha and nothing else. The GitLab backup probe pairs this stand-in with a
    // real Git server, so the head of `main` is a commit only that server
    // holds — this endpoint can still say which one it is, which is all the
    // backup route reads, without this process pretending to own the objects.
    if (branchSha && (ref === "main" || ref === "HEAD")) {
      const at = new Date().toISOString();
      return json(res, 200, {
        sha: branchSha,
        commit: { message: "", author: { name: "t", date: at }, committer: { name: "t", date: at } },
        files: [],
      });
    }
    const c = commits.get(ref) ?? (ref === "main" || ref === "HEAD" ? commits.get(head) : null);
    if (!c) return json(res, 404, { message: "Not Found" });
    const parent = c.parents[0] ? commits.get(c.parents[0]) : null;
    const before = parent ? parent.tree : new Map();
    const files = [];
    for (const [path, blob] of c.tree) {
      if (before.get(path) !== blob) files.push({ filename: path, status: before.has(path) ? "modified" : "added" });
    }
    for (const path of before.keys()) {
      if (!c.tree.has(path)) files.push({ filename: path, status: "removed" });
    }
    return json(res, 200, {
      sha: c.sha,
      commit: {
        message: c.message,
        author: { name: "t", date: c.date },
        committer: { name: "t", date: c.date },
      },
      files,
    });
  }

  if (p.startsWith(`${prefix}/git/ref/heads/`) || p.startsWith(`${prefix}/git/refs/heads/`)) {
    if (req.method === "GET") return json(res, 200, { object: { sha: head } });
    if (req.method === "PATCH") {
      head = parsed.sha;
      return json(res, 200, { object: { sha: head } });
    }
  }

  if (p.startsWith(`${prefix}/git/commits/`) && req.method === "GET") {
    const c = commits.get(p.slice(`${prefix}/git/commits/`.length));
    if (!c) return json(res, 404, { message: "Not Found" });
    return json(res, 200, {
      sha: c.sha,
      // The message comes back too: lib/github/revert.ts quotes it in the undo
      // it writes, and a commit read that omits it fails there rather than here.
      message: c.message,
      tree: { sha: treeSha(c.tree) },
      parents: c.parents.map((s) => ({ sha: s })),
    });
  }
  if (p === `${prefix}/git/commits` && req.method === "POST") {
    const base = pendingTrees.get(parsed.tree) ?? headTree();
    // A commit object only — the branch moves when PATCH /git/refs says so.
    const c = createCommit(base, parsed.message, parsed.parents ?? []);
    return json(res, 201, { sha: c.sha });
  }

  if (p.startsWith(`${prefix}/git/blobs/`) && req.method === "GET") {
    const sha = p.slice(`${prefix}/git/blobs/`.length);
    const content = blobs.get(sha);
    if (content === undefined) return json(res, 404, { message: "Not Found" });
    return json(res, 200, { sha, encoding: "base64", content: Buffer.from(content).toString("base64") });
  }
  if (p === `${prefix}/git/blobs` && req.method === "POST") {
    const sha = putBlob(Buffer.from(parsed.content, "base64").toString("utf-8"));
    return json(res, 201, { sha });
  }

  if (p === `${prefix}/git/trees` && req.method === "POST") {
    // `base_tree` is honoured rather than assumed to be HEAD's: an amend bases
    // its new tree on the tree of the commit it is *replacing*, which is not
    // the branch's current tree. Taking HEAD regardless would quietly resurrect
    // whatever that commit had changed.
    const base = new Map(treeBySha(parsed.base_tree) ?? headTree());
    for (const e of parsed.tree) {
      if (e.sha === null) base.delete(e.path);
      else base.set(e.path, e.sha);
    }
    const sha = treeSha(base);
    pendingTrees.set(sha, base);
    return json(res, 201, { sha });
  }

  log.push(`UNHANDLED ${req.method} ${req.url}`);
  return json(res, 404, { message: `unhandled ${req.method} ${p}` });
}).listen(PORT, () => console.log(`fake github on ${PORT}`));

/** Enough of a media type for the raw answer above; the app only sniffs images. */
function contentTypeFor(path) {
  const ext = path.slice(path.lastIndexOf(".") + 1).toLowerCase();
  const types = {
    png: "image/png",
    jpg: "image/jpeg",
    jpeg: "image/jpeg",
    gif: "image/gif",
    webp: "image/webp",
    svg: "image/svg+xml",
    avif: "image/avif",
    md: "text/markdown; charset=utf-8",
    html: "text/html; charset=utf-8",
  };
  return types[ext] ?? "application/octet-stream";
}
