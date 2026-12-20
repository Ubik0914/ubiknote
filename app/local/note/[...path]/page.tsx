import type { Metadata } from "next";

import { LocalNote } from "@/components/local/local-note";
import { LocalCanvas } from "@/components/local/local-canvas";
import { isCanvasPath } from "@/lib/canvas/json-canvas";
import { UrlImportRun } from "@/components/url-import-run";
import { parseImportAddress } from "@/lib/workspace/import-address";
import { LOCAL_BRANCH, LOCAL_OWNER, LOCAL_REPO } from "@/lib/workspace/workspace-ref";
import { baseName, joinPathSegments, safeRepoPath } from "@/lib/workspace/path";

export async function generateMetadata({
  params,
}: PageProps<"/local/note/[...path]">): Promise<Metadata> {
  const { path: segments } = await params;
  const path = safeRepoPath(joinPathSegments(segments));
  return { title: path ? baseName(path) : "Local workspace" };
}

// Deep-link into a local note. The path is resolved against IndexedDB in the
// browser; the server only forwards the requested path.
export default async function LocalNotePage({
  params,
  searchParams,
}: PageProps<"/local/note/[...path]">) {
  const { path: segments } = await params;

  // `<folder>/url=<page>`: clip the page into the folder rather than open a note.
  const clip = parseImportAddress(segments, await searchParams);
  if (clip) {
    return (
      <UrlImportRun owner={LOCAL_OWNER} repo={LOCAL_REPO} branch={LOCAL_BRANCH} {...clip} />
    );
  }
  const path = safeRepoPath(joinPathSegments(segments));

  if (!path) {
    return (
      <div className="flex flex-1 items-center justify-center p-8">
        <p className="text-sm text-ink-dim">This note path is invalid.</p>
      </div>
    );
  }

  if (isCanvasPath(path)) return <LocalCanvas path={path} />;
  return <LocalNote path={path} />;
}
