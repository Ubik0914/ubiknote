"use client";

import { createContext, useContext, useMemo, type ReactNode } from "react";

import { FileIcon } from "@/components/file-tree-icons";
import { isSvgIcon, NoteGlyph, SVG_ICON_PREFIX } from "@/components/note-icons-data";
import { useWorkspaceNotes } from "@/components/use-workspace-notes";
import { noteIcon } from "@/lib/markdown/note-icon";

// The notes' own icons (frontmatter `icon:`), for the rows of the file tree.
//
// The tree is built from paths alone, so the icons come from the notes'
// content the workspace already keeps for search. They live in a context of
// their own, read only by the glyph: when the index refreshes, the glyphs
// render again and the rows around them do not.

const NoteIconsCtx = createContext<ReadonlyMap<string, string>>(new Map());

export function NoteIconsProvider({
  owner,
  repo,
  gitRef,
  children,
}: {
  owner: string;
  repo: string;
  gitRef: string;
  children: ReactNode;
}) {
  const { notes } = useWorkspaceNotes(owner, repo, gitRef);
  const icons = useMemo(() => {
    const map = new Map<string, string>();
    for (const note of notes ?? []) {
      const icon = noteIcon(note.content);
      if (icon && fitsRow(icon)) map.set(note.path, icon);
    }
    return map;
  }, [notes]);
  return <NoteIconsCtx.Provider value={icons}>{children}</NoteIconsCtx.Provider>;
}

/**
 * Whether a row has room for the icon: a built-in drawing, or one character.
 * The frontmatter takes any text by hand, and a word (or the name of an icon
 * this app does not have) would run into the note's name.
 */
export function fitsRow(icon: string): boolean {
  if (icon.startsWith(SVG_ICON_PREFIX)) return isSvgIcon(icon);
  return [...new Intl.Segmenter().segment(icon)].length === 1;
}

/** What leads a note's row: its own icon when it has one, else the file icon. */
export function NoteRowGlyph({ path }: { path: string }) {
  const icon = useContext(NoteIconsCtx).get(path);
  if (!icon) return <FileIcon className="shrink-0 text-ink-quiet" />;
  return (
    // The file icon's 13px in the row, so names stay lined up; an emoji is a
    // little wider than its font size and is centred over that box.
    <span className="flex w-[13px] shrink-0 justify-center">
      <NoteGlyph value={icon} testid="tree-note-icon" className="text-[13px] leading-none" />
    </span>
  );
}
