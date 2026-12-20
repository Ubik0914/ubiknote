import { act, render, renderHook, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { NotePresence } from "@/components/note-presence";
import { usePresence } from "@/components/use-presence";
import { HEARTBEAT_MS, type PresenceEntry } from "@/lib/workspace/presence";

const MINE = "a".repeat(40);
const THEIRS = "b".repeat(40);

let answer: PresenceEntry[] = [];
const now = 1_000_000;
const sent: Array<Record<string, unknown>> = [];

beforeEach(() => {
  vi.useFakeTimers();
  answer = [];
  sent.length = 0;
  vi.spyOn(globalThis, "fetch").mockImplementation(async (_url, init) => {
    sent.push(JSON.parse(String(init?.body)));
    return new Response(JSON.stringify({ others: answer, now }));
  });
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

function entry(over: Partial<PresenceEntry>): PresenceEntry {
  return { login: "bob", client: "client-bob001", path: "a.md", state: "editing", sha: MINE, at: now, ...over };
}

async function settle() {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(0);
  });
}

function mount(onVersionNews = vi.fn(), enabled = true) {
  return {
    onVersionNews,
    ...renderHook(
      (props: { state: "viewing" | "editing" }) =>
        usePresence({
          owner: "o",
          repo: "r",
          path: "a.md",
          state: props.state,
          sha: MINE,
          login: "alice",
          enabled,
          onVersionNews,
        }),
      { initialProps: { state: "viewing" } },
    ),
  };
}

describe("usePresence", () => {
  it("reports at once and lists the others on the note", async () => {
    answer = [entry({}), entry({ login: "carol", client: "client-car001", path: "other.md" })];
    const { result } = mount();
    await settle();
    expect(sent[0]).toMatchObject({ owner: "o", repo: "r", path: "a.md", state: "viewing", sha: MINE });
    expect(result.current.collaborators.map((c) => c.login)).toEqual(["bob"]);
  });

  it("keeps reporting on the heartbeat", async () => {
    mount();
    await settle();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(HEARTBEAT_MS * 2);
    });
    expect(sent.length).toBeGreaterThanOrEqual(3);
  });

  it("says when it starts editing without waiting for the heartbeat", async () => {
    const { rerender } = mount();
    await settle();
    rerender({ state: "editing" });
    await settle();
    expect(sent.at(-1)).toMatchObject({ state: "editing" });
  });

  it("asks about another version once, not on every heartbeat", async () => {
    answer = [entry({ sha: THEIRS })];
    const { onVersionNews } = mount();
    await settle();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(HEARTBEAT_MS * 3);
    });
    expect(onVersionNews).toHaveBeenCalledTimes(1);
  });

  it("says goodbye when it unmounts", async () => {
    const { unmount } = mount();
    await settle();
    unmount();
    await settle();
    expect(sent.at(-1)).toMatchObject({ leave: true });
  });

  it("sends nothing when disabled", async () => {
    mount(vi.fn(), false);
    await settle();
    expect(sent).toEqual([]);
  });

  it("drops a report that has gone stale", async () => {
    answer = [entry({ at: now - HEARTBEAT_MS * 10 })];
    const { result } = mount();
    await settle();
    expect(result.current.collaborators).toEqual([]);
  });
});

describe("NotePresence", () => {
  it("draws nothing when nobody else is here", () => {
    const { container } = render(<NotePresence collaborators={[]} />);
    expect(container.innerHTML).toBe("");
  });

  it("names each person and what they are doing", () => {
    render(
      <NotePresence
        collaborators={[
          { login: "bob", editing: true, shas: [], at: 1 },
          { login: "carol", editing: false, shas: [], at: 1 },
        ]}
      />,
    );
    expect(screen.getByLabelText("@bob is editing").getAttribute("data-presence-state")).toBe("editing");
    expect(screen.getByLabelText("@carol is viewing").getAttribute("data-presence-state")).toBe("viewing");
  });

  it("sums up everyone past the fourth", () => {
    const many = ["a1", "b2", "c3", "d4", "e5", "f6"].map((login) => ({
      login,
      editing: false,
      shas: [],
      at: 1,
    }));
    render(<NotePresence collaborators={many} />);
    expect(screen.getByText("+2").textContent).toBe("+2");
  });
});
