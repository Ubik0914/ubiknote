// The GitLab 退避コピー end to end, through the running app.
//
// Three processes stand in for the outside world, and they have to agree the
// way one real GitHub and one real GitLab would:
//
//   :7777  fake-github.mjs      the REST API — says what the head of main is
//   :7790  started below        a real Git server over git-http-backend, which
//                               hands over the objects for that head
//   :7788  fake-gitlab.mjs      the backup target, Basic auth on a token
//
// Run it like this:
//
//   PORT=7788 TOKEN=glpat-testtokentesttoken node tools/perf/fake-gitlab.mjs &
//   GITHUB_WEB_URL=http://127.0.0.1:7790 tools/perf/serve.sh
//   set -a && . ./.env.local && set +a
//   node tools/perf/gitlab-backup-e2e.mjs
//
// What it proves, in order: a token pasted into the project URL is refused
// rather than stripped; a registration never comes back out of the API; the
// copy lands as a branch and a dated tag; the same day and the same head is
// skipped; a new commit on the same day moves the branch and leaves the tag
// alone; the run-state cookie is httpOnly and holds no token in clear; opening
// the workspace runs the copy with nothing pressed; a second device with none
// of this browser's cookies finds the registration already there and can copy;
// and the file left in the notes repository holds the token sealed, never in
// clear.
import { execFileSync, spawn } from "node:child_process";
import { createServer } from "node:http";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { signedInContext } from "./browser.mjs";

const APP = "http://127.0.0.1:3100";
const GH_API = "http://127.0.0.1:7777";
const GH_GIT_PORT = 7790;
const GL = "http://127.0.0.1:7788";
const TOKEN = "glpat-testtokentesttoken";
const W = { owner: "testuser", repo: "notes" };

// ── the GitHub side as a real Git server ────────────────────────────────────
const ghRoot = mkdtempSync(join(tmpdir(), "gl-e2e-github-"));
const ghRepo = join(ghRoot, `${W.owner}/${W.repo}.git`);
execFileSync("git", ["init", "--bare", "-b", "main", ghRepo]);

/** Commit one file onto main and tell the REST stand-in the new head. */
async function commitToGithub(name) {
  const w = mkdtempSync(join(tmpdir(), "gl-e2e-seed-"));
  execFileSync("git", ["clone", "-q", ghRepo, w]);
  writeFileSync(join(w, `${name}.md`), `# ${name}\n`);
  execFileSync("git", ["-C", w, "add", "-A"]);
  execFileSync("git", [
    "-C", w, "-c", "user.email=t@example.test", "-c", "user.name=t",
    "commit", "-q", "-m", `add ${name}`,
  ]);
  execFileSync("git", ["-C", w, "push", "-q", "origin", "HEAD:main"]);
  rmSync(w, { recursive: true, force: true });
  const sha = execFileSync("git", ["-C", ghRepo, "rev-parse", "main"]).toString().trim();
  await fetch(`${GH_API}/__branch-sha`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ sha }),
  });
  return sha;
}

// A CGI bridge rather than a library: git-http-backend is the same smart-HTTP
// server GitHub speaks, so isomorphic-git is talking to the real protocol.
const ghGit = createServer((req, res) => {
  const url = new URL(req.url, `http://127.0.0.1:${GH_GIT_PORT}`);
  const child = spawn("/usr/lib/git-core/git-http-backend", [], {
    env: {
      ...process.env,
      GIT_PROJECT_ROOT: ghRoot,
      GIT_HTTP_EXPORT_ALL: "1",
      PATH_INFO: url.pathname,
      QUERY_STRING: url.search.replace(/^\?/, ""),
      REQUEST_METHOD: req.method,
      CONTENT_TYPE: req.headers["content-type"] ?? "",
      CONTENT_LENGTH: req.headers["content-length"] ?? "",
    },
  });
  req.pipe(child.stdin);
  let head = Buffer.alloc(0);
  let sent = false;
  child.stdout.on("data", (chunk) => {
    if (sent) return void res.write(chunk);
    head = Buffer.concat([head, chunk]);
    const split = head.indexOf("\r\n\r\n");
    if (split === -1) return;
    const headers = {};
    let status = 200;
    for (const line of head.subarray(0, split).toString().split("\r\n")) {
      const [name, ...rest] = line.split(":");
      const value = rest.join(":").trim();
      if (name.toLowerCase() === "status") status = Number(value.split(" ")[0]);
      else if (name) headers[name] = value;
    }
    res.writeHead(status, headers);
    res.write(head.subarray(split + 4));
    sent = true;
  });
  child.on("close", () => {
    if (!sent) res.writeHead(500);
    res.end();
  });
});
await new Promise((resolve) => ghGit.listen(GH_GIT_PORT, "127.0.0.1", resolve));

