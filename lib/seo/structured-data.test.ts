import { afterEach, beforeEach, describe, expect, it } from "vitest";

import {
  breadcrumbJsonLd,
  docArticleJsonLd,
  softwareApplicationJsonLd,
  websiteJsonLd,
} from "@/lib/seo/structured-data";

const SITE = "https://axisnote.example";
let saved: string | undefined;

beforeEach(() => {
  saved = process.env.NEXT_PUBLIC_SITE_URL;
  process.env.NEXT_PUBLIC_SITE_URL = SITE;
});

afterEach(() => {
  if (saved === undefined) delete process.env.NEXT_PUBLIC_SITE_URL;
  else process.env.NEXT_PUBLIC_SITE_URL = saved;
});

describe("websiteJsonLd / softwareApplicationJsonLd", () => {
  it("declares the schema.org context, without which the graph is ignored", () => {
    expect(websiteJsonLd()["@context"]).toBe("https://schema.org");
    expect(softwareApplicationJsonLd()["@context"]).toBe("https://schema.org");
  });

  it("gives each node a stable @id the page-level nodes can point at", () => {
    expect(websiteJsonLd()["@id"]).toBe(`${SITE}#website`);
    expect(softwareApplicationJsonLd()["@id"]).toBe(`${SITE}#app`);
  });
});

describe("docArticleJsonLd", () => {
  const doc = {
    slug: "faq",
    title: "よくある質問",
    description: "UbikNote についてよく聞かれること。",
  };

  it("describes a docs page as a TechArticle at an absolute URL", () => {
    const node = docArticleJsonLd(doc);
    expect(node["@type"]).toBe("TechArticle");
    expect(node.url).toBe(`${SITE}/docs/faq`);
    expect(node.headline).toBe("よくある質問");
  });

  it("links back to the site and app nodes by @id", () => {
    const node = docArticleJsonLd(doc);
    expect(node.isPartOf).toEqual({ "@id": `${SITE}#website` });
    expect(node.about).toEqual({ "@id": `${SITE}#app` });
  });

  it("omits description entirely rather than emitting an empty one", () => {
    expect(docArticleJsonLd({ ...doc, description: "" })).not.toHaveProperty(
      "description",
    );
  });
});

describe("breadcrumbJsonLd", () => {
  // Built inside each test, not in the describe body: that runs before
  // `beforeEach` sets the site URL, so a shared const would be numbered
  // against localhost.
  const build = () =>
    breadcrumbJsonLd([
      { name: "Docs", path: "/docs" },
      { name: "よくある質問", path: "/docs/faq" },
    ]).itemListElement as Array<Record<string, unknown>>;

  it("prepends the site root so every trail starts the same way", () => {
    const items = build();
    expect(items[0]).toMatchObject({ name: "UbikNote", item: `${SITE}/` });
    expect(items).toHaveLength(3);
  });

  it("numbers positions from 1, which is what consumers reject otherwise", () => {
    expect(build().map((i) => i.position)).toEqual([1, 2, 3]);
  });

  it("makes every item an absolute URL", () => {
    for (const item of build()) {
      expect(String(item.item).startsWith(`${SITE}/`)).toBe(true);
    }
  });
});
