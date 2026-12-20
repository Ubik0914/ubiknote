import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { NoteSkeleton, WorkspaceSkeleton } from "@/components/skeletons";

describe("WorkspaceSkeleton", () => {
  it("announces that something is on its way", () => {
    // It stands in for a whole screen for seconds at a time, so a screen
    // reader has to be told that rather than being read a page of nothing.
    render(<WorkspaceSkeleton />);
    const status = screen.getByRole("status");
    expect(status.getAttribute("aria-busy")).toBe("true");
    expect(status.getAttribute("aria-label")).toBe("Opening workspace");
  });

  it("stands in for both halves of the workspace", () => {
    const { container } = render(<WorkspaceSkeleton />);
    // The sidebar's placeholder and the note's, so the swap is a fill-in
    // rather than a layout appearing from nothing.
    expect(container.querySelector("aside")).not.toBeNull();
    expect(container.querySelector("main")).not.toBeNull();
    expect(container.querySelector(".wsd-note-frame")).not.toBeNull();
  });

  it("keeps the sidebar placeholder off small screens", () => {
    // Below `md` the real sidebar is a closed overlay. A placeholder there
    // would show a drawer the reader never opened.
    const { container } = render(<WorkspaceSkeleton />);
    const aside = container.querySelector("aside");
    expect(aside?.className).toContain("hidden");
    expect(aside?.className).toContain("md:flex");
  });
});

describe("NoteSkeleton", () => {
  it("takes the note's own frame, so the placeholder text sits on the column", () => {
    const { container } = render(<NoteSkeleton />);
    expect(container.querySelector(".wsd-note-frame")).not.toBeNull();
  });
});
