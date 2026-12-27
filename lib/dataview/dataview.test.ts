import { describe, expect, it } from "vitest";

import { runQuery } from "@/lib/dataview/engine";
import { pagesFor, parsePage } from "@/lib/dataview/metadata";
import { DataviewError, parseQuery } from "@/lib/dataview/query";

const notes = [
  {
    path: "Projects/AXISnote.md",
    content: `---
title: AXISnote
type: project
status: active
priority: 1
created: 2026-12-01
tags:
  - development
  - personal
---
Body with [owner:: Ubik] and #inline-tag
reviewer:: Mika

- [ ] ship dataview
- [x] write parser
`,
  },
  {
    path: "Projects/Garden.md",
    content: `---
title: Garden
status: paused
priority: 3
created: 2026-10-05
---
- [ ] buy seeds
`,
  },
  {
    path: "Projects/Archive/Old.md",
    content: `---
title: Old
status: active
priority: 2
created: 2025-01-01
tags: [archive]
---
`,
  },
  {
    path: "Books/Dune.md",
    content: `---
title: Dune
status: reading
rating: 5
---
`,
  },
  {
    path: "Books/Broken.md",
    content: `---
title: [unclosed
status: reading
---
Still a page.
`,
  },
];

const pages = pagesFor("test", notes);
const run = (q: string, now = Date.UTC(2026, 11, 6)) => runQuery(parseQuery(q), pages, { now });
const names = (q: string) =>
  run(q).groups.flatMap((g) => g.rows.map((r) => r.page.file.name as string));

describe("metadata", () => {
  it("reads frontmatter with types, inline fields, tags and tasks", () => {
    const p = pages.find((x) => x.path === "Projects/AXISnote.md")!;
    expect(p.fields.priority).toBe(1);
    expect(p.fields.created).toMatchObject({ kind: "date", text: "2026-12-01" });
    expect(p.fields.tags).toEqual(["development", "personal"]);
    expect(p.fields.owner).toBe("Ubik");
    expect(p.fields.reviewer).toBe("Mika");
    expect(p.file.tags).toEqual(expect.arrayContaining(["#development", "#personal", "#inline-tag"]));
    expect(p.tasks.map((t) => [t.text, t.completed])).toEqual([
      ["ship dataview", false],
      ["write parser", true],
    ]);
  });

  it("survives unreadable frontmatter", () => {
    const p = pages.find((x) => x.path === "Books/Broken.md")!;
    expect(p.frontmatterError).toBeTruthy();
    expect(p.fields).toEqual({});
    expect(p.file.name).toBe("Broken");
  });

  it.each(["", "  ", "# only a comment"])("reads a frontmatter block with nothing in it as no fields (%j)", (block) => {
    const p = parsePage("a.md", `---\n${block}\n---\n- [ ] real\n`);
    expect(p.frontmatterError).toBeUndefined();
    expect(p.fields).toEqual({});
    expect(p.tasks.map((t) => t.text)).toEqual(["real"]);
  });

  it("keeps tasks inside code fences out", () => {
    const p = parsePage("a.md", "```\n- [ ] not a task\n```\n- [ ] real\n");
    expect(p.tasks.map((t) => t.text)).toEqual(["real"]);
  });

  it("reuses unchanged pages and drops deleted ones", () => {
    const a = pagesFor("w", [{ path: "a.md", content: "x" }, { path: "b.md", content: "y" }]);
    const b = pagesFor("w", [{ path: "a.md", content: "x" }]);
    expect(b[0]).toBe(a[0]);
    const c = pagesFor("w", [{ path: "a.md", content: "x" }, { path: "b.md", content: "y" }]);
    expect(c[1]).not.toBe(a[1]);
  });
});

describe("queries", () => {
  it("FROM a folder includes its subfolders", () => {
    // No SORT: in path order.
    expect(names('LIST FROM "Projects"')).toEqual(["Old", "AXISnote", "Garden"]);
  });

  it("FROM with tags and negation", () => {
    expect(names('LIST FROM "Projects" AND -#archive')).toEqual(["AXISnote", "Garden"]);
    expect(names("LIST FROM #development")).toEqual(["AXISnote"]);
  });

  it("WHERE filters, SORT orders, LIMIT cuts", () => {
    expect(names('LIST FROM "Projects" WHERE status = "active" SORT priority ASC')).toEqual(["AXISnote", "Old"]);
    expect(names('LIST FROM "Projects" SORT priority DESC LIMIT 2')).toEqual(["Garden", "Old"]);
  });

  it("TABLE evaluates its columns with labels", () => {
    const r = run('TABLE title, status AS "State", priority FROM "Projects" WHERE status = "active" SORT priority');
    expect(r.columns).toEqual(["title", "State", "priority"]);
    expect(r.groups[0].rows.map((x) => x.cells)).toEqual([
      ["AXISnote", "active", 1],
      ["Old", "active", 2],
    ]);
  });

  it("compares dates, numbers, booleans and uses functions", () => {
    expect(names('LIST FROM "Projects" WHERE created >= date(2026-01-01)')).toEqual(["AXISnote", "Garden"]);
    expect(names('LIST FROM "Projects" WHERE created < date(today)')).toEqual(["Old", "AXISnote", "Garden"]);
    expect(names('LIST WHERE contains(tags, "personal")')).toEqual(["AXISnote"]);
    expect(names('LIST WHERE tags contains "personal" OR rating > 4')).toEqual(["Dune", "AXISnote"]);
    expect(names('LIST WHERE NOT (status = "active") AND priority != null')).toEqual(["Garden"]);
  });

  it("GROUP BY makes groups", () => {
    const r = run('TABLE title FROM "Projects" GROUP BY status');
    expect(r.grouped).toBe(true);
    expect(r.groups.map((g) => [g.key, g.rows.length])).toEqual([
      ["active", 2],
      ["paused", 1],
    ]);
  });

  it("TASK lists tasks, filtered by completion", () => {
    const r = run('TASK FROM "Projects" WHERE !completed');
    expect(r.groups[0].rows.map((x) => x.task?.text)).toEqual(["ship dataview", "buy seeds"]);
  });
});

describe("errors", () => {
  const bad = [
    "",
    "SELECT * FROM x",
    'TABLE title FROM Projects',
    'LIST WHERE status = "unclosed',
    "LIST WHERE (status = 1",
    "LIST WHERE evil(1)",
    "LIST LIMIT many",
    "LIST WHERE status ==",
    "TABLE a, FROM \"x\"",
  ];
  it.each(bad)("rejects %j with a DataviewError", (q) => {
    expect(() => parseQuery(q)).toThrow(DataviewError);
  });

  it("says where the error is", () => {
    try {
      parseQuery('LIST\nWHERE status = "x" AND evil(1)');
    } catch (e) {
      expect(e).toBeInstanceOf(DataviewError);
      expect((e as DataviewError).line).toBe(2);
      expect((e as DataviewError).message).toContain("evil");
    }
  });
});
