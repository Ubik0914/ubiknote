// A GitLab stand-in: one bare repository, served over the Git smart-HTTP
// protocol by git's own `git-http-backend`, behind the same Basic auth GitLab
// uses for a personal access token.
//
// It exists so the backup transfer can be run for real — a fetch, a push, a
// tag, a rejected push — without a GitLab account, and so "it worked" means
// the bytes arrived in a repository git itself can read back.
//
//   PORT=7788 TOKEN=glpat-test node fake-gitlab.mjs
//
// Control endpoints (outside the Git surface):
//   POST /__reset          empty the project again
//   GET  /__refs           every ref, as `<sha> <name>` lines
//   POST /__commit?msg=x   commit a file directly, to diverge the backup
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const PORT = Number(process.env.PORT ?? 7788);
const TOKEN = process.env.TOKEN ?? "glpat-testtokentesttoken";
const PROJECT = "backup/notes.git";

let root = mkdtempSync(join(tmpdir(), "fake-gitlab-"));
let repo = join(root, PROJECT);

function git(args, cwd = repo) {
  return execFileSync("git", args, { cwd, encoding: "utf8" });
}

function reset() {
  rmSync(root, { recursive: true, force: true });
  root = mkdtempSync(join(tmpdir(), "fake-gitlab-"));
  repo = join(root, PROJECT);
  execFileSync("git", ["init", "--bare", "-b", "main", repo]);
  // The backend refuses a push into a non-bare checkout's current branch;
  // bare plus this keeps `receive-pack` happy for any branch.
  git(["config", "http.receivepack", "true"]);
}
reset();

/** GitLab answers a bad token with 401 before it looks at the repository. */
function authorized(req) {
  const header = req.headers.authorization ?? "";
  if (!header.toLowerCase().startsWith("basic ")) return false;
  const [, pass] = Buffer.from(header.slice(6), "base64").toString().split(/:(.*)/s);
  return pass === TOKEN;
}

const server = createServer((req, res) => {
  const url = new URL(req.url, `http://127.0.0.1:${PORT}`);

  if (url.pathname === "/__reset") {
    reset();
    res.writeHead(204).end();
    return;
  }
  if (url.pathname === "/__refs") {
    const refs = git(["for-each-ref", "--format=%(objectname) %(refname)"]);
    res.writeHead(200, { "Content-Type": "text/plain" }).end(refs);
    return;
  }
  if (url.pathname === "/__commit") {
    // A commit made on the backup side, so the next push has to see a
    // divergence rather than overwrite it.
    const work = mkdtempSync(join(tmpdir(), "fake-gitlab-work-"));
    execFileSync("git", ["clone", repo, work]);
    execFileSync("sh", ["-c", `echo "$(date)" > ${work}/from-gitlab.md`]);
    execFileSync("git", ["-C", work, "add", "-A"]);
    execFileSync("git", ["-C", work, "-c", "user.email=a@b", "-c", "user.name=t",
      "commit", "-m", url.searchParams.get("msg") ?? "edited on the backup"]);
    execFileSync("git", ["-C", work, "push", "origin", "HEAD:main"]);
    rmSync(work, { recursive: true, force: true });
    res.writeHead(204).end();
    return;
  }

  if (!authorized(req)) {
    res
      .writeHead(401, { "WWW-Authenticate": 'Basic realm="GitLab"' })
      .end("401 Unauthorized");
    return;
  }

  const prefix = `/${PROJECT}`;
  if (!url.pathname.startsWith(prefix)) {
    res.writeHead(404).end("404 project not found");
    return;
  }

  const child = spawn("/usr/lib/git-core/git-http-backend", [], {
    env: {
      ...process.env,
      GIT_PROJECT_ROOT: root,
      GIT_HTTP_EXPORT_ALL: "1",
      PATH_INFO: url.pathname,
      QUERY_STRING: url.search.replace(/^\?/, ""),
      REQUEST_METHOD: req.method,
      CONTENT_TYPE: req.headers["content-type"] ?? "",
      CONTENT_LENGTH: req.headers["content-length"] ?? "",
      REMOTE_USER: "token",
      HTTP_CONTENT_ENCODING: req.headers["content-encoding"] ?? "",
    },
  });

  req.pipe(child.stdin);
  let head = Buffer.alloc(0);
  let sentHead = false;
  child.stdout.on("data", (chunk) => {
    if (sentHead) {
      res.write(chunk);
      return;
    }
    head = Buffer.concat([head, chunk]);
    const split = head.indexOf("\r\n\r\n");
    if (split === -1) return;
    const headers = head.subarray(0, split).toString().split("\r\n");
    const body = head.subarray(split + 4);
    let status = 200;
    const out = {};
    for (const line of headers) {
      const [k, ...rest] = line.split(":");
      const v = rest.join(":").trim();
      if (k.toLowerCase() === "status") status = Number(v.split(" ")[0]);
      else if (k) out[k] = v;
    }
    res.writeHead(status, out);
    res.write(body);
    sentHead = true;
  });
  child.stderr.on("data", (d) => process.stderr.write(`[http-backend] ${d}`));
  child.on("close", () => {
    if (!sentHead) res.writeHead(500);
    res.end();
  });
});

server.listen(PORT, "127.0.0.1", () => {
  console.log(`fake-gitlab on :${PORT}, project /${PROJECT}`);
});
