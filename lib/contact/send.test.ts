import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { issueBody, normalizeContact, sendContact } from "@/lib/contact/send";

describe("normalizeContact", () => {
  it("needs a subject or a message", () => {
    expect(normalizeContact({ subject: "  ", message: "\n" })).toBeNull();
  });

  it("takes the first line as the subject when none is given, and caps both", () => {
    const out = normalizeContact({ subject: "", message: `First line\n${"x".repeat(6000)}` });
    expect(out?.subject).toBe("First line");
    expect(out?.message.length).toBe(5000);
  });

  it("keeps a page path and nothing else", () => {
    expect(normalizeContact({ subject: "a", message: "b", page: "/docs/x" })?.page).toBe("/docs/x");
    expect(normalizeContact({ subject: "a", message: "b", page: "https://evil.example/" })?.page).toBeNull();
    expect(normalizeContact({ subject: "a", message: "b", page: "/x?token=1" })?.page).toBeNull();
  });
});

describe("issueBody", () => {
  it("carries the message and where it came from, nothing about the sender", () => {
    const body = issueBody("Hello", "/contact", "id-1");
    expect(body).toContain("Hello");
    expect(body).toContain("`/contact`");
    expect(body).toContain("`id-1`");
  });
});

describe("sendContact", () => {
  const env = { ...process.env };
  beforeEach(() => {
    delete process.env.CONTACT_GITHUB_TOKEN;
    delete process.env.UPSTASH_REDIS_REST_URL;
    delete process.env.UPSTASH_REDIS_REST_TOKEN;
  });
  afterEach(() => {
    process.env = { ...env };
    vi.unstubAllGlobals();
  });

  it("fails honestly with nowhere to send to", async () => {
    expect(await sendContact({ subject: "a", message: "b" })).toEqual({ ok: false, error: "failed" });
  });

  it("opens an issue on the app's repository with the token kept for it", async () => {
    process.env.CONTACT_GITHUB_TOKEN = "t";
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ html_url: "u" }), { status: 201 }));
    vi.stubGlobal("fetch", fetchMock);
    const result = await sendContact({ subject: "Bug", message: "It broke", page: "/contact" });
    expect(result.ok).toBe(true);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toMatch(/\/repos\/Ubik0914\/vaulter\/issues$/);
    const sent = JSON.parse(String(init.body)) as { title: string; body: string };
    expect(sent.title).toBe("Bug");
    expect(sent.body).toContain("It broke");
  });

  it("counts as sent when it was kept even if the issue could not be opened", async () => {
    process.env.UPSTASH_REDIS_REST_URL = "https://kv.example";
    process.env.UPSTASH_REDIS_REST_TOKEN = "k";
    process.env.CONTACT_GITHUB_TOKEN = "t";
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) =>
        url.startsWith("https://kv.example") ? new Response("1") : new Response("no", { status: 500 }),
      ),
    );
    expect((await sendContact({ subject: "a", message: "b" })).ok).toBe(true);
  });
});
