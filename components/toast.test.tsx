import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { emitToast, emitToastAfterReload, ToastProvider } from "@/components/toast";

// Every create, update and delete reports how it went with a toast. Two of
// the ways a result reaches the screen are checked here: the window event a
// write raises from anywhere, and the hand-over for a write that ends in a
// hard navigation, where the page it would have been raised on is gone.

afterEach(() => {
  sessionStorage.clear();
  vi.useRealTimers();
});

describe("ToastProvider", () => {
  it("shows a result raised as a window event", () => {
    render(<ToastProvider>{null}</ToastProvider>);
    act(() => emitToast("success", 'Renamed "a" to "b"'));
    expect(screen.getByRole("status").textContent).toContain('Renamed "a" to "b"');
  });

  it("shows a failure as an alert", () => {
    render(<ToastProvider>{null}</ToastProvider>);
    act(() => emitToast("error", "Couldn't save"));
    expect(screen.getByRole("alert").textContent).toContain("Couldn't save");
  });

  it("shows a result handed over from before a reload, once", () => {
    emitToastAfterReload("success", 'Created "First note"');
    const first = render(<ToastProvider>{null}</ToastProvider>);
    expect(screen.getByRole("status").textContent).toContain('Created "First note"');
    first.unmount();

    render(<ToastProvider>{null}</ToastProvider>);
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("ignores a hand-over it cannot read", () => {
    sessionStorage.setItem("websidian:pendingToast", "{not json");
    render(<ToastProvider>{null}</ToastProvider>);
    expect(screen.queryByRole("status")).toBeNull();
    expect(sessionStorage.getItem("websidian:pendingToast")).toBeNull();
  });

  it("plays its exit before it is removed, so the stack can close up", () => {
    vi.useFakeTimers();
    render(<ToastProvider>{null}</ToastProvider>);
    act(() => emitToast("success", "Saved"));
    act(() => {
      screen.getByRole("button", { name: "Dismiss notification" }).click();
    });
    expect(screen.getByRole("status").className).toContain("wsd-toast-out");
    act(() => vi.advanceTimersByTime(300));
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("does not leave while the pointer is on it, and leaves soon after", () => {
    vi.useFakeTimers();
    render(<ToastProvider>{null}</ToastProvider>);
    act(() => emitToast("success", "Saved"));
    fireEvent.mouseEnter(screen.getByRole("status"));
    act(() => vi.advanceTimersByTime(10_000));
    expect(screen.queryByRole("status")).not.toBeNull();
    fireEvent.mouseLeave(screen.getByRole("status"));
    act(() => vi.advanceTimersByTime(2_500 + 300));
    expect(screen.queryByRole("status")).toBeNull();
  });
});