for (let i = 0; i < 5; i++) await commitToGithub(`Note${i}`);
const first = execFileSync("git", ["-C", ghRepo, "rev-parse", "main"]).toString().trim();
console.log("0. github head →", first);

// ── drive the API from the page, so the session and same-origin check are real ──
const { browser, ctx } = await signedInContext(APP);
const page = await ctx.newPage();
await page.goto(`${APP}/workspace/${W.owner}/${W.repo}`, { waitUntil: "domcontentloaded" });
await page.waitForLoadState("networkidle").catch(() => {});

const call = (body) =>
  page.evaluate(async (b) => {
    const res = await fetch("/api/workspace/gitlab-backup", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(b),
    });
    return { status: res.status, body: await res.json().catch(() => null) };
  }, body);

const get = () =>
  page.evaluate(async (w) => {
    const res = await fetch(
      `/api/workspace/gitlab-backup?owner=${w.owner}&repo=${w.repo}`,
    );
    return { status: res.status, body: await res.json().catch(() => null) };
  }, W);

const refs = async () =>
  ((await (await fetch(`${GL}/__refs`)).text()).trim().split("\n").filter(Boolean).join(" | ")) ||
  "(none)";

console.log("1. before registering →", JSON.stringify(await get()));

console.log(
  "2. token pasted into the URL →",
  JSON.stringify(
    await call({
      ...W,
      action: "register",
      projectUrl: `http://oauth2:${TOKEN}@127.0.0.1:7788/backup/notes`,
      token: TOKEN,
    }),
  ),
);

// A public repository publishes the sealed token to everyone, for good.
// Refused outright rather than stored with a warning.
const visibility = (isPrivate) =>
  fetch(`${GH_API}/__private`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ private: isPrivate }),
  });
await visibility(false);
console.log(
  "2b. register on a public repo →",
  JSON.stringify(
    await call({ ...W, action: "register", projectUrl: `${GL}/backup/notes`, token: TOKEN }),
  ),
);
await visibility(true);

console.log(
  "3. register →",
  JSON.stringify(await call({ ...W, action: "register", projectUrl: `${GL}/backup/notes`, token: TOKEN })),
);

const registered = await get();
console.log("4. state →", JSON.stringify(registered.body));
console.log("   token anywhere in the response?", JSON.stringify(registered.body).includes(TOKEN));

console.log("5. run →", JSON.stringify(await call({ ...W, action: "run" })));
console.log("   gitlab refs:", await refs());
console.log("   state →", JSON.stringify((await get()).body?.state));

// The copy has to be the whole history, not a slice of it. A shallow fetch
// pushes a pack the far end cannot complete — git says "missing necessary
// objects", GitLab says "unpacker error" — and this is where that shows up.
{
  const w = mkdtempSync(join(tmpdir(), "gl-e2e-check-"));
  execFileSync("git", ["clone", "-q", `http://oauth2:${TOKEN}@127.0.0.1:7788/backup/notes.git`, w]);
  const copied = execFileSync("git", ["-C", w, "rev-list", "--count", "HEAD"]).toString().trim();
  const source = execFileSync("git", ["-C", ghRepo, "rev-list", "--count", "main"]).toString().trim();
  rmSync(w, { recursive: true, force: true });
  console.log("   history →", JSON.stringify({ source, copied, whole: source === copied }));
}

