import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { translate } from "@/lib/i18n/locale";
import { PropertySettings } from "@/components/settings/property-settings";
import type { PropertyKeySpec } from "@/lib/markdown/meta-keys";

const t = (key: Parameters<typeof translate>[1], vars?: Record<string, string | number>) => translate("en", key, vars);

function setup(keys: PropertyKeySpec[]) {
  const change = vi.fn<(next: PropertyKeySpec[]) => void>();
  render(<PropertySettings t={t} readOnly={false} propertyKeys={keys} changePropertyKeys={change} />);
  return change;
}

describe("PropertySettings", () => {
  it("adds a key, renames it, and changes its kind", () => {
    const change = setup([{ key: "title", kind: "text" }]);
    fireEvent.click(screen.getByRole("button", { name: "Add key" }));
    expect(change).toHaveBeenLastCalledWith([{ key: "title", kind: "text" }, { key: "", kind: "text" }]);
    fireEvent.change(screen.getByRole("textbox", { name: "Key" }), { target: { value: "heading" } });
    expect(change).toHaveBeenLastCalledWith([{ key: "heading", kind: "text" }]);
    fireEvent.change(screen.getByRole("combobox", { name: "Kind" }), { target: { value: "list" } });
    expect(change).toHaveBeenLastCalledWith([{ key: "title", kind: "list" }]);
  });

  it("takes a choice key's choices as a comma-separated list", () => {
    const change = setup([{ key: "priority", kind: "choice", choices: [] }]);
    expect(screen.getByText("Add at least one choice.")).toBeTruthy();
    const choices = screen.getByRole("textbox", { name: "Choices for priority" });
    fireEvent.change(choices, { target: { value: "high, low, high," } });
    fireEvent.blur(choices);
    expect(change).toHaveBeenLastCalledWith([{ key: "priority", kind: "choice", choices: ["high", "low"] }]);
  });

  it("says what is wrong with a row, and removes one", () => {
    const change = setup([
      { key: "due", kind: "text" },
      { key: "due", kind: "text" },
      { key: "a:b", kind: "text" },
    ]);
    expect(screen.getAllByText("This key is already in the list.")).toHaveLength(2);
    expect(screen.getByText(/cannot be empty, contain a colon/)).toBeTruthy();
    expect(screen.getByText("Rows with a problem are left out when you save.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Remove a:b" }));
    expect(change).toHaveBeenLastCalledWith([
      { key: "due", kind: "text" },
      { key: "due", kind: "text" },
    ]);
  });

  it("restores the defaults", () => {
    const change = setup([{ key: "due", kind: "text" }]);
    fireEvent.click(screen.getByRole("button", { name: "Restore defaults" }));
    expect(change.mock.lastCall?.[0].map((k) => k.key)).toEqual([
      "title", "tags", "aliases", "type", "status", "icon", "color",
    ]);
  });
});
