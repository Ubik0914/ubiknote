import { act, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { MarkdownEditor } from "@/components/markdown-editor";

// The mobile formatting toolbar is `position: fixed` so it can ride above the
// soft keyboard, which took it out of the flow that would have stacked it on
// the note's bottom bar. It sat at the same `bottom: 0` as that bar and, at a
// lower z-index, disappeared behind it whenever the keyboard was closed.
//
// The fix is one decision — how much chrome to clear — published as a CSS
// variable the toolbar and the editor's padding both read. That decision is
// what's pinned here; the layout it drives is Tailwind's, and jsdom loads no
// stylesheet to resolve it.

function bottomChrome(container: HTMLElement): string | undefined {
  const root = container.firstElementChild as HTMLElement | null;
  return root?.style.getPropertyValue("--bottom-chrome");
}

const BAR = "calc(3rem + 1.5rem)";

describe("the space the toolbar clears", () => {
  it("clears the note's bottom bar when one is below it", () => {
    const { container } = render(
      <MarkdownEditor value="" onChange={() => {}} bottomInset={BAR} />,
    );

    expect(bottomChrome(container)).toBe(BAR);
  });

  it("clears nothing when the note has no bottom bar", () => {
    const { container } = render(<MarkdownEditor value="" onChange={() => {}} />);

    expect(bottomChrome(container)).toBe("0px");
  });

  // A read-only note, or one still awaiting a name, renders no bottom bar; the
  // toolbar should sit on the screen edge rather than float above nothing.
  it("clears nothing when the caller says the bar is hidden", () => {
    const { container } = render(
      <MarkdownEditor value="" onChange={() => {}} bottomInset="0px" />,
    );

    expect(bottomChrome(container)).toBe("0px");
  });

  it("publishes the keyboard inset alongside it", () => {
    const { container } = render(
      <MarkdownEditor value="" onChange={() => {}} bottomInset={BAR} />,
    );
    const root = container.firstElementChild as HTMLElement;

    // jsdom has no visualViewport to report one, so the keyboard is closed.
    expect(root.style.getPropertyValue("--kb-inset")).toBe("0px");
  });
});

// The bar sits on top of the soft keyboard, so on a phone it is on screen
// exactly while there is one. Two signals decide that, and which of them is
// load-bearing is the whole of this: the keyboard, so the bar is never a row
// of buttons nobody is about to press; and focus, because the keyboard may be
// up for the note's title instead, right above this editor.
//
// It is hidden by a class rather than unmounted, and jsdom resolves no
// stylesheet, so the class is what can be pinned here.
describe("when the phone's formatting bar is on screen", () => {
  const listeners = new Set<() => void>();

  /** A soft keyboard of `height` px, or none at all when given `null`. */
  function keyboard(height: number | null) {
    const vv =
      height === null
        ? undefined
        : {
            height: 800 - height,
            offsetTop: 0,
            addEventListener: (_: string, fn: () => void) => listeners.add(fn),
            removeEventListener: (_: string, fn: () => void) => listeners.delete(fn),
          };
    Object.defineProperty(window, "visualViewport", { configurable: true, value: vv });
    Object.defineProperty(window, "innerHeight", { configurable: true, value: 800 });
  }

  function focusEditor(container: HTMLElement) {
    const host = container.firstElementChild!.firstElementChild as HTMLElement;
    act(() => {
      host.dispatchEvent(new FocusEvent("focusin", { bubbles: true }));
    });
  }

  function hiddenOnPhone(container: HTMLElement): boolean {
    const bar = container.querySelector(".wsd-md-toolbar") as HTMLElement;
    return bar.className.includes("max-md:hidden");
  }

  afterEach(() => listeners.clear());

  it("is off screen before anything is being typed", () => {
    keyboard(0);
    const { container } = render(<MarkdownEditor value="" onChange={() => {}} />);

    expect(hiddenOnPhone(container)).toBe(true);
  });

  it("comes up with the keyboard", () => {
    keyboard(300);
    const { container } = render(<MarkdownEditor value="" onChange={() => {}} />);
    focusEditor(container);

    expect(hiddenOnPhone(container)).toBe(false);
  });

  // Focus without a keyboard is someone on a desktop, or a phone whose
  // keyboard has been dismissed while the caret stayed put.
  it("stays off screen for focus with no keyboard", () => {
    keyboard(0);
    const { container } = render(<MarkdownEditor value="" onChange={() => {}} />);
    focusEditor(container);

    expect(hiddenOnPhone(container)).toBe(true);
  });

  // A browser that cannot say has to be guessed at, and focus is the guess —
  // it is what this did everywhere before the keyboard could be measured.
  it("falls back to focus where there is nothing to ask", () => {
    keyboard(null);
    const { container } = render(<MarkdownEditor value="" onChange={() => {}} />);

    expect(hiddenOnPhone(container)).toBe(true);
    focusEditor(container);
    expect(hiddenOnPhone(container)).toBe(false);
  });
});
