import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { InlineTitle } from "@/components/inline-title";
import { NoteProperties, suggestTags } from "@/components/note-properties";

// The note's properties, edited in place under its title. Each check is on
// the source the panel hands back, since that is what gets saved.

const NOTE = "---\nstatus: draft\ntags:\n  - a\n  - b\n---\n\nBody\n";

function setup(raw = NOTE) {
  const onChange = vi.fn<(next: string) => void>();
  render(<NoteProperties raw={raw} onChange={onChange} />);
  return onChange;
}

describe("NoteProperties", () => {
  it("writes a changed value when the field is left, keeping the body", () => {
    const onChange = setup();
    const field = screen.getByRole("textbox", { name: "status" });
    fireEvent.change(field, { target: { value: "done" } });
    expect(onChange).not.toHaveBeenCalled();
    fireEvent.blur(field);
    expect(onChange).toHaveBeenCalledWith("---\nstatus: done\ntags:\n  - a\n  - b\n---\n\nBody\n");
  });

  it("puts the value back on Escape and writes nothing", () => {
    const onChange = setup();
    const field = screen.getByRole<HTMLInputElement>("textbox", { name: "status" });
    fireEvent.change(field, { target: { value: "done" } });
    fireEvent.keyDown(field, { key: "Escape" });
    fireEvent.blur(field);
    expect(field.value).toBe("draft");
    expect(onChange).not.toHaveBeenCalled();
  });

  it("takes an item out of a list, and adds one", () => {
    const onChange = setup();
    fireEvent.click(screen.getByRole("button", { name: "Remove a" }));
    expect(onChange).toHaveBeenLastCalledWith("---\nstatus: draft\ntags:\n  - b\n---\n\nBody\n");
    // The tags row is a combobox (see "the tags row, as a combobox" below).
    const add = screen.getByRole("combobox", { name: "Add" });
    fireEvent.change(add, { target: { value: "c" } });
    fireEvent.keyDown(add, { key: "Enter" });
    expect(onChange).toHaveBeenLastCalledWith("---\nstatus: draft\ntags:\n  - a\n  - b\n  - c\n---\n\nBody\n");
  });

  it("removes a property", () => {
    const onChange = setup();
    fireEvent.click(screen.getByRole("button", { name: "Remove status" }));
    expect(onChange).toHaveBeenCalledWith("---\ntags:\n  - a\n  - b\n---\n\nBody\n");
  });

  it("adds a property from the keys the app offers, creating the block on a note without one", () => {
    const onChange = setup("Body\n");
    fireEvent.click(screen.getByRole("button", { name: "Add property" }));
    const key = screen.getByRole("combobox", { name: "Name" });
    // Only the app's keys, and no way to type another.
    expect([...key.querySelectorAll("option:not([disabled])")].map((o) => o.getAttribute("value"))).toEqual([
      "title", "tags", "aliases", "type", "status", "icon", "color",
    ]);
    expect(screen.queryByRole("textbox", { name: "Name" })).toBeNull();
    fireEvent.change(key, { target: { value: "status" } });
    const value = screen.getByRole("textbox", { name: "Value" });
    fireEvent.change(value, { target: { value: "draft" } });
    fireEvent.keyDown(value, { key: "Enter" });
    expect(onChange).toHaveBeenCalledWith("---\nstatus: draft\n---\n\nBody\n");
  });

  it("does not offer a key the note already has", () => {
    setup();
    fireEvent.click(screen.getByRole("button", { name: "Add property" }));
    const values = [...screen.getByRole("combobox", { name: "Name" }).querySelectorAll("option")].map((o) => o.getAttribute("value"));
    expect(values).not.toContain("status");
    expect(values).not.toContain("tags");
  });

  it("adds a list key as a list, and a colour from its choices at once", () => {
    const onChange = setup("Body\n");
    fireEvent.click(screen.getByRole("button", { name: "Add property" }));
    fireEvent.change(screen.getByRole("combobox", { name: "Name" }), { target: { value: "tags" } });
    const item = screen.getByRole("combobox", { name: "Add" });
    fireEvent.change(item, { target: { value: "work" } });
    fireEvent.keyDown(item, { key: "Enter" });
    fireEvent.click(screen.getByRole("button", { name: "Add property" }));
    expect(onChange).toHaveBeenLastCalledWith("---\ntags:\n  - work\n---\n\nBody\n");

    onChange.mockClear();
    fireEvent.click(screen.getByRole("button", { name: "Add property" }));
    fireEvent.change(screen.getByRole("combobox", { name: "Name" }), { target: { value: "color" } });
    fireEvent.change(screen.getByRole("combobox", { name: "Value" }), { target: { value: "teal" } });
    expect(onChange).toHaveBeenLastCalledWith("---\ncolor: teal\n---\n\nBody\n");
  });

  it("edits a colour with its choices", () => {
    const onChange = setup("---\ncolor: red\n---\nBody\n");
    fireEvent.change(screen.getByRole("combobox", { name: "color" }), { target: { value: "blue" } });
    expect(onChange).toHaveBeenCalledWith("---\ncolor: blue\n---\nBody\n");
  });

  it("keeps a key the app does not offer, editable", () => {
    const onChange = setup("---\nproject: alpha\n---\nBody\n");
    const field = screen.getByRole("textbox", { name: "project" });
    fireEvent.change(field, { target: { value: "beta" } });
    fireEvent.blur(field);
    expect(onChange).toHaveBeenCalledWith("---\nproject: beta\n---\nBody\n");
  });

  it("offers the workspace's own keys, with their kinds", () => {
    const onChange = vi.fn<(next: string) => void>();
    render(
      <NoteProperties
        raw={"Body\n"}
        onChange={onChange}
        keys={[
          { key: "priority", kind: "choice", choices: ["high", "low"] },
          { key: "due", kind: "text" },
        ]}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Add property" }));
    const key = screen.getByRole("combobox", { name: "Name" });
    expect([...key.querySelectorAll("option:not([disabled])")].map((o) => o.textContent)).toEqual(["priority", "due"]);
    fireEvent.change(key, { target: { value: "priority" } });
    fireEvent.change(screen.getByRole("combobox", { name: "Value" }), { target: { value: "high" } });
    expect(onChange).toHaveBeenCalledWith("---\npriority: high\n---\n\nBody\n");
  });

  it("hides the add button when the workspace offers no keys", () => {
    render(<NoteProperties raw={"Body\n"} onChange={vi.fn()} keys={[]} />);
    expect(screen.queryByRole("button", { name: "Add property" })).toBeNull();
  });

  it("only shows a block it cannot rewrite safely", () => {
    render(<NoteProperties raw={"---\n# kept\nstatus: draft\n---\nBody"} onChange={vi.fn()} />);
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(screen.getByText(/note source/)).toBeTruthy();
  });

  it("only shows the values without a way to change them", () => {
    render(<NoteProperties raw={NOTE} />);
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(screen.getByText("draft")).toBeTruthy();
  });
});

describe("suggestTags", () => {
  const all = ["work", "idea", "reading", "workout", "homework"];
  it("leaves out tags the note has, and puts tags starting with the text first", () => {
    expect(suggestTags(all, ["Idea"], "")).toEqual(["work", "reading", "workout", "homework"]);
    expect(suggestTags(all, [], "#wor")).toEqual(["work", "workout", "homework"]);
    expect(suggestTags(all, ["work"], "WOR")).toEqual(["workout", "homework"]);
  });
});

describe("the tags row, as a combobox", () => {
  const TAGS = ["work", "idea", "workout"];
  function setupTags(raw = "---\ntags:\n  - idea\n---\nBody\n") {
    const onChange = vi.fn<(next: string) => void>();
    render(<NoteProperties raw={raw} onChange={onChange} tags={TAGS} />);
    return onChange;
  }

  it("suggests the workspace's tags it does not have yet, as a listbox", () => {
    setupTags();
    const box = screen.getByRole("combobox", { name: "Add" });
    fireEvent.focus(box);
    expect(box.getAttribute("aria-expanded")).toBe("true");
    expect(screen.getAllByRole("option").map((o) => o.textContent)).toEqual(["#work", "#workout"]);
  });

  it("picks a suggestion with the arrow keys and Enter", () => {
    const onChange = setupTags();
    const box = screen.getByRole("combobox", { name: "Add" });
    fireEvent.focus(box);
    fireEvent.change(box, { target: { value: "wo" } });
    fireEvent.keyDown(box, { key: "ArrowDown" });
    fireEvent.keyDown(box, { key: "ArrowDown" });
    expect(box.getAttribute("aria-activedescendant")).toBe(screen.getAllByRole("option")[1].id);
    fireEvent.keyDown(box, { key: "Enter" });
    expect(onChange).toHaveBeenCalledWith("---\ntags:\n  - idea\n  - workout\n---\nBody\n");
  });

  it("picks a suggestion with the pointer", () => {
    const onChange = setupTags();
    const box = screen.getByRole("combobox", { name: "Add" });
    fireEvent.focus(box);
    fireEvent.mouseDown(screen.getByRole("option", { name: "#work" }));
    expect(onChange).toHaveBeenCalledWith("---\ntags:\n  - idea\n  - work\n---\nBody\n");
  });

  it("still takes a new tag, without its #", () => {
    const onChange = setupTags();
    const box = screen.getByRole("combobox", { name: "Add" });
    fireEvent.change(box, { target: { value: "#new" } });
    fireEvent.keyDown(box, { key: "Enter" });
    expect(onChange).toHaveBeenCalledWith("---\ntags:\n  - idea\n  - new\n---\nBody\n");
  });

  it("closes the suggestions on the first Escape and keeps what is typed", () => {
    setupTags();
    const box = screen.getByRole<HTMLInputElement>("combobox", { name: "Add" });
    fireEvent.focus(box);
    fireEvent.change(box, { target: { value: "wo" } });
    fireEvent.keyDown(box, { key: "Escape" });
    expect(box.getAttribute("aria-expanded")).toBe("false");
    expect(box.value).toBe("wo");
  });

  it("is a plain box for a list that is not tags", () => {
    render(<NoteProperties raw={"---\naliases:\n  - a\n---\n"} onChange={vi.fn()} tags={TAGS} />);
    expect(screen.queryByRole("combobox", { name: "Add" })).toBeNull();
    expect(screen.getByRole("textbox", { name: "Add" })).toBeTruthy();
  });
});

describe("InlineTitle, read-only, with properties", () => {
  it("is a button that toggles them and says whether they are open", () => {
    const onPress = vi.fn();
    const { rerender } = render(
      <InlineTitle value="Note" editable={false} onChange={vi.fn()} onCommit={vi.fn()} onPress={onPress} expanded={false} controls="p" />,
    );
    const title = screen.getByRole("button", { name: "Note" });
    expect(title.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(title);
    expect(onPress).toHaveBeenCalledTimes(1);
    rerender(
      <InlineTitle value="Note" editable={false} onChange={vi.fn()} onCommit={vi.fn()} onPress={onPress} expanded controls="p" />,
    );
    expect(screen.getByRole("button", { name: "Note" }).getAttribute("aria-expanded")).toBe("true");
  });
});
