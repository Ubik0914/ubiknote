import { describe, expect, it } from "vitest";

import { parseLinkMetadata } from "@/lib/markdown/link-metadata";

const URL_ = "https://example.com/article";

describe("parseLinkMetadata", () => {
  it("prefers Open Graph over the plain title", () => {
    const html = `
      <title>Fallback</title>
      <meta property="og:title" content="Real Title">
      <meta property="og:description" content="A description.">
      <meta property="og:site_name" content="Example">
    `;
    expect(parseLinkMetadata(html, URL_)).toMatchObject({
      title: "Real Title",
      description: "A description.",
      siteName: "Example",
    });
  });

  it("falls back to <title> when there is no og:title", () => {
    expect(parseLinkMetadata("<title>Just This</title>", URL_).title).toBe("Just This");
  });

  it("reads attributes in either order", () => {
    const html = `<meta content="Reversed" property="og:title">`;
    expect(parseLinkMetadata(html, URL_).title).toBe("Reversed");
  });

  it("resolves a relative og:image against the page", () => {
    const html = `<meta property="og:image" content="/img/cover.png">`;
    expect(parseLinkMetadata(html, URL_).image).toBe("https://example.com/img/cover.png");
  });

  it("drops an image whose scheme isn't http(s)", () => {
    // This value ends up in an <img src>, so nothing else may reach it.
    const html = `<meta property="og:image" content="javascript:alert(1)">`;
    expect(parseLinkMetadata(html, URL_).image).toBeNull();
    const data = `<meta property="og:image" content="data:image/svg+xml,<svg onload=alert(1)>">`;
    expect(parseLinkMetadata(data, URL_).image).toBeNull();
  });

  it("decodes entities and collapses whitespace", () => {
    const html = `<title>Fish &amp; Chips\n   &#39;n&#39; peas</title>`;
    expect(parseLinkMetadata(html, URL_).title).toBe("Fish & Chips 'n' peas");
  });

  it("returns text, never markup", () => {
    // The card renders these as React text, but keep the parser honest too.
    const html = `<meta property="og:title" content="&lt;script&gt;alert(1)&lt;/script&gt;">`;
    expect(parseLinkMetadata(html, URL_).title).toBe("<script>alert(1)</script>");
  });

  it("truncates a runaway description", () => {
    const html = `<meta property="og:description" content="${"x".repeat(1000)}">`;
    const { description } = parseLinkMetadata(html, URL_);
    expect(description!.length).toBeLessThanOrEqual(301);
    expect(description!.endsWith("…")).toBe(true);
  });

  it("returns all-null for a page with nothing useful", () => {
    expect(parseLinkMetadata("<html><body>hi</body></html>", URL_)).toEqual({
      title: null,
      description: null,
      image: null,
      siteName: null,
    });
  });
});
