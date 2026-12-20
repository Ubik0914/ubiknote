"use client";

// The small pieces every home section is drawn with: the heading, a note row,
// relative times, and the pin toggle. Kept plain on purpose — no card, no
// border, no fill at rest — so the space between sections is what separates
// them, and colour is left for what carries information.

import Link from "next/link";
import type { ReactNode } from "react";

import { FileIcon } from "@/components/file-tree-icons";
import { PinIcon } from "@/components/home/home-icons";
import { useNoteMenu } from "@/components/home/note-menu";
import { useT } from "@/components/i18n";
import { useRelativeTime } from "@/components/use-relative-time";
import { NoteGlyph } from "@/components/note-icons-data";
import { togglePin } from "@/lib/workspace/home-store";
import type { NotePreview } from "@/lib/workspace/note-preview";
import { noteHref } from "@/lib/workspace/workspace-ref";

/** "3 hours ago", in the interface language. */
/** A section: its name, an optional count or control beside it, its content. */
export function HomeSection({
  id,
  title,
  aside,
  className = "",
  titleHidden = false,
  children,
}: {
  id: string;
  title: string;
  aside?: ReactNode;
  className?: string;
  /** Named for assistive technology only, where the content names itself. */
  titleHidden?: boolean;
  children: ReactNode;
}) {
  const headingId = `home-${id}`;
  return (
    <section aria-labelledby={headingId} className={`min-w-0 ${className}`}>
      <div className={titleHidden ? "sr-only" : "mb-2 flex items-baseline gap-2 px-2"}>
        <h2 id={headingId} className="text-xs font-semibold text-ink-muted">
          {title}
        </h2>
        {aside}
      </div>
      {children}
    </section>
  );
}

/** A count beside a section's name. */
export function HeadingCount({ value }: { value: number }) {
  return <span className="text-xs tabular-nums text-ink-faint">{value}</span>;
}

/**
 * One note in a list: its title, its folder, and a fact on the right (a time,
 * a date, a reason). The pin toggle shows on hover and on keyboard focus.
 */
export function NoteRow({
  owner,
  repo,
  note,
  meta,
  pinned,
  canPin = true,
}: {
  owner: string;
  repo: string;
  note: NotePreview;
  meta?: ReactNode;
  pinned: boolean;
  canPin?: boolean;
}) {
  const t = useT();
  const menu = useNoteMenu();
  return (
    <li
      {...menu?.(note.path)}
      className="group relative flex min-w-0 items-center rounded-md hover:bg-fill-soft focus-within:bg-fill-soft"
    >
      <Link
        href={noteHref(owner, repo, note.path)}
        className="flex min-w-0 flex-1 items-baseline gap-2 rounded-md px-2 py-1.5 outline-none focus-visible:ring-2 focus-visible:ring-blue-500/60"
      >
        <span className="flex min-w-0 items-center gap-1.5 text-sm text-ink">
          <NoteRowIcon icon={note.icon} />
          <span className="truncate">{note.title}</span>
        </span>
        {note.dir !== "" && (
          <span className="hidden min-w-0 shrink truncate text-xs text-ink-faint sm:inline">
            {note.dir}
          </span>
        )}
        {meta !== undefined && (
          <span className="ml-auto shrink-0 pl-2 text-xs tabular-nums text-ink-faint">{meta}</span>
        )}
      </Link>
      {canPin && (
        <button
          type="button"
          onClick={() => togglePin(owner, repo, note.path)}
          aria-pressed={pinned}
          aria-label={`${pinned ? t("home.unpin") : t("home.pin")}: ${note.title}`}
          title={pinned ? t("home.unpin") : t("home.pin")}
          className={`mr-1 flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-ink-faint outline-none hover:text-ink-soft focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-blue-500/60 ${
            pinned ? "opacity-100" : "opacity-0 group-hover:opacity-100 touch:opacity-60"
          }`}
        >
          <PinIcon filled={pinned} />
        </button>
      )}
    </li>
  );
}

/**
 * What leads a note's link: the note's own icon when it has one, otherwise the
 * file icon the file tree gives every Markdown note — so a row reads as a note
 * to open, not as a line of text.
 */
export function NoteRowIcon({ icon }: { icon?: string | null }) {
  return icon ? (
    <NoteGlyph value={icon} />
  ) : (
    <FileIcon className="shrink-0 self-center text-ink-faint" />
  );
}

/** A list that shows `initial` rows and the rest on request. */
export function Expandable<T>({
  items,
  initial,
  expanded,
  onToggle,
  render,
}: {
  items: readonly T[];
  initial: number;
  expanded: boolean;
  onToggle: () => void;
  render: (item: T) => ReactNode;
}) {
  const t = useT();
  const shown = expanded ? items : items.slice(0, initial);
  return (
    <>
      <ul className="flex flex-col">{shown.map(render)}</ul>
      {items.length > initial && (
        <button
          type="button"
          onClick={onToggle}
          aria-expanded={expanded}
          className="mt-1 rounded-md px-2 py-1 text-xs text-ink-muted outline-none hover:text-ink-soft focus-visible:ring-2 focus-visible:ring-blue-500/60"
        >
          {expanded ? t("home.less") : t("home.more", { count: items.length })}
        </button>
      )}
    </>
  );
}

export { PinIcon };

export { useRelativeTime };
