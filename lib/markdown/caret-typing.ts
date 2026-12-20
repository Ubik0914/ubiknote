// Hold the caret still while you are typing.
//
// A blinking caret is how you find the caret when you have looked away; while
// you are actually typing it is just flicker under your fingers, and it makes
// the letters look like they are arriving unevenly. Every editor worth the name
// therefore stops the blink on a keystroke and starts it again once the typing
// stops — this is that, as a class the stylesheet keys off.
//
// The timer is deliberately a little longer than the gap between two keystrokes
// at speed, so the caret stays solid *through* a burst of typing rather than
// flickering back on between words.

import type { Extension } from "@codemirror/state";
import { EditorView, ViewPlugin, type ViewUpdate } from "@codemirror/view";

/** How long after the last keystroke the caret stays solid. */
const SETTLE_MS = 550;

/** Set on `.cm-editor` while typing; globals.css suppresses the blink under it. */
export const TYPING_CLASS = "wsd-typing";

export function caretTyping(): Extension {
  return ViewPlugin.fromClass(
    class {
      private timer: number | null = null;

      constructor(readonly view: EditorView) {}

      update(update: ViewUpdate) {
        // Only real edits. Moving the caret with an arrow key is exactly when
        // you want it visible, so a selection change is left to blink.
        if (!update.docChanged) return;
        this.view.dom.classList.add(TYPING_CLASS);
        if (this.timer !== null) clearTimeout(this.timer);
        this.timer = window.setTimeout(() => {
          this.timer = null;
          this.view.dom.classList.remove(TYPING_CLASS);
        }, SETTLE_MS);
      }

      destroy() {
        if (this.timer !== null) clearTimeout(this.timer);
        this.view.dom.classList.remove(TYPING_CLASS);
      }
    },
  );
}
