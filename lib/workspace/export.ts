// Getting a note out of the workspace: as its own Markdown file, or as a PDF.
//
// Markdown is a straight download of the text — no conversion, so what lands on
// disk is byte-for-byte what the note is. PDF goes through the browser's own
// print pipeline (`@media print` in globals.css lays the page out; the print
// dialog's "Save as PDF" writes the file) rather than a PDF library, for two
// reasons: a library would have to ship its own fonts, and none of the small
// ones handle Japanese, which is most of what this workspace holds. The browser
// already has the system fonts and already knows how to paginate.

/**
 * Filename a note is exported under: its own name, with `extension` replacing
 * whatever it had. `"Work/notes/old.md"` with `"md"` gives `"old.md"`.
 *
 * A path that is somehow empty falls back to `note`, so an export never
 * produces a file called `.md` (hidden on Unix, and unopenable on Windows).
 */
export function exportFileName(path: string, extension: string): string {
  const file = path.split("/").pop() ?? "";
  const dot = file.lastIndexOf(".");
  const stem = (dot > 0 ? file.slice(0, dot) : file).trim();
  return `${stem || "note"}.${extension}`;
}

/**
 * Hands `text` to the browser as a download. Returns false when there is no
 * document to hang the link off (SSR), so callers can stay honest about it.
 */
export function downloadText(
  filename: string,
  text: string,
  type = "text/plain;charset=utf-8",
): boolean {
  if (typeof document === "undefined") return false;
  const url = URL.createObjectURL(new Blob([text], { type }));
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  // Firefox only follows a click on a link that is in the document.
  document.body.appendChild(link);
  link.click();
  link.remove();
  // Not synchronous: revoking before the download has started cancels it in
  // Safari, and the object is small enough that one frame costs nothing.
  requestAnimationFrame(() => URL.revokeObjectURL(url));
  return true;
}
