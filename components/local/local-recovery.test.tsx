import { render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const recover = vi.fn<(reason: unknown) => Promise<boolean>>();
vi.mock("@/lib/workspace/local-recovery", () => ({
  recoverLocalWorkspace: (reason: unknown) => recover(reason),
  resetLocalWorkspaceByHand: vi.fn(),
  recoveryLocale: () => "en",
}));

import { LocalErrorBoundary } from "@/components/local/local-recovery";

function Broken(): React.ReactNode {
  throw new Error("settings in the wrong shape");
}

describe("LocalErrorBoundary", () => {
  beforeEach(() => {
    recover.mockReset();
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  it("hands a render crash to the reset instead of showing it", async () => {
    recover.mockResolvedValue(true);
    render(
      <LocalErrorBoundary>
        <Broken />
      </LocalErrorBoundary>,
    );
    expect(screen.getByRole("status").textContent).toMatch(/Resetting/);
    await waitFor(() => expect(recover).toHaveBeenCalledTimes(1));
    expect((recover.mock.calls[0][0] as Error).message).toBe("settings in the wrong shape");
  });

  it("offers the way out by hand once the resets are spent", async () => {
    recover.mockResolvedValue(false);
    render(
      <LocalErrorBoundary>
        <Broken />
      </LocalErrorBoundary>,
    );
    expect(await screen.findByText("The local workspace cannot be opened")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Reset everything" })).toBeTruthy();
  });

  it("renders its children when nothing throws", () => {
    render(
      <LocalErrorBoundary>
        <p>workspace</p>
      </LocalErrorBoundary>,
    );
    expect(screen.getByText("workspace")).toBeTruthy();
    expect(recover).not.toHaveBeenCalled();
  });
});
