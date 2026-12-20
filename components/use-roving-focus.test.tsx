import { act, render } from "@testing-library/react";
import { useRef } from "react";
import { describe, expect, it, vi } from "vitest";

import { useRovingFocus } from "@/components/use-roving-focus";

// Keyboard movement inside every popup in the app — the account menu, the
// theme list, the icon grid. The list/grid distinction is the interesting part:
// a list wraps at its ends, a grid clamps, because wrapping a grid by one row
// lands you somewhere unrelated (#477).

function Popup({
  open,
  columns,
  onClose,
  labels,
  activeLabel,
}: {
  open: boolean;
  columns?: number;
  onClose?: () => void;
  labels: string[];
  activeLabel?: string;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  useRovingFocus({ open, containerRef, columns, onClose, triggerRef });
  return (
    <div>
      <button ref={triggerRef}>trigger</button>
      <div ref={containerRef}>
        {labels.map((label) => (
          <button
            key={label}
            {...(label === activeLabel ? { "data-active": "" } : {})}
          >
            {label}
          </button>
        ))}
      </div>
    </div>
  );
}

/** Renders the popup and flushes the rAF the hook uses to take focus. */
function open(props: Parameters<typeof Popup>[0]) {
  const rendered = render(<Popup {...props} />);
  act(() => void vi.advanceTimersToNextFrame());
  return rendered;
}

function focused(): string | undefined {
  return document.activeElement?.textContent ?? undefined;
}

function press(key: string) {
  act(() => {
    document.activeElement?.dispatchEvent(
      new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }),
    );
  });
}

const ABC = ["a", "b", "c"];

describe("useRovingFocus", () => {
  it("focuses the first item when the popup opens", () => {
    vi.useFakeTimers();
    open({ open: true, labels: ABC });
    expect(focused()).toBe("a");
    vi.useRealTimers();
  });

  it("prefers the item marked data-active", () => {
    vi.useFakeTimers();
    open({ open: true, labels: ABC, activeLabel: "c" });
    expect(focused()).toBe("c");
    vi.useRealTimers();
  });

  it("takes no focus while closed", () => {
    vi.useFakeTimers();
    open({ open: false, labels: ABC });
    expect(focused()).not.toBe("a");
    vi.useRealTimers();
  });

  describe("a single-column list", () => {
    it("moves with ArrowDown/ArrowUp", () => {
      vi.useFakeTimers();
      open({ open: true, labels: ABC });
      press("ArrowDown");
      expect(focused()).toBe("b");
      press("ArrowUp");
      expect(focused()).toBe("a");
      vi.useRealTimers();
    });

    it("treats ArrowRight/ArrowLeft the same as down/up", () => {
      vi.useFakeTimers();
      open({ open: true, labels: ABC });
      press("ArrowRight");
      expect(focused()).toBe("b");
      press("ArrowLeft");
      expect(focused()).toBe("a");
      vi.useRealTimers();
    });

    it("wraps around both ends", () => {
      vi.useFakeTimers();
      open({ open: true, labels: ABC });
      press("ArrowUp");
      expect(focused()).toBe("c");
      press("ArrowDown");
      expect(focused()).toBe("a");
      vi.useRealTimers();
    });

    it("jumps to the ends with Home/End", () => {
      vi.useFakeTimers();
      open({ open: true, labels: ABC });
      press("End");
      expect(focused()).toBe("c");
      press("Home");
      expect(focused()).toBe("a");
      vi.useRealTimers();
    });
  });

  describe("a grid", () => {
    const grid = ["1", "2", "3", "4", "5", "6"];

    it("moves a whole row with ArrowDown", () => {
      vi.useFakeTimers();
      open({ open: true, columns: 3, labels: grid });
      press("ArrowDown");
      expect(focused()).toBe("4");
      vi.useRealTimers();
    });

    it("clamps at the ends instead of wrapping", () => {
      vi.useFakeTimers();
      open({ open: true, columns: 3, labels: grid });
      press("ArrowUp");
      expect(focused()).toBe("1");
      press("End");
      press("ArrowDown");
      expect(focused()).toBe("6");
      vi.useRealTimers();
    });
  });

  it("closes on Escape and hands focus back to the trigger", () => {
    vi.useFakeTimers();
    const onClose = vi.fn();
    open({ open: true, labels: ABC, onClose });
    press("Escape");
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(focused()).toBe("trigger");
    vi.useRealTimers();
  });

  it("leaves Enter to the browser, so a focused button activates normally", () => {
    vi.useFakeTimers();
    open({ open: true, labels: ABC });
    const before = focused();
    press("Enter");
    expect(focused()).toBe(before);
    vi.useRealTimers();
  });

  it("stops listening once unmounted", () => {
    vi.useFakeTimers();
    const onClose = vi.fn();
    const { unmount } = open({ open: true, labels: ABC, onClose });
    unmount();
    act(() => {
      document.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
      );
    });
    expect(onClose).not.toHaveBeenCalled();
    vi.useRealTimers();
  });
});
