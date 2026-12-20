import { act, fireEvent, render } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";

import { MarkdownView } from "@/components/markdown-view";

const NOTE = "# Top\nintro\n\n## A\na body\n\n### A1\na1 body\n\n## B\nb body\n";

function hidden(container: HTMLElement, text: string): boolean {
  const el = [...container.querySelectorAll("article > *")].find((e) => e.textContent?.includes(text));
  return el?.hasAttribute("data-folded-away") ?? false;
}

describe("MarkdownView folding", () => {
  beforeEach(() => localStorage.clear());

  it("hides a section down to the next heading at its level, and remembers it", () => {
    const { container, unmount } = render(<MarkdownView content={NOTE} headingLinks foldKey="o/r/n.md" />);
    const toggle = container.querySelector("h2#a .wsd-fold-toggle") as HTMLButtonElement;
    act(() => fireEvent.click(toggle));
    expect(hidden(container, "a body")).toBe(true);
    expect(hidden(container, "a1 body")).toBe(true);
    expect(hidden(container, "b body")).toBe(false);
    expect(hidden(container, "intro")).toBe(false);
    unmount();

    const again = render(<MarkdownView content={NOTE} headingLinks foldKey="o/r/n.md" />);
    expect(hidden(again.container, "a body")).toBe(true);
  });

  it("draws no toggles without a fold key", () => {
    const { container } = render(<MarkdownView content={NOTE} headingLinks />);
    expect(container.querySelector(".wsd-fold-toggle")).toBeNull();
  });
});
