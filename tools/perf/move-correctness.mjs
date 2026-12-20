// Moves three distinct notes in one commit and checks the repository holds
// what it should afterwards.
//
//   tools/perf/serve.sh
//   node tools/perf/move-correctness.mjs
//
// This is the acceptance check for how commitBatch decides a move's source
// sha. Taking that sha from the wrong place moves the wrong bytes, and a count
// of calls cannot see it — the batch still commits, still returns 200, and
// still leaves a file at the new path. So the contents are compared exactly,
// and the notes are given distinct bodies so a swap cannot pass.
//
// Pass: every new path holds its own original bytes, every old path is gone,
// and a move onto an occupied path is still refused with a 409.
const APP = process.env.APP ?? "http://127.0.0.1:3100";
const GH = process.env.GH ?? "http://127.0.0.1:7777";

const batch = async (message, operations) => {
  const res = await fetch(`${APP}/api/github/batch`, {
    method: "POST",
    headers: {
      cookie: await cookie(),
      origin: APP,
      "content-type": "application/json",
    },
    body: JSON.stringify({
      owner: "testuser",
      repo: "notes",
      branch: "main",
      message,
      operations,
    }),
  });
  return { status: res.status, body: await res.text() };
};

let cached;
async function cookie() {
  if (!cached) {
    const { sessionCookie } = await import("./session.mjs");
    cached = process.env.PERF_COOKIE ?? (await sessionCookie());
  }
  return cached;
}

const read = async (path) => {
  const res = await fetch(`${GH}/repos/testuser/notes/contents/${path}`);
  if (res.status === 404) return null;
  const d = await res.json();
  return Buffer.from(d.content, "base64").toString("utf-8");
};

const stamp = Date.now();
const files = [0, 1, 2].map((i) => ({
  from: `Mv/${stamp}-${i}.md`,
  to: `Mv/moved-${stamp}-${i}.md`,
  // Distinct bodies, so moving the wrong blob cannot look like success.
  content: `# distinct ${i}\n\nbody ${i} ${Math.random()}\n`,
}));

const seeded = await batch(
  "seed three",
  files.map((f) => ({ kind: "put", path: f.from, content: f.content })),
);
console.log(`seed: ${seeded.status}`);

const moved = await batch(
  "move three",
  files.map((f) => ({ kind: "move", oldPath: f.from, newPath: f.to })),
);
console.log(`move: ${moved.status} ${moved.body.slice(0, 160)}`);

let pass = seeded.status === 200 && moved.status === 200;
for (const f of files) {
  const atNew = await read(f.to);
  const atOld = await read(f.from);
  if (atNew !== f.content || atOld !== null) pass = false;
  console.log(
    `  ${f.to}: new=${atNew === f.content ? "exact bytes" : "WRONG"}` +
      ` old=${atOld === null ? "gone" : "STILL THERE"}`,
  );
}

const clash = await batch("clash", [
  { kind: "move", oldPath: files[0].to, newPath: files[1].to },
]);
console.log(`move onto an existing path: ${clash.status} ${clash.body.slice(0, 120)}`);
if (clash.status !== 409) pass = false;

console.log(pass ? "\nPASS" : "\nFAIL");
process.exitCode = pass ? 0 : 1;
