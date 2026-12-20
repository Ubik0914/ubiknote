"use client";

import Link from "next/link";
import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";

import { useT } from "@/components/i18n";
import { blockOf } from "@/lib/markdown/block-refs";
import { MAX_EMBED_DEPTH, parseEmbedHref, sectionOf } from "@/lib/markdown/note-embed";
import { transformWikiSyntax } from "@/lib/markdown/transform";
import { apiReadFile } from "@/lib/workspace/file-api";
import { subscribe } from "@/lib/workspace/events";
import { notePathFromHref } from "@/lib/workspace/workspace-ref";

/**
 * Where embedded notes come from and how they are drawn. Provided by the note
 * view; without it (the docs site, a preview) an embed is a plain link.
 *
 * `render` draws Markdown the way the host does — passed in rather than
 * imported, so this file and the renderer do not import each other.
 */
export type NoteEmbedScope = {
  owner: string;
  repo: string;
  gitRef: string;
  allPaths: string[];
  render: (markdown: string) => ReactNode;
  /** The notes being drawn, outermost first, to stop a note including itself. */
  chain: string[];
};

const NoteEmbedContext = createContext<NoteEmbedScope | null>(null);

export function NoteEmbedProvider({ scope, children }: { scope: NoteEmbedScope; children: ReactNode }) {
  return <NoteEmbedContext.Provider value={scope}>{children}</NoteEmbedContext.Provider>;
}

// Read once per note while it is on screen, shared by every embed of it.
// Dropped when anything in the workspace is written, so an embed of a note you
// just edited elsewhere is not stale.
const cache = new Map<string, Promise<string>>();
let watching = false;
/** A note's text, shared by embeds and link previews (components/link-preview.tsx). */
export function readEmbeddedNote(owner: string, repo: string, gitRef: string, path: string): Promise<string> {
  if (!watching && typeof window !== "undefined") {
    watching = true;
    subscribe("store-changed", () => cache.clear());
  }
  const key = `${owner}/${repo}@${gitRef}:${path}`;
  let hit = cache.get(key);
  if (!hit) {
    hit = apiReadFile(owner, repo, gitRef, path).then((f) => f.content);
    hit.catch(() => cache.delete(key));
    cache.set(key, hit);
    // A minute is long enough to share between embeds on one screen and short
    // enough that a note edited on another device comes through.
    setTimeout(() => cache.delete(key), 60_000);
  }
  return hit;
}

type Loaded = { key: string; text: string | null; error: boolean };

/** One `![[Note]]` / `![[Note#Heading]]`, drawn inside the note that embeds it. */
export function NoteEmbed({ href, label }: { href: string; label: string }) {
  const scope = useContext(NoteEmbedContext);
  const t = useT();
  const { pathname, section } = parseEmbedHref(href);
  const path = scope ? notePathFromHref(scope.owner, scope.repo, pathname) : null;
  const key = scope && path ? `${scope.owner}/${scope.repo}@${scope.gitRef}:${path}` : "";
  const loop = !!path && !!scope && scope.chain.includes(path);
  const tooDeep = !!scope && scope.chain.length > MAX_EMBED_DEPTH;
  const [loaded, setLoaded] = useState<Loaded | null>(null);

  useEffect(() => {
    if (!scope || !path || loop || tooDeep) return;
    let live = true;
    readEmbeddedNote(scope.owner, scope.repo, scope.gitRef, path)
      .then((text) => live && setLoaded({ key, text, error: false }))
      .catch(() => live && setLoaded({ key, text: null, error: true }));
    return () => {
      live = false;
    };
  }, [scope, path, key, loop, tooDeep]);

  const body = useMemo(() => {
    if (!scope || !loaded || loaded.key !== key || loaded.text === null) return null;
    const part = !section
      ? loaded.text
      : section.startsWith("^")
        ? blockOf(loaded.text, section.slice(1))
        : sectionOf(loaded.text, section);
    if (part === null) return { missing: true as const };
    return {
      missing: false as const,
      markdown: transformWikiSyntax(part, {
        owner: scope.owner,
        repo: scope.repo,
        ref: scope.gitRef,
        allPaths: scope.allPaths,
      }),
    };
  }, [scope, loaded, key, section]);

  // Not in a note, or the address is not a note of this workspace: a link.
  if (!scope || !path) {
    return (
      <a href={href} className="wsd-note-embed-link">
        {label}
      </a>
    );
  }

  const header = (
    <span className="wsd-note-embed-head">
      <Link href={href} className="wsd-note-embed-title">
        {label}
      </Link>
    </span>
  );

  let content: ReactNode;
  if (loop) content = <span className="wsd-note-embed-note">{t("embed.loop")}</span>;
  else if (tooDeep) content = <span className="wsd-note-embed-note">{t("embed.tooDeep")}</span>;
  else if (loaded?.key === key && loaded.error) content = <span className="wsd-note-embed-note">{t("embed.failed")}</span>;
  else if (!body) content = <span className="wsd-note-embed-note" aria-busy="true">{t("embed.loading")}</span>;
  else if (body.missing) content = <span className="wsd-note-embed-note">{t("embed.noSection", { section })}</span>;
  else {
    content = (
      <NoteEmbedProvider scope={{ ...scope, chain: [...scope.chain, path] }}>
        {scope.render(body.markdown)}
      </NoteEmbedProvider>
    );
  }

  return (
    <div className="wsd-note-embed" data-note-embed={path}>
      {header}
      <div className="wsd-note-embed-body">{content}</div>
    </div>
  );
}
