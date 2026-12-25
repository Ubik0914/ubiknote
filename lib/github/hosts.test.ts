import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// The hosts are read once at module load, so each case re-imports the module
// with the environment it wants (#471).
async function loadHosts(env: Record<string, string | undefined>) {
  vi.resetModules();
  for (const [key, value] of Object.entries(env)) {
    if (value === undefined) vi.stubEnv(key, "");
    else vi.stubEnv(key, value);
  }
  return import("@/lib/github/hosts");
}

beforeEach(() => {
  vi.unstubAllEnvs();
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

describe("defaults", () => {
  it("points at github.com when nothing is configured", async () => {
    const hosts = await loadHosts({ GITHUB_API_URL: undefined, GITHUB_WEB_URL: undefined });

    expect(hosts.GITHUB_API_URL).toBe("https://api.github.com");
    expect(hosts.GITHUB_WEB_URL).toBe("https://github.com");
    expect(hosts.GITHUB_OAUTH_TOKEN_URL).toBe(
      "https://github.com/login/oauth/access_token",
    );
  });
});

describe("an enterprise deployment", () => {
  it("takes both bases from the environment", async () => {
    const hosts = await loadHosts({
      GITHUB_API_URL: "https://ghe.example.com/api/v3",
      GITHUB_WEB_URL: "https://ghe.example.com",
    });

    expect(hosts.GITHUB_API_URL).toBe("https://ghe.example.com/api/v3");
    expect(hosts.GITHUB_OAUTH_TOKEN_URL).toBe(
      "https://ghe.example.com/login/oauth/access_token",
    );
    expect(hosts.githubAppInstallUrl("my-app")).toBe(
      "https://ghe.example.com/apps/my-app/installations/new",
    );
  });

  // Concatenation is how every caller builds a URL, so a trailing slash in the
  // environment would otherwise produce `//repos/...`.
  it("tolerates a trailing slash", async () => {
    const hosts = await loadHosts({
      GITHUB_API_URL: "https://ghe.example.com/api/v3/",
      GITHUB_WEB_URL: "https://ghe.example.com///",
    });

    expect(hosts.GITHUB_API_URL).toBe("https://ghe.example.com/api/v3");
    expect(hosts.GITHUB_WEB_URL).toBe("https://ghe.example.com");
  });

  it("ignores a blank or whitespace-only value", async () => {
    const hosts = await loadHosts({ GITHUB_API_URL: "   ", GITHUB_WEB_URL: "" });

    expect(hosts.GITHUB_API_URL).toBe("https://api.github.com");
    expect(hosts.GITHUB_WEB_URL).toBe("https://github.com");
  });
});

describe("githubAppSettingsUrl", () => {
  it("leads to the App's own page, or to the list of installed Apps without a slug", async () => {
    const hosts = await loadHosts({});

    expect(hosts.githubAppSettingsUrl("my-app")).toBe(hosts.githubAppInstallUrl("my-app"));
    expect(hosts.githubAppSettingsUrl(undefined)).toBe(
      "https://github.com/settings/installations",
    );
  });
});

describe("githubAppInstallUrl", () => {
  it("percent-encodes the slug", async () => {
    const hosts = await loadHosts({});

    expect(hosts.githubAppInstallUrl("my app/x")).toBe(
      `https://github.com/apps/${encodeURIComponent("my app/x")}/installations/new`,
    );
  });
});
