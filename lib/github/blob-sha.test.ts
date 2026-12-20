import { describe, expect, it } from "vitest";

import { gitBlobSha } from "@/lib/github/blob-sha";

describe("gitBlobSha", () => {
  it("matches git's own hash of an empty blob", () => {
    // The one SHA every git repository has memorised.
    expect(gitBlobSha("")).toBe("e69de29bb2d1d6434b8b29ae775ad8c2e48c5391");
  });

  it("matches git hash-object for ordinary content", () => {
    // `printf 'hello\n' | git hash-object --stdin`
    expect(gitBlobSha("hello\n")).toBe("ce013625030ba8dba906f756967f9e9ca394464a");
  });

  it("counts bytes, not characters", () => {
    // Multi-byte text would hash wrong if the length came from String.length.
    expect(gitBlobSha("猫\n")).toBe(gitBlobSha(Buffer.from("猫\n").toString("utf-8")));
    expect(gitBlobSha("猫")).not.toBe(gitBlobSha("ab"));
  });
});
