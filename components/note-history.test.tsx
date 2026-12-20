import { act, fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

// #886: compare the note now with a past version and put back one passage.

const OLD = ["# Note", "", "First paragraph.", "", "Middle stays.", "", "Last paragraph."].join("\n");
const NOW = ["# Note", "", "First paragraph, rewritten.", "", "Middle stays.", "", "Last, also rewritten."].join("\n");

vi.mock("@/lib/workspace/file-api", () => ({
  apiNoteHistory: vi.fn(async () => [
    { sha: "new0000", message: "Update", author: "me", date: null },
    { sha: "old0000", message: "Create", author: "me", date: null },
  ]),
  apiReadFile: vi.fn(async (_o: string, _r: string, sha: string) => ({ content: sha === "old0000" ? OLD : NOW })),
}));

const { NoteHistory } = await import("@/components/note-history");

describe("NoteHistory › compare with now", () => {
  it("puts back one passage and leaves the other as it is now", async () => {
    const onRestorePart = vi.fn();
    render(
      <NoteHistory
        owner="o"
        repo="r"
        branch="main"
        path="Note.md"
        layout="vertical"
        onLayoutChange={() => {}}
        onRestore={() => {}}
        currentText={NOW}
        onRestorePart={onRestorePart}
        onBack={() => {}}
      />,
    );
    await act(async () => {});
    fireEvent.click(await screen.findByText("Create"));
    fireEvent.click(screen.getByRole("tab", { name: "Compare with now" }));
    await act(async () => {});
    const buttons = await screen.findAllByRole("button", { name: "Put this passage back" });
    expect(buttons).toHaveLength(2);
    fireEvent.click(buttons[0]);
    expect(onRestorePart).toHaveBeenCalledWith(
      ["# Note", "", "First paragraph.", "", "Middle stays.", "", "Last, also rewritten."].join("\n"),
      "old0000",
    );
  });
});
