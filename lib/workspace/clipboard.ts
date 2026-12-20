/**
 * Putting text on the clipboard, from wherever it is asked for.
 *
 * Prefer the async Clipboard API; fall back to a hidden textarea and
 * `execCommand` for insecure contexts and browsers without it. It returns
 * whether it worked rather than throwing, because every caller has the same
 * answer to a failure — say so — and none of them can do anything else about
 * it.
 */
export async function writeClipboard(text: string): Promise<boolean> {
  if (navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // fall through to the legacy path
    }
  }
  try {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.style.position = "fixed";
    ta.style.left = "-9999px";
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand("copy");
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}
