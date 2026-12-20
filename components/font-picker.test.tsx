import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { FontPicker } from "@/components/font-picker";
import { NOTE_FONT_OPTIONS } from "@/components/settings/options";

// jsdom lays nothing out, so it has no scrollIntoView for the picker to call.
beforeAll(() => {
  Element.prototype.scrollIntoView = () => {};
});
afterEach(() => document.getElementById("wsd-webfont-preview")?.remove());

function setup(value = "system") {
  const onPreview = vi.fn<(v: string | null) => void>();
  const onCommit = vi.fn<(v: string) => void>();
  render(
    <FontPicker options={NOTE_FONT_OPTIONS} value={value} label="Note font" onPreview={onPreview} onCommit={onCommit} />,
  );
  fireEvent.click(screen.getByRole("button", { name: "Note font" }));
  return { onPreview, onCommit };
}

describe("FontPicker", () => {
  it("lists the fonts in groups, each drawn in itself, and fetches the web fonts' preview", () => {
    setup();
    expect(screen.getAllByRole("group").map((g) => g.getAttribute("aria-label"))).toEqual([
      "On this device",
      "Japanese web fonts",
      "Latin web fonts",
      "Monospace web fonts",
    ]);
    const option = screen.getByRole("option", { name: /Noto Serif JP/ });
    expect(option.getAttribute("style")).toContain("var(--wsd-stack-noto-serif-jp)");
    const link = document.getElementById("wsd-webfont-preview") as HTMLLinkElement;
    expect(link.href).toContain("fonts.googleapis.com/css2");
    expect(link.href).toContain("text=");
  });

  it("previews what is browsed and keeps it on Enter", () => {
    const { onPreview, onCommit } = setup();
    fireEvent.keyDown(document, { key: "ArrowDown" });
    expect(onPreview).toHaveBeenLastCalledWith("gothic");
    fireEvent.mouseEnter(screen.getByRole("option", { name: /Inter/ }));
    expect(onPreview).toHaveBeenLastCalledWith("inter");
    fireEvent.keyDown(document, { key: "Enter" });
    expect(onCommit).toHaveBeenCalledWith("inter");
    expect(onPreview).toHaveBeenLastCalledWith(null);
    expect(screen.queryByRole("listbox")).toBeNull();
  });

  it("goes back to the committed font on Escape", () => {
    const { onPreview, onCommit } = setup("serif");
    fireEvent.keyDown(document, { key: "ArrowDown" });
    fireEvent.keyDown(document, { key: "Escape" });
    expect(onCommit).not.toHaveBeenCalled();
    expect(onPreview).toHaveBeenLastCalledWith(null);
  });
});
