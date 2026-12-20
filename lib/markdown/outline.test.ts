import { describe, expect, it } from "vitest";

import { buildOutline } from "@/lib/markdown/outline";

describe("buildOutline line numbers", () => {
  it("reports the 1-based source line of each heading", () => {
    const md = ["intro", "", "# One", "body", "", "## Two", "more"].join("\n");
    expect(buildOutline(md).map((i) => [i.text, i.line])).toEqual([
      ["One", 3],
      ["Two", 6],
    ]);
  });

  it("counts the lines a fenced block occupies without indexing into it", () => {
    // A `# comment` inside a fence is not a heading, but it still takes a line
    // — so the heading after it has to land on the right one.
    const md = ["```sh", "# not a heading", "```", "", "# Real"].join("\n");
    const items = buildOutline(md);
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ text: "Real", line: 5 });
  });

  it("starts at line 1 for a note that opens with its title", () => {
    expect(buildOutline("# Title\n\ntext")[0].line).toBe(1);
  });
});
