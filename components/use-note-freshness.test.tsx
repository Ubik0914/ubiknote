import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { POLL_EVERY_MS, useNoteFreshness } from "@/components/use-note-freshness";

// This hook spends a request on a timer, which is the thing to be careful
// about: every test here is either "it noticed" or "it did not spend".

let hidden = false;
let online = true;

function hide() {
  hidden = true;
  act(() => {
    document.dispatchEvent(new Event("visibilitychange"));
  });
}

function show() {
  hidden = false;
  act(() => {
    document.dispatchEvent(new Event("visibilitychange"));
  });
}

/** Let the interval fire and the awaits inside it settle. */
async function tick(times = 1) {
  for (let i = 0; i < times; i += 1) {
    await act(async () => {
      await vi.advanceTimersByTimeAsync(POLL_EVERY_MS);
    });
  }
}

beforeEach(() => {
  vi.useFakeTimers();
  hidden = false;
  online = true;
  vi.spyOn(document, "hidden", "get").mockImplementation(() => hidden);
  vi.spyOn(navigator, "onLine", "get").mockImplementation(() => online);
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

/** The hook with everything on and a remote that answers `remote`. */
function setup({
  remote,
  currentVersion = "sha0",
  ...rest
}: {
  remote: () => Promise<string | null>;
  currentVersion?: string | null;
  enabled?: boolean;
  paused?: boolean;
}) {
  const onMoved = vi.fn();
  const readVersion = vi.fn(remote);
  const view = renderHook((props: { currentVersion: string | null; paused?: boolean }) =>
    useNoteFreshness({
      readVersion,
      currentVersion: props.currentVersion,
      onMoved,
      ...rest,
      paused: props.paused ?? rest.paused,
    }),
  { initialProps: { currentVersion, paused: rest.paused } as { currentVersion: string | null; paused?: boolean } });
  return { onMoved, readVersion, view };
}

describe("useNoteFreshness", () => {
  it("reports a version it has not seen", async () => {
    const { onMoved } = setup({ remote: async () => "sha1" });
    await tick();
    expect(onMoved).toHaveBeenCalledTimes(1);
  });

  it("says nothing when the remote holds what the buffer is based on", async () => {
    const { onMoved } = setup({ remote: async () => "sha0" });
    await tick(3);
    expect(onMoved).not.toHaveBeenCalled();
  });

  it("does not poll a hidden tab", async () => {
    const { readVersion } = setup({ remote: async () => "sha1" });
    hide();
    await tick(5);
    expect(readVersion).not.toHaveBeenCalled();
  });

  it("asks once as soon as the tab is shown again", async () => {
    const { readVersion } = setup({ remote: async () => "sha0" });
    hide();
    show();
    await act(async () => {});
    expect(readVersion).toHaveBeenCalledTimes(1);
  });

  it("does not poll while a save is in flight", async () => {
    // The version about to land is one we are creating. Reporting our own
    // write back as somebody else's change is worse than saying nothing.
    const { readVersion } = setup({ remote: async () => "sha1", paused: true });
    await tick(3);
    expect(readVersion).not.toHaveBeenCalled();
  });

  it("does nothing offline", async () => {
    online = false;
    const { readVersion } = setup({ remote: async () => "sha1" });
    await tick(3);
    expect(readVersion).not.toHaveBeenCalled();
  });

  it("does nothing when disabled", async () => {
    const { readVersion } = setup({ remote: async () => "sha1", enabled: false });
    await tick(3);
    expect(readVersion).not.toHaveBeenCalled();
  });

  it("stays quiet without a version to compare against", async () => {
    // A draft has no remote version yet, so every answer would look like a
    // change.
    const { readVersion, onMoved } = setup({
      remote: async () => "sha1",
      currentVersion: null,
    });
    await tick(3);
    expect(readVersion).not.toHaveBeenCalled();
    expect(onMoved).not.toHaveBeenCalled();
  });

  it("treats an unanswerable read as no news", async () => {
    const { onMoved } = setup({ remote: async () => null });
    await tick(2);
    expect(onMoved).not.toHaveBeenCalled();
  });

  it("treats a failed read as no news", async () => {
    const { onMoved } = setup({
      remote: async () => {
        throw new Error("offline-ish");
      },
    });
    await tick(2);
    expect(onMoved).not.toHaveBeenCalled();
  });

  it("does not stack a second request on top of a slow one", async () => {
    let resolve: ((v: string) => void) | undefined;
    const { readVersion } = setup({
      remote: () => new Promise<string>((r) => { resolve = r; }),
    });
    await tick(3);
    expect(readVersion).toHaveBeenCalledTimes(1);
    await act(async () => { resolve?.("sha0"); });
    await tick();
    expect(readVersion).toHaveBeenCalledTimes(2);
  });

  it("does not report a save that landed while the request was out", async () => {
    // The answer comes back naming the version our own save had just created.
    // Comparing against the base as it was when the request left would call
    // that somebody else's change.
    let resolve: ((v: string) => void) | undefined;
    const { onMoved, view } = setup({
      remote: () => new Promise<string>((r) => { resolve = r; }),
    });
    await tick();
    view.rerender({ currentVersion: "sha1" });
    await act(async () => { resolve?.("sha1"); });
    expect(onMoved).not.toHaveBeenCalled();
  });

  it("stops polling once unmounted", async () => {
    const { readVersion, view } = setup({ remote: async () => "sha0" });
    view.unmount();
    await tick(3);
    expect(readVersion).not.toHaveBeenCalled();
  });
});
