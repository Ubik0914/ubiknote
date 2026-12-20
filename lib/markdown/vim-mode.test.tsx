import { describe, expect, it, vi } from "vitest";

import { onVimModeChange, readVimMode, writeVimMode } from "@/lib/markdown/vim-mode";

describe("vim mode preference", () => {
  it("is off until turned on, and tells listeners", () => {
    localStorage.clear();
    expect(readVimMode()).toBe(false);
    const seen = vi.fn();
    const off = onVimModeChange(seen);
    writeVimMode(true);
    expect(readVimMode()).toBe(true);
    expect(seen).toHaveBeenLastCalledWith(true);
    writeVimMode(false);
    expect(seen).toHaveBeenLastCalledWith(false);
    off();
    writeVimMode(true);
    expect(seen).toHaveBeenCalledTimes(2);
  });
});
