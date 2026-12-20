// @vitest-environment jsdom
import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const apiNoteDates = vi.fn();
vi.mock("@/lib/workspace/file-api", () => ({
  apiNoteDates: (...args: unknown[]) => apiNoteDates(...args),
  apiActivity: vi.fn(),
}));

import { invalidateHomeData, useNoteDates } from "@/components/home/use-home-data";

// The home's dates are kept across visits: the next visit shows the last reply
// in its first paint, asks again only once it is old, and shows a placeholder
// only when there is nothing kept at all.

const reply = (n: number) => ({ updated: { [`n${n}.md`]: n }, created: null, createdPerDay: null, since: null });

beforeEach(() => {
  localStorage.clear();
  apiNoteDates.mockReset();
  vi.useFakeTimers({ shouldAdvanceTime: true, now: 1_000_000 });
});
afterEach(() => {
  vi.useRealTimers();
});

describe("useNoteDates", () => {
  it("is pending on a first visit, then holds the reply", async () => {
    apiNoteDates.mockResolvedValue(reply(1));
    const { result } = renderHook(() => useNoteDates("o", "first", true));
    expect(result.current).toEqual({ value: null, pending: true });
    await waitFor(() => expect(result.current.value).toEqual(reply(1)));
    expect(result.current.pending).toBe(false);
  });

  it("draws the kept reply at once on the next visit, without asking again while fresh", async () => {
    apiNoteDates.mockResolvedValue(reply(1));
    const first = renderHook(() => useNoteDates("o", "kept", true));
    await waitFor(() => expect(first.result.current.value).toEqual(reply(1)));
    first.unmount();

    apiNoteDates.mockClear();
    const { result } = renderHook(() => useNoteDates("o", "kept", true));
    expect(result.current).toEqual({ value: reply(1), pending: false });
    await act(async () => {});
    expect(apiNoteDates).not.toHaveBeenCalled();
  });

  it("shows an old kept reply while a fresh one is fetched", async () => {
    apiNoteDates.mockResolvedValue(reply(1));
    const first = renderHook(() => useNoteDates("o", "stale", true));
    await waitFor(() => expect(first.result.current.value).toEqual(reply(1)));
    first.unmount();

    vi.setSystemTime(1_000_000 + 10 * 60_000);
    apiNoteDates.mockResolvedValue(reply(2));
    const { result } = renderHook(() => useNoteDates("o", "stale", true));
    expect(result.current).toEqual({ value: reply(1), pending: false });
    await waitFor(() => expect(result.current.value).toEqual(reply(2)));
  });

  it("forgets what was kept for a workspace once it is invalidated", async () => {
    apiNoteDates.mockResolvedValue(reply(1));
    const { result } = renderHook(() => useNoteDates("o", "inv", true));
    await waitFor(() => expect(result.current.value).toEqual(reply(1)));

    apiNoteDates.mockResolvedValue(reply(3));
    act(() => invalidateHomeData("o", "inv"));
    await waitFor(() => expect(result.current.value).toEqual(reply(3)));
  });

  it("stops waiting when the request fails with nothing kept", async () => {
    apiNoteDates.mockRejectedValue(new Error("offline"));
    const { result } = renderHook(() => useNoteDates("o", "fail", true));
    await waitFor(() => expect(result.current.pending).toBe(false));
    expect(result.current.value).toBeNull();
  });

  it("is idle when not enabled", () => {
    const { result } = renderHook(() => useNoteDates("o", "off", false));
    expect(result.current).toEqual({ value: null, pending: false });
    expect(apiNoteDates).not.toHaveBeenCalled();
  });
});
