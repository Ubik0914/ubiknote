// A caret that slides to where it is going, and leaves a streak behind it.
//
// Neovide's one trick worth stealing: the caret is the thing your eye is
// following, and when it teleports your eye has to find it again. Moving it
// over ~100ms, with a short smear along the path, means the eye tracks it
// instead — most useful exactly when the jump was big enough to lose.
//
// Two things keep this cheap. CodeMirror's own caret element is reused rather
// than rebuilt (RectangleMarker.update), and `adjust` only ever writes
// left/top/width/height — never `transform`. So the glide is a transform
// animation on the real caret: no second element, no hiding the original, and
// the blink and halo in globals.css keep working untouched. And the trail is
// *one* element stretched along the path, not a queue of ghosts, so there is
// nothing to pool and nothing to garbage-collect.
//
// Nothing here dispatches a transaction. live-preview, heading-lines and
// blank-lines all rebuild decorations on `selectionSet`, and a caret that
// dispatched on every move would make them do it twice.

import type { Extension } from "@codemirror/state";
import { EditorView, ViewPlugin, type ViewUpdate } from "@codemirror/view";

import {
  caretMotionPlan,
  glideDuration,
  shouldGlide,
  trailBar,
  type CaretRect,
} from "@/lib/markdown/caret-motion";

/** On `.cm-editor` while the caret is in flight; globals.css keeps it solid. */
export const GLIDING_CLASS = "wsd-caret-gliding";

const TRAIL_CLASS = "wsd-caret-trail";
/** The eased curve the rest of the app's entrances use. */
const EASING = "cubic-bezier(0.16, 1, 0.3, 1)";

/**
 * Where the caret is, in the coordinates the cursor layer uses.
 *
 * Asked of the document rather than of the caret element, because the element
 * is written during the measure cycle and reading it would be a race with
 * whichever layer wrote it — the plugin would animate the move before last.
 * `coordsAtPos` answers from the text, which the DOM update already settled.
 *
 * The conversion mirrors the layer's own `getBase`: client coordinates minus
 * the scroller's box, plus its scroll offset. That puts this rect, the caret
 * marker and the trail element in one space.
 */
function caretRect(view: EditorView): CaretRect | null {
  const coords = view.coordsAtPos(view.state.selection.main.head);
  if (!coords) return null;
  const base = view.scrollDOM.getBoundingClientRect();
  const left = coords.left - base.left + view.scrollDOM.scrollLeft;
  const top = coords.top - base.top + view.scrollDOM.scrollTop;
  if (!Number.isFinite(left) || !Number.isFinite(top)) return null;
  return { left, top, height: Math.max(0, coords.bottom - coords.top) };
}

// Always on. It was a Beta toggle, off until asked for; it is how the editor's
// caret moves now, with no setting. Reduced motion is still honoured below —
// that is the person's own setting, and the one that matters here.
export function caretGlide(): Extension {
  return ViewPlugin.fromClass(
    class {
      private previous: CaretRect | null = null;
      private trail: HTMLElement | null = null;
      private running: Animation[] = [];
      private settle: number | null = null;
      private measuring = false;
      private readonly motion = window.matchMedia("(prefers-reduced-motion: reduce)");

      constructor(readonly view: EditorView) {
        this.schedule();
      }

      update(update: ViewUpdate) {
        if (!update.selectionSet && !update.docChanged && !update.geometryChanged) return;
        this.schedule();
      }

      /**
       * Measure where the caret has landed, then animate in the write phase —
       * the split CodeMirror asks for, and the reason the measuring happens
       * through `coordsAtPos` rather than off the caret element.
       */
      private schedule() {
        if (this.measuring) return;
        this.measuring = true;
        this.view.requestMeasure({
          read: () => caretRect(this.view),
          write: (rect) => {
            this.measuring = false;
            const el = this.view.dom.querySelector<HTMLElement>(".cm-cursor-primary");
            if (rect && el) this.moved(el, rect);
          },
        });
      }

      private moved(el: HTMLElement, rect: CaretRect) {
        const previous = this.previous;
        this.previous = rect;
        if (!previous) return;

        const plan = caretMotionPlan(true, this.motion.matches);
        // jsdom has no Web Animations API, and components/markdown-editor.test.tsx
        // renders a real editor — so this is the guard that keeps that suite
        // green, not a feature check for browsers.
        if (!plan.glide || typeof el.animate !== "function") return;
        if (!shouldGlide(previous, rect)) return;

        this.cancel();
        const duration = glideDuration(
          Math.hypot(rect.left - previous.left, rect.top - previous.top),
        );

        // The caret may be mid-blink, and a caret that is invisible for half
        // its own flight is worse than one that jumps.
        this.view.dom.classList.add(GLIDING_CLASS);
        if (this.settle !== null) clearTimeout(this.settle);
        this.settle = window.setTimeout(() => {
          this.settle = null;
          this.view.dom.classList.remove(GLIDING_CLASS);
        }, duration);

        // `fill: "none"` on purpose: when it ends there is no transform left on
        // the element, so the next `adjust()` writes left/top into a caret that
        // is exactly where it says it is.
        this.running.push(
          el.animate(
            [
              {
                transform: `translate(${previous.left - rect.left}px, ${previous.top - rect.top}px)`,
              },
              { transform: "none" },
            ],
            { duration, easing: EASING, fill: "none" },
          ),
        );

        if (plan.trail) this.streak(previous, rect, duration);
      }

      /** One bar from the old caret to the new one, retracting into it. */
      private streak(from: CaretRect, to: CaretRect, duration: number) {
        const bar = trailBar(from, to);
        if (!bar) return;
        const el = this.ensureTrail();
        el.style.left = `${bar.left}px`;
        el.style.top = `${bar.top}px`;
        el.style.width = `${bar.width}px`;
        el.style.height = `${bar.height}px`;
        const rotate = `rotate(${bar.angle}rad)`;
        this.running.push(
          el.animate(
            [
              { transform: `${rotate} scaleX(1)`, opacity: 0.5 },
              { transform: `${rotate} scaleX(0)`, opacity: 0 },
            ],
            { duration: duration * 1.15, easing: EASING, fill: "none" },
          ),
        );
      }

      /**
       * The trail lives in `.cm-scroller`, never in `.cm-cursorLayer`: a layer
       * removes every child it did not draw itself (LayerView.draw), so an
       * element parked in there disappears on the next selection change.
       */
      private ensureTrail(): HTMLElement {
        if (this.trail) return this.trail;
        const el = document.createElement("div");
        el.className = TRAIL_CLASS;
        el.setAttribute("aria-hidden", "true");
        this.view.scrollDOM.appendChild(el);
        this.trail = el;
        return el;
      }

      private cancel() {
        for (const animation of this.running) animation.cancel();
        this.running = [];
      }

      destroy() {
        this.cancel();
        if (this.settle !== null) clearTimeout(this.settle);
        this.view.dom.classList.remove(GLIDING_CLASS);
        this.trail?.remove();
        this.trail = null;
      }
    },
  );
}
