"use client";

import { typeSeed } from "@/lib/workspace/note-types";
import { useEffect, useMemo, useRef, useState } from "react";

import { NoteAside } from "@/components/note-aside";
import { NoteMissing } from "@/components/note-missing";
import { NoteView } from "@/components/note-view";
import { NoteSkeleton } from "@/components/skeletons";
import { usePaneAwake } from "@/components/use-pane-awake";
import { buildOutline } from "@/lib/markdown/outline";
import {
  LOCAL_BRANCH,
  LOCAL_OWNER,
  LOCAL_REPO,
  workspaceRootHref,
} from "@/lib/workspace/workspace-ref";
import { getFile, listPaths } from "@/lib/workspace/local-store";
import { subscribe } from "@/lib/workspace/events";
import { stripFrontmatter } from "@/lib/markdown/transform";
import { OPEN_TIMEOUT_MS, withTimeout } from "@/lib/workspace/local-recovery";

// Client wrapper that renders the real <NoteView> + <NoteAside> for a local
// note. It plays the role the server-side /workspace note page plays for GitHub:
// load the note body and the workspace's path list, then hand them to the shared
// components — but from IndexedDB, in the browser, with no auth.

type Props = {
  /** The note's workspace path (an existing note), or the draft's target path. */
  path: string;
  isDraft?: boolean;
  inbox?: boolean;
  /** Template to seed a new draft from (`.template/...`), if any. */
  template?: string;
  /** A kind of note to start the draft as, when there is no template (#892). */
  seedType?: string | null;
};

export function LocalNote({ path, isDraft = false, inbox = false, template, seedType = null }: Props) {
  // A plain draft starts empty and can render at once. One seeded from a
  // template has to wait for the read: NoteView takes `rawBody` as the
  // editor's starting buffer and, rightly, does not re-seed it when the prop
  // changes later — otherwise every keystroke would race the props. Rendering
  // an empty editor first and filling `content` afterwards therefore produced
  // a blank note with the template loaded into nothing.
  const [content, setContent] = useState<string | null>(
    isDraft && !template ? (seedType ? typeSeed(seedType) : "") : null,
  );
  const [allPaths, setAllPaths] = useState<string[]>([]);
  const [notFound, setNotFound] = useState(false);
  // The note's store would not answer. Thrown while rendering, so the local
  // workspace's error boundary takes it to the reset (LocalErrorBoundary).
  const [failure, setFailure] = useState<Error | null>(null);
  if (failure) throw failure;

  useEffect(() => {
    let alive = true;

    const loadContent = async () => {
      const paths = await listPaths();
      if (!alive) return;
      setAllPaths(paths);
      if (isDraft) {
        // A template that has been deleted since the menu was drawn opens a
        // blank note rather than an error: the draft is the point, the
        // template was only a head start.
        const blank = seedType ? typeSeed(seedType) : "";
        const seed = template ? ((await getFile(template)) ?? blank) : blank;
        if (!alive) return;
        setContent(seed);
        setNotFound(false);
        return;
      }
      const c = await getFile(path);
      if (!alive) return;
      if (c === null) {
        setNotFound(true);
        setContent("");
      } else {
        setNotFound(false);
        setContent(c);
      }
    };
    withTimeout(loadContent(), OPEN_TIMEOUT_MS, "Opening the note").catch((err) => {
      if (alive) setFailure(err instanceof Error ? err : new Error(String(err)));
    });

    // Keep the path list fresh (so wiki links to newly-created notes resolve)
    // without reloading the body — that would clobber the live editor buffer.
    // Kept as the same array when nothing was added or removed, so a save —
    // which announces a change like any other write — does not re-render the
    // note with a new list.
    const unsubscribe = subscribe("store-changed", () => {
      void listPaths().then((paths) => {
        if (!alive) return;
        setAllPaths((prev) =>
          prev.length === paths.length && prev.every((p, i) => p === paths[i]) ? prev : paths,
        );
      });
    });
    return () => {
      alive = false;
      unsubscribe();
    };
  }, [path, isDraft, template, seedType]);

  // Opened out of sight and now shown: read again if it was written meanwhile,
  // by another window or in the folder itself.
  const awake = usePaneAwake();
  const openedAsleep = useRef(!awake);
  const [reading, setReading] = useState(0);
  useEffect(() => {
    if (!awake || !openedAsleep.current) return;
    openedAsleep.current = false;
    // Not read yet, so about to be; or opened for writing, which is only done
    // for a split and read for it. Drawing that again would lose what is typed.
    if (content === null || window.location.search.includes("edit=1")) return;
    void getFile(path).then((now) => {
      if (now === null || now === content) return;
      setContent(now);
      setReading((n) => n + 1);
    });
  }, [awake, path, content]);

  const body = useMemo(() => stripFrontmatter(content ?? ""), [content]);
  const outline = useMemo(() => buildOutline(body), [body]);
  const stats = useMemo(() => {
    const trimmed = body.trim();
    return {
      words: trimmed ? trimmed.split(/\s+/).length : 0,
      chars: body.length,
    };
  }, [body]);

  if (content === null && !notFound) {
    return (
      <main className="flex min-h-0 flex-1 flex-col overflow-hidden">
        <NoteSkeleton />
      </main>
    );
  }

  // Not in this browser's workspace: back to its home, which says so.
  if (notFound) {
    return <NoteMissing homeHref={workspaceRootHref(LOCAL_OWNER, LOCAL_REPO)} path={path} />;
  }

  return (
    <>
      <main className="flex min-h-0 flex-1 flex-col overflow-hidden">
        <NoteView
          key={reading}
          owner={LOCAL_OWNER}
          repo={LOCAL_REPO}
          path={path}
          branch={LOCAL_BRANCH}
          rawBody={content ?? ""}
          renderedBody=""
          allPaths={allPaths}
          isDraft={isDraft}
          inbox={inbox}
        />
      </main>
      {!isDraft && (
        <NoteAside
          owner={LOCAL_OWNER}
          repo={LOCAL_REPO}
          gitRef={LOCAL_BRANCH}
          outline={outline}
          stats={stats}
          path={path}
        />
      )}
    </>
  );
}
