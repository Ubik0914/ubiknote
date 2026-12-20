import { describe, expect, it } from "vitest";

import { linkTargetProps, opensInNewTab } from "@/lib/markdown/link-target";

describe("opensInNewTab", () => {
  it("sends the open web to a new tab", () => {
    expect(opensInNewTab("https://example.com/article")).toBe(true);
    expect(opensInNewTab("http://example.com")).toBe(true);
    // Protocol-relative is the web too.
    expect(opensInNewTab("//example.com/x")).toBe(true);
    // Somebody's note is not going to be careful about case or padding.
    expect(opensInNewTab("HTTPS://EXAMPLE.COM")).toBe(true);
    expect(opensInNewTab("  https://example.com  ")).toBe(true);
  });

  it("keeps the app's own navigation in place", () => {
    expect(opensInNewTab("/workspace/note/me/notes/Index.md")).toBe(false);
    expect(opensInNewTab("/docs/faq")).toBe(false);
    expect(opensInNewTab("./sibling.md")).toBe(false);
    expect(opensInNewTab("../up/one.md")).toBe(false);
    expect(opensInNewTab("relative/path.md")).toBe(false);
  });

  it("keeps an in-page anchor in place", () => {
    // A heading link that opened a second copy of the note would be absurd.
    expect(opensInNewTab("#a-heading")).toBe(false);
  });

  it("keeps handoff schemes in place, so no empty tab is left behind", () => {
    expect(opensInNewTab("mailto:someone@example.com")).toBe(false);
    expect(opensInNewTab("tel:+81312345678")).toBe(false);
    expect(opensInNewTab("sms:+81312345678")).toBe(false);
    // The sanitiser lets these through, so they reach this function for real.
    expect(opensInNewTab("irc://irc.example.org/#room")).toBe(false);
    expect(opensInNewTab("xmpp:someone@example.com")).toBe(false);
  });

  it("refuses anything it does not recognise", () => {
    // The sanitiser strips these long before here; a new window is not a
    // thing to hand out on the way past regardless.
    expect(opensInNewTab("javascript:alert(1)")).toBe(false);
    expect(opensInNewTab("data:text/html,<b>x</b>")).toBe(false);
    expect(opensInNewTab("file:///etc/passwd")).toBe(false);
    expect(opensInNewTab("")).toBe(false);
    expect(opensInNewTab("   ")).toBe(false);
    expect(opensInNewTab(undefined)).toBe(false);
    expect(opensInNewTab(null)).toBe(false);
  });
});

describe("linkTargetProps", () => {
  it("carries the full set of protections on an outbound link", () => {
    expect(linkTargetProps("https://example.com")).toEqual({
      target: "_blank",
      rel: "noopener noreferrer nofollow",
    });
  });

  it("adds nothing to a link that stays in the app", () => {
    expect(linkTargetProps("/docs/faq")).toEqual({});
    expect(linkTargetProps("#heading")).toEqual({});
  });
});
