import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useDebouncedAutosave } from "@/components/use-debounced-autosave";

// The debounce that turns keystrokes into git commits. Its guards are the
// reason a note doesn't get committed once per character, and the reason a
// save deferred by an in-flight commit isn't simply dropped — so they're
// pinned here before anything moves them (#477).

function setOnline(online: boolean) {
  Object.defineProperty(navigator, "onLine", {
    configurable: true,
    get: () => online,
  });
}

beforeEach(() => {
  vi.useFakeTimers();
  setOnline(true);
});

afterEach(() => {
  vi.useRealTimers();
});

describe("useDebouncedAutosave", () => {
  it("fires once the delay elapses", () => {
    const fire = vi.fn();
    renderHook(() =>
      useDebouncedAutosave({
        content: "hello",
        enabled: true,
        saving: false,
        delayMs: 1000,
        fire,
      }),
    );

    act(() => void vi.advanceTimersByTime(999));
    expect(fire).not.toHaveBeenCalled();

    act(() => void vi.advanceTimersByTime(1));
    expect(fire).toHaveBeenCalledTimes(1);
  });

  it("pushes the pending save back on every keystroke", () => {
    const fire = vi.fn();
    const { rerender } = renderHook(
      (content: string) =>
        useDebouncedAutosave({
          content,
          enabled: true,
          saving: false,
          delayMs: 1000,
          fire,
        }),
      { initialProps: "h" },
    );

    act(() => void vi.advanceTimersByTime(800));
    rerender("he");
    act(() => void vi.advanceTimersByTime(800));
    rerender("hel");
    act(() => void vi.advanceTimersByTime(800));
    // 2400ms of typing, but never 1000ms of quiet.
    expect(fire).not.toHaveBeenCalled();

    act(() => void vi.advanceTimersByTime(1000));
    expect(fire).toHaveBeenCalledTimes(1);
  });

  it("does not schedule anything while disabled", () => {
    const fire = vi.fn();
    renderHook(() =>
      useDebouncedAutosave({
        content: "hello",
        enabled: false,
        saving: false,
        delayMs: 1000,
        fire,
      }),
    );

    act(() => void vi.advanceTimersByTime(10_000));
    expect(fire).not.toHaveBeenCalled();
  });

  it("still fires while offline: the save is kept on the device (#895)", () => {
    setOnline(false);
    const fire = vi.fn();
    renderHook(() =>
      useDebouncedAutosave({
        content: "hello",
        enabled: true,
        saving: false,
        delayMs: 1000,
        fire,
      }),
    );

    act(() => void vi.advanceTimersByTime(1000));
    expect(fire).toHaveBeenCalledTimes(1);
  });

  it("defers while a commit is in flight, then fires once it settles", () => {
    const fire = vi.fn();
    const { rerender } = renderHook(
      (saving: boolean) =>
        useDebouncedAutosave({
          content: "hello",
          enabled: true,
          saving,
          delayMs: 1000,
          fire,
        }),
      { initialProps: true },
    );

    act(() => void vi.advanceTimersByTime(1000));
    expect(fire).not.toHaveBeenCalled();

    // The in-flight commit settles: the effect re-runs and re-arms the timer,
    // so the edit made during the commit is not lost.
    rerender(false);
    act(() => void vi.advanceTimersByTime(1000));
    expect(fire).toHaveBeenCalledTimes(1);
  });

  it("calls the newest fire, not the one captured when the timer was armed", () => {
    const stale = vi.fn();
    const fresh = vi.fn();
    const { rerender } = renderHook(
      (fire: () => void) =>
        useDebouncedAutosave({
          content: "hello",
          enabled: true,
          saving: false,
          delayMs: 1000,
          fire,
        }),
      { initialProps: stale },
    );

    act(() => void vi.advanceTimersByTime(500));
    rerender(fresh);
    act(() => void vi.advanceTimersByTime(500));

    expect(stale).not.toHaveBeenCalled();
    expect(fresh).toHaveBeenCalledTimes(1);
  });

  it("cancels a pending save when the note unmounts", () => {
    const fire = vi.fn();
    const { unmount } = renderHook(() =>
      useDebouncedAutosave({
        content: "hello",
        enabled: true,
        saving: false,
        delayMs: 1000,
        fire,
      }),
    );

    act(() => void vi.advanceTimersByTime(500));
    unmount();
    act(() => void vi.advanceTimersByTime(5000));
    expect(fire).not.toHaveBeenCalled();
  });

  describe("resetStatusAfter", () => {
    it("runs the callback after the given delay", () => {
      const reset = vi.fn();
      const { result } = renderHook(() =>
        useDebouncedAutosave({
          content: "hello",
          enabled: false,
          saving: false,
          fire: vi.fn(),
        }),
      );

      act(() => result.current.resetStatusAfter(reset, 2000));
      act(() => void vi.advanceTimersByTime(1999));
      expect(reset).not.toHaveBeenCalled();

      act(() => void vi.advanceTimersByTime(1));
      expect(reset).toHaveBeenCalledTimes(1);
    });

    it("replaces a pending reset rather than stacking one", () => {
      const first = vi.fn();
      const second = vi.fn();
      const { result } = renderHook(() =>
        useDebouncedAutosave({
          content: "hello",
          enabled: false,
          saving: false,
          fire: vi.fn(),
        }),
      );

      act(() => result.current.resetStatusAfter(first, 2000));
      act(() => void vi.advanceTimersByTime(1000));
      act(() => result.current.resetStatusAfter(second, 2000));
      act(() => void vi.advanceTimersByTime(2000));

      expect(first).not.toHaveBeenCalled();
      expect(second).toHaveBeenCalledTimes(1);
    });

    it("cancels a pending reset on unmount", () => {
      const reset = vi.fn();
      const { result, unmount } = renderHook(() =>
        useDebouncedAutosave({
          content: "hello",
          enabled: false,
          saving: false,
          fire: vi.fn(),
        }),
      );

      act(() => result.current.resetStatusAfter(reset, 2000));
      unmount();
      act(() => void vi.advanceTimersByTime(5000));
      expect(reset).not.toHaveBeenCalled();
    });
  });
});
