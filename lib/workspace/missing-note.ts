// A page that was not found sends its reader to the workspace's home
// (components/note-missing.tsx) with what it was looking for in this query
// parameter, and the home says so once (components/home/home-screen.tsx).
export const MISSING_PARAM = "missing";

/** The name to show for a missing path: its last part, without `.md`. */
export function missingName(path: string): string {
  const last = path.split("/").filter(Boolean).pop() ?? path;
  return last.replace(/\.md$/i, "");
}
