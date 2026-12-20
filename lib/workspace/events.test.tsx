import { act, renderHook } from "@testing-library/react";
import { useCallback } from "react";
import { describe, expect, it, vi } from "vitest";

import { emit, subscribe, useWorkspaceEvent } from "@/lib/workspace/events";

// The registry exists so an event's name and payload are written down once
// (#474). These check the two halves meet: what `emit` sends is what a
// subscriber receives, and unsubscribing actually stops delivery.

describe("emit / subscribe", () => {
  it("delivers a payload to a subscriber", () => {
    const seen = vi.fn();
    const off = subscribe("reveal-line", seen);

    emit("reveal-line", { path: "Note.md", line: 42 });

    expect(seen).toHaveBeenCalledWith({ path: "Note.md", line: 42 });
    off();
  });

  it("delivers a bare signal with no detail", () => {
    const seen = vi.fn();
    const off = subscribe("open-palette", seen);

    emit("open-palette");

    expect(seen).toHaveBeenCalledTimes(1);
    off();
  });

  it("stops delivering once unsubscribed", () => {
    const seen = vi.fn();
    subscribe("open-palette", seen)();

    emit("open-palette");

    expect(seen).not.toHaveBeenCalled();
  });

  it("keeps events apart", () => {
    const palette = vi.fn();
    const line = vi.fn();
    const offA = subscribe("open-palette", palette);
    const offB = subscribe("reveal-line", line);

    emit("open-palette");

    expect(palette).toHaveBeenCalledTimes(1);
    expect(line).not.toHaveBeenCalled();
    offA();
    offB();
  });

  it("reaches every subscriber to the same event", () => {
    const a = vi.fn();
    const b = vi.fn();
    const offA = subscribe("store-changed", a);
    const offB = subscribe("store-changed", b);

    emit("store-changed");

    expect(a).toHaveBeenCalledTimes(1);
    expect(b).toHaveBeenCalledTimes(1);
    offA();
    offB();
  });

  // Window events aren't structured-cloned, which is what lets a payload carry
  // a live object or a callback (the toast action's onClick relies on this).
  it("passes the payload by reference", () => {
    const seen = vi.fn();
    const off = subscribe("reveal-line", seen);
    const detail = { path: "Note.md", line: 1 };

    emit("reveal-line", detail);

    expect(seen.mock.calls[0][0]).toBe(detail);
    off();
  });
});

describe("useWorkspaceEvent", () => {
  it("subscribes for the life of the component", () => {
    const seen = vi.fn();
    const { unmount } = renderHook(() =>
      useWorkspaceEvent(
        "open-palette",
        useCallback(() => seen(), []),
      ),
    );

    act(() => emit("open-palette"));
    expect(seen).toHaveBeenCalledTimes(1);

    unmount();
    act(() => emit("open-palette"));
    expect(seen).toHaveBeenCalledTimes(1);
  });

  it("hands the handler the typed payload", () => {
    const seen = vi.fn();
    renderHook(() =>
      useWorkspaceEvent(
        "reveal-line",
        useCallback((detail: { path: string; line: number }) => seen(detail), []),
      ),
    );

    act(() => emit("reveal-line", { path: "A.md", line: 7 }));

    expect(seen).toHaveBeenCalledWith({ path: "A.md", line: 7 });
  });
});
