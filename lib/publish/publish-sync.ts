import "server-only";

import { readManyFiles } from "@/lib/github/bulk-read";
import { getFileContent, getRawAsset } from "@/lib/github/file";
import { getTree } from "@/lib/github/tree";
import {
  MAX_ASSET_BYTES,
  assetRefs,
  coveredPaths,
  isCovered,
  type PublishConfig,
} from "@/lib/publish/publish";
import {
  listAssets,
  listPages,
  readAllPages,
  writeAssets,
  writePages,
  type StoredAsset,
  type StoredPage,
} from "@/lib/publish/publish-store";

// Copying notes into the publish store (#867), with the signed-in user's token:
// the only moment the repository is read on a published page's behalf.
//
// `all` makes the store match the rules: every covered note copied, every
// page no longer covered removed, images nobody shows dropped. `paths` copies
// or removes just those notes — what a save, a rename or a delete touched.

const IMAGE_TYPES: Record<string, string> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
  avif: "image/avif",
  bmp: "image/bmp",
  svg: "image/svg+xml",
};

export type SyncResult = { pages: string[]; copied: number; removed: number; skippedAssets: string[] };

async function readNotes(
  token: string,
  owner: string,
  repo: string,
  branch: string,
  paths: string[],
): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  if (!paths.length) return out;
  try {
    const many = await readManyFiles(token, owner, repo, branch, paths);
    for (const [p, f] of many) out.set(p, f.content);
  } catch {
    /* fall through to one at a time */
  }
  for (const p of paths) {
    if (out.has(p)) continue;
    try {
      out.set(p, await getFileContent(token, owner, repo, p, branch));
    } catch {
      /* gone or unreadable: not copied */
    }
  }
  return out;
}

export async function syncPublished(
  token: string,
  owner: string,
  repo: string,
  config: PublishConfig,
  scope: "all" | string[],
): Promise<SyncResult> {
  const branch = config.branch;
  const tree = await getTree(token, owner, repo, branch);
  const blobs = new Map(tree.tree.filter((e) => e.type === "blob").map((e) => [e.path, e.sha]));
  const allPaths = [...blobs.keys()];
  const current = new Set(await listPages(owner, repo));

  let toCopy: string[];
  let toRemove: string[];
  if (scope === "all") {
    toCopy = coveredPaths(config, allPaths);
    const keep = new Set(toCopy);
    toRemove = [...current].filter((p) => !keep.has(p));
  } else {
    toCopy = scope.filter((p) => blobs.has(p) && isCovered(config, p));
    toRemove = scope.filter((p) => current.has(p) && !toCopy.includes(p));
  }

  const texts = await readNotes(token, owner, repo, branch, toCopy);
  const now = Date.now();
  const put: Record<string, StoredPage> = {};
  for (const [p, content] of texts) put[p] = { content, updatedAt: now, assets: assetRefs(p, content, allPaths) };
  for (const p of toCopy) if (!texts.has(p) && current.has(p)) toRemove.push(p);
  await writePages(owner, repo, put, toRemove);

  // Images: copy what a copied page shows and is new or changed; on a full
  // sync, drop what no page shows any more.
  const stored = await listAssets(owner, repo);
  const wanted = new Set(Object.values(put).flatMap((p) => p.assets ?? []));
  const putAssets: Record<string, StoredAsset> = {};
  const skippedAssets: string[] = [];
  for (const a of wanted) {
    const sha = blobs.get(a) ?? "";
    if (stored.get(a) === sha && sha) continue;
    const ext = a.split(".").pop()!.toLowerCase();
    const type = IMAGE_TYPES[ext];
    if (!type) continue;
    try {
      const { body } = await getRawAsset(token, owner, repo, a, branch);
      if (body.byteLength > MAX_ASSET_BYTES) {
        skippedAssets.push(a);
        continue;
      }
      putAssets[a] = { type, data: Buffer.from(body).toString("base64"), sha };
    } catch {
      skippedAssets.push(a);
    }
  }
  let removeAssets: string[] = [];
  if (scope === "all") {
    const shown = new Set<string>();
    for (const page of (await readAllPages(owner, repo)).values()) for (const a of page.assets ?? []) shown.add(a);
    removeAssets = [...stored.keys()].filter((a) => !shown.has(a));
  }
  await writeAssets(owner, repo, putAssets, removeAssets);

  return {
    pages: await listPages(owner, repo),
    copied: Object.keys(put).length,
    removed: toRemove.length,
    skippedAssets,
  };
}
