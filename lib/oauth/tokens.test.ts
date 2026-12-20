import { createHash } from "node:crypto";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import {
  ACCESS_TTL_SECONDS,
  accessTtlFor,
  isAllowedRedirectUri,
  openAccessToken,
  openClient,
  openCode,
  openRefreshToken,
  sealAccessToken,
  sealClient,
  sealCode,
  sealRefreshToken,
  verifyPkce,
  type Grant,
} from "./tokens";

const originalSecret = process.env.AUTH_SECRET;

beforeEach(() => {
  process.env.AUTH_SECRET = "test-secret";
});

afterEach(() => {
  process.env.AUTH_SECRET = originalSecret;
});

const grant: Grant = {
  sub: "42",
  login: "octocat",
  gh: "gho_token",
  workspace: "octocat/notes",
  workspaceId: 7,
};

describe("client registration", () => {
  it("round-trips a registration through the client_id itself", () => {
    const clientId = sealClient({ redirectUris: ["https://claude.ai/cb"], name: "Claude", iat: 1 });
    expect(openClient(clientId)).toMatchObject({
      redirectUris: ["https://claude.ai/cb"],
      name: "Claude",
    });
  });

  it("rejects a client_id this server did not issue", () => {
    expect(openClient("made-up")).toBeNull();
  });
});

describe("authorization codes", () => {
  it("carries the grant, the client binding and a replay id", () => {
    const code = sealCode({
      ...grant,
      clientId: "client-1",
      redirectUri: "https://claude.ai/cb",
      challenge: "abc",
    });
    const opened = openCode(code);
    expect(opened).toMatchObject({
      workspace: "octocat/notes",
      clientId: "client-1",
      redirectUri: "https://claude.ai/cb",
      challenge: "abc",
    });
    expect(typeof opened?.jti).toBe("string");
  });

  it("gives each code a distinct replay id", () => {
    const base = {
      ...grant,
      clientId: "c",
      redirectUri: "https://claude.ai/cb",
      challenge: "abc",
    };
    expect(openCode(sealCode(base))?.jti).not.toBe(openCode(sealCode(base))?.jti);
  });

  it("does not open an authorization code as an access token", () => {
    const code = sealCode({
      ...grant,
      clientId: "c",
      redirectUri: "https://claude.ai/cb",
      challenge: "abc",
    });
    expect(openAccessToken(code)).toBeNull();
    expect(openRefreshToken(code)).toBeNull();
  });
});

describe("access and refresh tokens", () => {
  it("keeps the GitHub refresh token out of the access token", () => {
    const token = sealAccessToken({ ...grant, gh: "gho_token" });
    const opened = openAccessToken(token) as Record<string, unknown> | null;
    expect(opened).toMatchObject({ workspace: "octocat/notes", gh: "gho_token" });
    expect(opened).not.toHaveProperty("ghr");
  });

  it("keeps the GitHub refresh token in the refresh token, for rotation", () => {
    const token = sealRefreshToken({ ...grant, ghr: "ghr_token", clientId: "c" });
    expect(openRefreshToken(token)).toMatchObject({ ghr: "ghr_token", clientId: "c" });
  });

  it("carries the protocol permission the person chose, and reads its absence as no", () => {
    expect(openAccessToken(sealAccessToken({ ...grant, protocolWrite: true }))?.protocolWrite).toBe(true);
    expect(openAccessToken(sealAccessToken({ ...grant }))?.protocolWrite).toBe(false);
    const refresh = openRefreshToken(sealRefreshToken({ ...grant, protocolWrite: true, clientId: "c" }));
    expect(refresh?.protocolWrite).toBe(true);
  });

  it("does not open a refresh token as an access token", () => {
    const token = sealRefreshToken({ ...grant, clientId: "c" });
    expect(openAccessToken(token)).toBeNull();
  });
});

describe("accessTtlFor", () => {
  it("uses the full TTL when the GitHub token does not expire", () => {
    expect(accessTtlFor(grant)).toBe(ACCESS_TTL_SECONDS);
  });

  it("never outlives the GitHub token inside it", () => {
    const now = 1_000_000_000_000;
    const ghe = Math.floor(now / 1000) + 120;
    expect(accessTtlFor({ ...grant, ghe }, now)).toBe(120);
  });

  it("reports zero once the GitHub token is already dead", () => {
    const now = 1_000_000_000_000;
    expect(accessTtlFor({ ...grant, ghe: Math.floor(now / 1000) - 5 }, now)).toBe(0);
  });
});

describe("verifyPkce", () => {
  const verifier = "a".repeat(64);
  const challenge = createHash("sha256").update(verifier).digest("base64url");

  it("accepts the verifier its challenge was derived from", () => {
    expect(verifyPkce(verifier, challenge)).toBe(true);
  });

  it("rejects the wrong verifier", () => {
    expect(verifyPkce("b".repeat(64), challenge)).toBe(false);
  });

  it("rejects verifiers outside RFC 7636's length bounds", () => {
    expect(verifyPkce("short", challenge)).toBe(false);
    expect(verifyPkce("a".repeat(129), challenge)).toBe(false);
  });

  it("rejects empty input rather than treating it as a match", () => {
    expect(verifyPkce("", "")).toBe(false);
    expect(verifyPkce(verifier, "")).toBe(false);
  });
});

describe("isAllowedRedirectUri", () => {
  it("allows https and http loopback", () => {
    expect(isAllowedRedirectUri("https://claude.ai/api/mcp/auth_callback")).toBe(true);
    expect(isAllowedRedirectUri("http://127.0.0.1:33418/callback")).toBe(true);
    expect(isAllowedRedirectUri("http://localhost:1234/cb")).toBe(true);
  });

  it("refuses plain http on a real host, and anything with a fragment", () => {
    expect(isAllowedRedirectUri("http://example.com/cb")).toBe(false);
    expect(isAllowedRedirectUri("https://example.com/cb#frag")).toBe(false);
  });

  it("refuses non-URLs and non-http schemes", () => {
    expect(isAllowedRedirectUri("not a url")).toBe(false);
    expect(isAllowedRedirectUri("javascript:alert(1)")).toBe(false);
  });
});
