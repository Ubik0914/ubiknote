import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { RepoNotConnected } from "./repo-not-connected";

describe("RepoNotConnected", () => {
  it("names the repository and leads to GitHub and a reload", () => {
    const settingsUrl = "/apps/x/installations/new";
    render(<RepoNotConnected fullName="me/notes" settingsUrl={settingsUrl} locale="ja" />);

    expect(screen.getByText("me/notes は GitHub App に接続されていません")).toBeTruthy();
    const link = screen.getByRole("link", { name: "GitHub でリポジトリを追加" });
    expect(link.getAttribute("href")).toBe(settingsUrl);
    expect(screen.getByRole("button", { name: "再読み込み" })).toBeTruthy();
  });
});
