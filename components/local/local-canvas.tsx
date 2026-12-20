"use client";

import { useEffect, useState } from "react";

import { CanvasView } from "@/components/canvas-view";
import { useT } from "@/components/i18n";
import { getFile, listPaths } from "@/lib/workspace/local-store";
import { LOCAL_BRANCH, LOCAL_OWNER, LOCAL_REPO } from "@/lib/workspace/workspace-ref";

/** A `.canvas` in the local workspace (#870): read from this browser's store. */
export function LocalCanvas({ path }: { path: string }) {
  const t = useT();
  const [data, setData] = useState<{ text: string; paths: string[] } | null>(null);
  const [missing, setMissing] = useState(false);
  useEffect(() => {
    let alive = true;
    void Promise.all([getFile(path), listPaths()]).then(([text, paths]) => {
      if (!alive) return;
      if (text === null) setMissing(true);
      else setData({ text, paths });
    });
    return () => {
      alive = false;
    };
  }, [path]);
  if (missing) {
    return (
      <div className="flex flex-1 items-center justify-center p-8">
        <p className="text-sm text-ink-dim">{t("canvas.fileMissing")}</p>
      </div>
    );
  }
  if (!data) return <div className="flex-1" />;
  return (
    <main className="flex min-h-0 flex-1 flex-col overflow-hidden">
      <CanvasView
        owner={LOCAL_OWNER}
        repo={LOCAL_REPO}
        branch={LOCAL_BRANCH}
        path={path}
        initialText={data.text}
        allPaths={data.paths}
        readOnly={false}
      />
    </main>
  );
}
