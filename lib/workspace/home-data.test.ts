import { describe, expect, it } from "vitest";

import {
  activityGrid,
  categoryStats,
  DAY_MS,
  inboxNotes,
  noteStats,
  pinnedNotes,
  randomNote,
  recentlyUpdated,
  recentlyViewed,
  relatedNotes,
  staleNotes,
} from "@/lib/workspace/home-data";
import { notePreview } from "@/lib/workspace/note-preview";

const NOW = Date.parse("2026-12-08T12:00:00Z");
const note = (path: string, content = `# ${path}\n\nbody`) => notePreview(path, content);
const A = note("A.md");
const B = note("Work/B.md");
const C = note("Work/C.md");
const D = note("Inbox/D.md");
const ALL = [A, B, C, D];

describe("lists", () => {
  it("orders opened notes newest first and drops ones that are gone", () => {
    const out = recentlyViewed(ALL, { "A.md": 1, "Work/B.md": 3, "Gone.md": 9 });
    expect(out.map((x) => x.note.path)).toEqual(["Work/B.md", "A.md"]);
  });

  it("keeps pin order and skips missing pins", () => {
    expect(pinnedNotes(ALL, ["Work/C.md", "Gone.md", "A.md"]).map((n) => n.path)).toEqual([
      "Work/C.md",
      "A.md",
    ]);
  });

  it("finds the inbox by folder, and none for the root", () => {
    expect(inboxNotes(ALL, "Inbox").map((n) => n.path)).toEqual(["Inbox/D.md"]);
    expect(inboxNotes(ALL, "/inbox/").map((n) => n.path)).toEqual(["Inbox/D.md"]);
    expect(inboxNotes(ALL, "")).toEqual([]);
  });

  it("orders by update time", () => {
    const out = recentlyUpdated(ALL, { "A.md": 5, "Work/C.md": 7 });
    expect(out.map((x) => x.note.path)).toEqual(["Work/C.md", "A.md"]);
  });
});

describe("staleNotes", () => {
  it("lists dated notes oldest first, then undated ones, skipping recent ones", () => {
    const old = NOW - 200 * DAY_MS;
    const older = NOW - 300 * DAY_MS;
    const out = staleNotes(ALL, { "A.md": NOW - DAY_MS }, { "Work/B.md": old, "Work/C.md": older }, NOW, {
      limit: 10,
    });
    expect(out.map((x) => x.note.path)).toEqual(["Work/C.md", "Work/B.md", "Inbox/D.md"]);
    expect(out[2].at).toBeNull();
  });
});

describe("staleNotes with complete dates", () => {
  it("does not call a note old just because it is newer than the dates", () => {
    const out = staleNotes(ALL, {}, { "A.md": NOW - 200 * DAY_MS }, NOW, { undatedAreOld: false });
    expect(out.map((x) => x.note.path)).toEqual(["A.md"]);
  });
});

describe("relatedNotes", () => {
  it("ranks links both ways above shared tags", () => {
    const base = notePreview("Base.md", "# Base\n\n#topic\n\nSee [[Out]].");
    const out = notePreview("Out.md", "# Out");
    const back = notePreview("Back.md", "# Back\n\n[[Base|the base]]");
    const tagged = notePreview("Tagged.md", "# Tagged\n\n#topic");
    const loose = notePreview("Loose.md", "# Loose");
    const previews = [base, out, back, tagged, loose];
    const contents = new Map(
      previews.map((p, i) => [p.path, ["# Base\n\n#topic\n\nSee [[Out]].", "# Out", "# Back\n\n[[Base|the base]]", "# Tagged\n\n#topic", "# Loose"][i]]),
    );
    const related = relatedNotes("Base.md", contents, previews);
    expect(related.map((r) => r.note.path)).toEqual(["Back.md", "Out.md", "Tagged.md"]);
    expect(related[0].reasons).toEqual(["backlink"]);
    expect(related[2].reasons).toEqual(["tag"]);
  });
});

describe("categoryStats", () => {
  it("counts notes per top-level folder, with recent activity", () => {
    const stats = categoryStats(ALL, { "Work/B.md": NOW - DAY_MS }, {}, NOW);
    expect(stats).toEqual([
      { name: "Work", count: 2, active: 1 },
      { name: "", count: 1, active: 0 },
      { name: "Inbox", count: 1, active: 0 },
    ]);
  });
});

describe("noteStats", () => {
  it("counts this week from per-note dates", () => {
    const s = noteStats(
      ALL,
      {
        updated: { "A.md": NOW - DAY_MS, "Work/B.md": NOW - 10 * DAY_MS },
        created: { "A.md": NOW - DAY_MS },
        createdPerDay: null,
        since: NOW - 3 * DAY_MS,
      },
      1,
      NOW,
    );
    expect(s).toEqual({ total: 4, createdThisWeek: 1, createdPartial: true, updatedThisWeek: 1, inbox: 1 });
  });

  it("falls back to creations counted per day", () => {
    const s = noteStats(
      ALL,
      { updated: {}, created: null, createdPerDay: { "2026-12-07": 2, "2026-11-01": 5 }, since: null },
      0,
      NOW,
    );
    expect(s.createdThisWeek).toBe(2);
    expect(s.updatedThisWeek).toBeNull();
  });
});

describe("activityGrid", () => {
  it("ends on today's week with Sunday on top, and scales levels to the busiest day", () => {
    const today = new Date(2026, 11, 8); // a Tuesday
    const grid = activityGrid({ "2026-12-08": 4, "2026-12-07": 1, "2026-12-06": 2 }, today, 2);
    expect(grid.columns).toHaveLength(2);
    const last = grid.columns[1];
    expect(last[0]?.day).toBe("2026-12-06");
    expect(last[2]).toEqual({ day: "2026-12-08", count: 4, level: 4 });
    expect(last[1]?.level).toBe(1);
    expect(last[3]).toBeNull();
    expect(grid.total).toBe(7);
    expect(grid.activeDays).toBe(3);
  });
});

describe("randomNote", () => {
  it("avoids the note just shown when there is another", () => {
    expect(randomNote([A, B], "A.md", () => 0)?.path).toBe("Work/B.md");
    expect(randomNote([A], "A.md", () => 0)?.path).toBe("A.md");
    expect(randomNote([], null)).toBeNull();
  });
});
