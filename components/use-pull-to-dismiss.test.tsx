import { act, renderHook } from "@testing-library/react";
import { createRef } from "react";
import { describe, expect, it, vi } from "vitest";

import { usePullToDismiss } from "@/components/use-pull-to-dismiss";

// The gesture that puts a full-screen sheet away on a phone. Its guards are
// what keep an ordinary scroll back up through the content from closing the
// thing you are reading, so they are pinned here.

function touch(y: number) {
  return { touches: [{ clientY: y }] } as unknown as React.TouchEvent;
}

/** A stand-in scroll body, parked at `scrollTop`. */
function body(scrollTop: number) {
  const ref = createRef<HTMLElement>() as React.RefObject<HTMLElement | null>;
  ref.current = { scrollTop } as HTMLElement;
  return ref;
}

describe("usePullToDismiss", () => {
  it("tracks a downward drag from the top, with resistance and a cap", () => {
    const { result } = renderHook(() => usePullToDismiss(() => {}, body(0)));
    act(() => result.current.onPullStart(touch(100)));
    act(() => result.current.onPullMove(touch(200)));
    // 100px of finger at 0.65 resistance.
    expect(result.current.pull).toBe(65);
    act(() => result.current.onPullMove(touch(1000)));
    expect(result.current.pull).toBe(180); // capped
  });

  it("ignores an upward drag", () => {
    const { result } = renderHook(() => usePullToDismiss(() => {}, body(0)));
    act(() => result.current.onPullStart(touch(300)));
    act(() => result.current.onPullMove(touch(200)));
    expect(result.current.pull).toBe(0);
  });

  it("does not start while the content is scrolled down", () => {
    const onDismiss = vi.fn();
    const { result } = renderHook(() => usePullToDismiss(onDismiss, body(240)));
    act(() => result.current.onPullStart(touch(100)));
    act(() => result.current.onPullMove(touch(400)));
    expect(result.current.pull).toBe(0);
    act(() => result.current.onPullEnd());
    expect(onDismiss).not.toHaveBeenCalled();
  });

  it("dismisses when released past the threshold", () => {
    const onDismiss = vi.fn();
    const { result } = renderHook(() => usePullToDismiss(onDismiss, body(0)));
    act(() => result.current.onPullStart(touch(0)));
    act(() => result.current.onPullMove(touch(160))); // 104px after resistance
    expect(result.current.armed).toBe(true);
    vi.useFakeTimers();
    try {
      act(() => result.current.onPullEnd());
      expect(onDismiss).toHaveBeenCalledTimes(1);
      // It leaves from where it was let go, not from the top…
      expect(result.current.pull).toBeGreaterThan(0);
      expect(result.current.releasing).toBe(false);
      // …and the offset is gone once the sheet is.
      act(() => vi.advanceTimersByTime(500));
      expect(result.current.pull).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it("springs back when released short of it", () => {
    const onDismiss = vi.fn();
    const { result } = renderHook(() => usePullToDismiss(onDismiss, body(0)));
    act(() => result.current.onPullStart(touch(0)));
    act(() => result.current.onPullMove(touch(100))); // 65px — not far enough
    expect(result.current.armed).toBe(false);
    act(() => result.current.onPullEnd());
    expect(onDismiss).not.toHaveBeenCalled();
    expect(result.current.pull).toBe(0);
  });

  it("cancels once the content scrolls away from the top mid-gesture", () => {
    const onDismiss = vi.fn();
    const ref = body(0);
    const { result } = renderHook(() => usePullToDismiss(onDismiss, ref));
    act(() => result.current.onPullStart(touch(0)));
    act(() => result.current.onPullMove(touch(200)));
    expect(result.current.pull).toBeGreaterThan(0);
    // The list scrolled under the finger — the content wins from here.
    ref.current!.scrollTop = 50;
    act(() => result.current.onPullMove(touch(400)));
    expect(result.current.pull).toBe(0);
    act(() => result.current.onPullEnd());
    expect(onDismiss).not.toHaveBeenCalled();
  });

  it("does nothing on an end that never started", () => {
    const onDismiss = vi.fn();
    const { result } = renderHook(() => usePullToDismiss(onDismiss, body(0)));
    act(() => result.current.onPullEnd());
    expect(onDismiss).not.toHaveBeenCalled();
  });
});
