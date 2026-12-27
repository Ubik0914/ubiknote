import type { EditorView } from "@codemirror/view";

/**
 * Paste, asked for from a menu rather than by ⌘V.
 *
 * What is on the clipboard is read with the async Clipboard API and handed to
 * the editor as a `paste` event, so it goes down the same path a real paste
 * does: images are attached, HTML becomes Markdown, a bare URL gets the link
 * menu (lib/markdown/editor-registry.ts).
 *
 * "denied" is the browser refusing the read, by policy or by the reader
 * answering its prompt with no.
 */
export async function pasteFromClipboard(view: EditorView): Promise<"pasted" | "empty" | "denied"> {
  const data = new DataTransfer();
  try {
    if (typeof navigator.clipboard?.read === "function") {
      for (const item of await navigator.clipboard.read()) {
        for (const type of item.types) {
          if (type === "text/plain" || type === "text/html") {
            data.setData(type, await (await item.getType(type)).text());
          } else if (type.startsWith("image/")) {
            const blob = await item.getType(type);
            data.items.add(new File([blob], `image.${type.slice(6).replace(/\+.*$/, "")}`, { type }));
          }
        }
      }
    } else {
      data.setData("text/plain", await navigator.clipboard.readText());
    }
  } catch {
    return "denied";
  }
  const text = data.getData("text/plain");
  if (!text && !data.getData("text/html") && data.files.length === 0) return "empty";

  view.focus();
  const event = new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true });
  // A browser that drops `clipboardData` from an event made by a page leaves
  // the editor nothing to read; the plain text still goes in.
  if (event.clipboardData) view.contentDOM.dispatchEvent(event);
  if (!event.defaultPrevented && text) {
    view.dispatch({ ...view.state.replaceSelection(text), scrollIntoView: true, userEvent: "input.paste" });
  }
  return "pasted";
}

/** Whether this browser can be asked to paste at all. */
export function canPasteFromMenu(): boolean {
  return typeof navigator !== "undefined" && !!(navigator.clipboard?.read || navigator.clipboard?.readText);
}
