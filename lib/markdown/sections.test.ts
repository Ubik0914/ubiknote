import type { Root } from "hast";
import { describe, expect, it } from "vitest";

import { buildOutline } from "@/lib/markdown/outline";
import { assignHeadingIds } from "@/lib/markdown/rehype-heading-ids";
import { createSlugger, fragmentCandidates, slugify } from "@/lib/markdown/slug";
import { transformWikiSyntax } from "@/lib/markdown/transform";
import { docHeadings } from "@/lib/docs/toc";
import { LOCAL_BRANCH, LOCAL_OWNER, LOCAL_REPO } from "@/lib/workspace/workspace-ref";

// Linking to a section: every heading has an id a link can name, `#見出し`
// and `[[#見出し]]` reach it, and the outline, the rendered ids and the docs'
// table of contents all agree on what each heading is called.

describe("slugify", () => {
  it("keeps Japanese, which an ASCII-only slug turned into nothing", () => {
    expect(slugify("見出し")).toBe("見出し");
    expect(slugify("ステップ 2: 設定")).toBe("ステップ-2-設定");
  });

  it("slugs English exactly as before", () => {
    expect(slugify("Install Guide!")).toBe("install-guide");
    expect(slugify("  snake_case & more ")).toBe("snake_case-more");
  });
});

describe("createSlugger", () => {
  it("numbers a repeated heading the way GitHub does", () => {
    const slug = createSlugger();
    expect([slug("メモ"), slug("メモ"), slug("メモ")]).toEqual(["メモ", "メモ-1", "メモ-2"]);
  });

  it("names a heading with nothing sluggable in it", () => {
    expect(createSlugger()("!!!")).toBe("section");
  });
});

describe("fragmentCandidates", () => {
  it("reads a fragment however a person wrote it", () => {
    expect(fragmentCandidates("#Install Guide")).toEqual(["Install Guide", "install-guide"]);
    expect(fragmentCandidates(`#${encodeURIComponent("見出し")}`)).toEqual([
      encodeURIComponent("見出し"),
      "見出し",
    ]);
  });

  it("survives a stray percent sign", () => {
    expect(fragmentCandidates("#100%")).toEqual(["100%", "100"]);
  });
});

describe("assignHeadingIds", () => {
  const h = (tag: string, text: string, id?: string) => ({
    type: "element" as const,
    tagName: tag,
    properties: id ? { id } : {},
    children: [{ type: "text" as const, value: text }],
  });

  it("gives every heading an id, numbering repeats, and leaves one it already had", () => {
    const tree: Root = {
      type: "root",
      children: [h("h2", "メモ"), h("p", "body"), h("h3", "メモ"), h("h2", "Own", "user-content-own")],
    };
    assignHeadingIds(tree);
    const ids = tree.children.map((n) => (n.type === "element" ? n.properties.id : undefined));
    expect(ids).toEqual(["メモ", undefined, "メモ-1", "user-content-own"]);
  });
});

describe("outline and docs table of contents", () => {
  const md = "# Title\n\n## メモ\n\n### メモ\n\n```\n## not a heading\n```\n\n## 次\n";

  it("number repeats the way the rendered ids do", () => {
    expect(buildOutline(md).map((i) => i.slug)).toEqual(["title", "メモ", "メモ-1", "次"]);
  });

  it("count every level, so a listed h2 is numbered as the page numbers it", () => {
    expect(docHeadings(md).map((e) => e.slug)).toEqual(["メモ", "メモ-1", "次"]);
  });
});

describe("transformWikiSyntax — sections", () => {
  const ctx = {
    owner: LOCAL_OWNER,
    repo: LOCAL_REPO,
    ref: LOCAL_BRANCH,
    allPaths: ["Welcome.md", "Guide.md"],
  };

  it("links a section of this note", () => {
    expect(transformWikiSyntax("[[#はじめに]]", ctx)).toBe(
      `[はじめに](#${encodeURIComponent("はじめに")})`,
    );
  });

  it("links a section of another note, shown as Note > Heading", () => {
    expect(transformWikiSyntax("[[Guide#Install Guide]]", ctx)).toBe(
      "[Guide > Install Guide](/local/note/Guide.md#install-guide)",
    );
  });

  it("keeps an alias", () => {
    expect(transformWikiSyntax("[[#はじめに|最初へ]]", ctx)).toBe(
      `[最初へ](#${encodeURIComponent("はじめに")})`,
    );
  });

  it("degrades to text when the note does not exist", () => {
    expect(transformWikiSyntax("[[Missing#Part]]", ctx)).toBe("Missing > Part");
  });
});
