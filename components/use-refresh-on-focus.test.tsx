import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useRefreshOnFocus } from "@/components/use-refresh-on-focus";

// Coming back to the tab is what triggers a reload, so the guards around "came
// back" are the whole of this: a glance must not spend a request, and neither
// must a window being flicked past.

let hidden = false;
let focused = true;

function setState({ h, f }: { h?: boolean; f?: boolean }) {
  if (h !== undefined) hidden = h;
  if (f !== undefined) focused = f;
}

/** Leave the tab the way a phone does: the document is hidden. */
function hide() {
  setState({ h: true, f: false });
  act(() => {
    document.dispatchEvent(new Event("visibilitychange"));
  });
}

/** Leave it the way a desktop does: still on screen, another window clicked. */
function blur() {
  setState({ f: false });
  act(() => {
    window.dispatchEvent(new Event("blur"));
  });
}

function comeBack() {
  setState({ h: false, f: true });
  act(() => {
    document.dispatchEvent(new Event("visibilitychange"));
    window.dispatchEvent(new Event("focus"));
  });
}

beforeEach(() => {
  vi.useFakeTimers();
  hidden = false;
  focused = true;
  vi.spyOn(document, "hidden", "get").mockImplementation(() => hidden);
  vi.spyOn(document, "hasFocus").mockImplementation(() => focused);
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("useRefreshOnFocus", () => {
  it("refreshes after a real absence", () => {
    const refresh = vi.fn();
    renderHook(() => useRefreshOnFocus(refresh));
    hide();
    vi.advanceTimersByTime(60_000);
    comeBack();
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it("counts a blurred window as away, not only a hidden one", () => {
    const refresh = vi.fn();
    renderHook(() => useRefreshOnFocus(refresh));
    blur();
    vi.advanceTimersByTime(60_000);
    comeBack();
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it("ignores a glance", () => {
    const refresh = vi.fn();
    renderHook(() => useRefreshOnFocus(refresh));
    hide();
    vi.advanceTimersByTime(2_000);
    comeBack();
    expect(refresh).not.toHaveBeenCalled();
  });

  it("spends one refresh on someone hopping between two windows", () => {
    const refresh = vi.fn();
    renderHook(() => useRefreshOnFocus(refresh));
    // Three absences, each long enough to count on its own, inside the
    // minimum gap between runs.
    for (let i = 0; i < 3; i += 1) {
      blur();
      vi.advanceTimersByTime(11_000);
      comeBack();
    }
    expect(refresh).toHaveBeenCalledTimes(1);
    // Past the gap, the next return is served again.
    blur();
    vi.advanceTimersByTime(31_000);
    comeBack();
    expect(refresh).toHaveBeenCalledTimes(2);
  });

  it("does nothing while offline", () => {
    const refresh = vi.fn();
    const online = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    renderHook(() => useRefreshOnFocus(refresh));
    hide();
    vi.advanceTimersByTime(60_000);
    comeBack();
    expect(refresh).not.toHaveBeenCalled();
    online.mockReturnValue(true);
  });

  it("does nothing when a focus arrives without a departure", () => {
    const refresh = vi.fn();
    renderHook(() => useRefreshOnFocus(refresh));
    comeBack();
    expect(refresh).not.toHaveBeenCalled();
  });

  it("stays quiet when disabled", () => {
    const refresh = vi.fn();
    renderHook(() => useRefreshOnFocus(refresh, { enabled: false }));
    hide();
    vi.advanceTimersByTime(60_000);
    comeBack();
    expect(refresh).not.toHaveBeenCalled();
  });

  it("unbinds on unmount", () => {
    const refresh = vi.fn();
    const { unmount } = renderHook(() => useRefreshOnFocus(refresh));
    hide();
    vi.advanceTimersByTime(60_000);
    unmount();
    comeBack();
    expect(refresh).not.toHaveBeenCalled();
  });
});
