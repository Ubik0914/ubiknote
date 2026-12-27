import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { RepoUnavailable, type UnavailableReason } from "./repo-unavailable";

describe("RepoUnavailable", () => {
  it("names the repository and leads to GitHub and a reload", () => {
    const settingsUrl = "/apps/x/installations/new";
    render(
      <RepoUnavailable
        reason="notConnected"
        fullName="me/notes"
        settingsUrl={settingsUrl}
        locale="ja"
      />,
    );

    expect(screen.getByText("me/notes は GitHub App に接続されていません")).toBeTruthy();
    const link = screen.getByRole("link", { name: "GitHub でリポジトリを追加" });
    expect(link.getAttribute("href")).toBe(settingsUrl);
    expect(screen.getByRole("button", { name: "再読み込み" })).toBeTruthy();
  });

  it("sends a missing or refused repository to GitHub, and any other failure to a reload", () => {
    const show = (reason: UnavailableReason) =>
      render(<RepoUnavailable reason={reason} fullName="me/notes" settingsUrl="/s" locale="ja" />);
    const github = () => screen.queryByRole("link", { name: "GitHub でリポジトリを追加" });

    for (const reason of ["notFound", "forbidden"] as const) {
      const { unmount } = show(reason);
      expect(github()).toBeTruthy();
      unmount();
    }
    show("failed");
    expect(github()).toBeNull();
    expect(screen.getByRole("button", { name: "再読み込み" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "ホーム" })).toBeTruthy();
  });
});
