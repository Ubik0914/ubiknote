// Archiving: getting a note out of the way without deleting it.
//
// An archived note is simply moved under a top-level `.archive/` folder,
// keeping its original path beneath it — `Work/notes/old.md` becomes
// `.archive/Work/notes/old.md`. Two reasons for keeping the sub-path rather
// than flattening: names stay unique (two `old.md` from different folders don't
// collide), and un-archiving is exact, since the original location is simply
// what is left after stripping the prefix. No state is stored anywhere; where
// the file sits *is* whether it is archived.
//
// The dot makes it hidden, matching the convention Obsidian workspaces already use
// for retired material: the file tree filters dot-directories out unless the
// "show dot directories" setting is on, so archiving a note takes it out of
// sight and turning that setting on is how you get back to it. The workspace's
// write policy normally refuses anything under a root-level dot-directory —
// `isProtectedPath` carves out this one folder by name, and only this one.

/**
 * Default folder holding archived notes. Settings → Files can name another
 * one; every function here takes the folder so the choice travels with the
 * call rather than being read from a global.
 */
export const ARCHIVE_DIR = ".archive";

/** True when `path` is the archive folder itself or anything inside it. */
export function isArchived(path: string, dir: string = ARCHIVE_DIR): boolean {
  return path === dir || path.startsWith(`${dir}/`);
}

/**
 * Where `path` goes when archived, or null when it is already archived (or is
 * the archive folder itself) and there is nothing to do.
 */
export function archivePathFor(
  path: string,
  dir: string = ARCHIVE_DIR,
): string | null {
  if (isArchived(path, dir)) return null;
  return `${dir}/${path}`;
}

/**
 * Where an archived `path` returns to, or null when it isn't archived. The
 * archive folder itself has no origin to return to, so it yields null too.
 */
export function unarchivePathFor(
  path: string,
  dir: string = ARCHIVE_DIR,
): string | null {
  if (!path.startsWith(`${dir}/`)) return null;
  const rest = path.slice(dir.length + 1);
  return rest.length > 0 ? rest : null;
}