console.log("6. run again, same day, same head →", JSON.stringify(await call({ ...W, action: "run" })));
console.log("   gitlab refs:", await refs());

const second = await commitToGithub("Later");
console.log("7. new commit, same day →", JSON.stringify(await call({ ...W, action: "run" })));
console.log("   gitlab refs:", await refs());
console.log("   branch moved to the new head?", (await refs()).includes(second));

const cookies = (await ctx.cookies()).filter((c) => c.name.includes("gitlab-backup"));
console.log(
  "8. cookie →",
  JSON.stringify({
    count: cookies.length,
    httpOnly: cookies[0]?.httpOnly,
    holdsTokenInClear: cookies.some((c) => c.value.includes(TOKEN)),
    readableByScript: await page.evaluate(() => document.cookie.includes("gitlab-backup")),
  }),
);

// The daily trigger rather than the button: move GitHub on, open the
// workspace, and press nothing.
const third = await commitToGithub("Auto");
await page.goto(`${APP}/workspace/${W.owner}/${W.repo}`, { waitUntil: "domcontentloaded" });
await page.waitForTimeout(6_000);
const auto = (await get()).body?.state;
console.log(
  "9. opened the workspace, pressed nothing →",
  JSON.stringify({ expected: third, lastSourceSha: auto?.lastSourceSha, copied: auto?.lastSourceSha === third }),
);
console.log("   gitlab refs:", await refs());

// The point of keeping the registration in the workspace rather than in a
// cookie: a second device, which has never seen this browser's cookies, finds
// it already set up. A fresh context is that second device.
{
  const other = await signedInContext(APP);
  const page2 = await other.ctx.newPage();
  await page2.goto(`${APP}/workspace/${W.owner}/${W.repo}`, { waitUntil: "domcontentloaded" });
  await page2.waitForLoadState("networkidle").catch(() => {});
  const seen = await page2.evaluate(async (w) => {
    const res = await fetch(`/api/workspace/gitlab-backup?owner=${w.owner}&repo=${w.repo}`);
    return res.json();
  }, W);
  console.log(
    "10. a second device, no shared cookie →",
    JSON.stringify({
      registered: seen.registered,
      project: seen.project,
      // Run state is per-device on purpose, so this one starts blank.
      lastSuccess: seen.state?.lastSuccessAt ?? null,
      tokenInResponse: JSON.stringify(seen).includes(TOKEN),
    }),
  );
  const ran = await page2.evaluate(
    async (w) => {
      const res = await fetch("/api/workspace/gitlab-backup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...w, action: "run" }),
      });
      return res.json();
    },
    W,
  );
  console.log("    and it can copy →", JSON.stringify(ran));
  await other.browser.close();
}

// A repository made public *after* registering: the sealed token is readable
// by anyone who can read the notes, so the copy stops instead of carrying on.
await visibility(false);
console.log(
  "10b. the repo goes public afterwards →",
  JSON.stringify(await call({ ...W, action: "run" })),
);
await visibility(true);

// What actually landed in the notes repository. The token must be in there
// sealed, never in clear — this is the file the history keeps forever.
{
  const res = await fetch(
    `${GH_API}/repos/${W.owner}/${W.repo}/contents/.workspace-md/gitlab-backup.json`,
  );
  const body = await res.json();
  const text = Buffer.from(body.content ?? "", "base64").toString("utf-8");
  console.log(
    "11. the file in the workspace →",
    JSON.stringify({
      written: res.status === 200,
      holdsTokenInClear: text.includes(TOKEN),
      keys: Object.keys(JSON.parse(text || "{}")),
    }),
  );
}

await browser.close();
ghGit.close();
rmSync(ghRoot, { recursive: true, force: true });
