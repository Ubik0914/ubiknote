import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { open, openRaw, seal, sealRaw } from "./sealed";

const originalSecret = process.env.AUTH_SECRET;
const originalPrevious = process.env.AUTH_SECRET_PREVIOUS;

beforeEach(() => {
  process.env.AUTH_SECRET = "secret-a";
  delete process.env.AUTH_SECRET_PREVIOUS;
});

afterEach(() => {
  process.env.AUTH_SECRET = originalSecret;
  process.env.AUTH_SECRET_PREVIOUS = originalPrevious;
});

describe("sealRaw / openRaw", () => {
  it("round-trips a value", () => {
    expect(openRaw(sealRaw("sk-ant-secret", "agent-key"), "agent-key")).toBe("sk-ant-secret");
  });

  it("produces a different ciphertext each time (random IV)", () => {
    expect(sealRaw("same", "agent-key")).not.toBe(sealRaw("same", "agent-key"));
  });

  it("refuses a value sealed for a different purpose", () => {
    const sealed = sealRaw("sk-ant-secret", "agent-key");
    expect(openRaw(sealed, "oauth-access")).toBeNull();
  });

  it("refuses a value sealed under a secret that is no longer configured", () => {
    const sealed = sealRaw("sk-ant-secret", "agent-key");
    process.env.AUTH_SECRET = "secret-b";
    expect(openRaw(sealed, "agent-key")).toBeNull();
  });

  it("still opens under AUTH_SECRET_PREVIOUS during a rotation", () => {
    const sealed = sealRaw("sk-ant-secret", "agent-key");
    process.env.AUTH_SECRET = "secret-b";
    process.env.AUTH_SECRET_PREVIOUS = "secret-a";
    expect(openRaw(sealed, "agent-key")).toBe("sk-ant-secret");
  });

  it("detects tampering instead of returning garbage", () => {
    const sealed = sealRaw("sk-ant-secret", "agent-key");
    const tampered = `${sealed.slice(0, -4)}${sealed.slice(-4) === "AAAA" ? "BBBB" : "AAAA"}`;
    expect(openRaw(tampered, "agent-key")).toBeNull();
  });

  it("returns null rather than throwing on garbage input", () => {
    expect(openRaw("not-base64url!!!", "agent-key")).toBeNull();
    expect(openRaw("", "agent-key")).toBeNull();
  });

  it("throws rather than sealing with no AUTH_SECRET configured", () => {
    delete process.env.AUTH_SECRET;
    expect(() => sealRaw("x", "agent-key")).toThrow(/AUTH_SECRET/);
  });
});

describe("seal / open", () => {
  it("round-trips an object payload", () => {
    const sealed = seal({ sub: "42", workspace: "me/notes" }, "oauth-access", 60);
    expect(open<{ sub: string; workspace: string }>(sealed, "oauth-access")).toMatchObject({
      sub: "42",
      workspace: "me/notes",
    });
  });

  it("stamps an expiry the holder cannot edit, and enforces it on open", () => {
    const sealed = seal({ sub: "42" }, "oauth-code", -1);
    expect(open(sealed, "oauth-code")).toBeNull();
  });

  it("leaves a payload without a TTL valid", () => {
    const sealed = seal({ redirectUris: ["https://example.test/cb"] }, "oauth-client");
    expect(open(sealed, "oauth-client")).toMatchObject({
      redirectUris: ["https://example.test/cb"],
    });
  });

  it("does not open a payload sealed for another purpose", () => {
    const sealed = seal({ sub: "42" }, "oauth-refresh", 60);
    expect(open(sealed, "oauth-access")).toBeNull();
  });
});
