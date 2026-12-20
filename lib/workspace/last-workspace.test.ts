import { describe, expect, it } from "vitest";

import { parseLastBackend } from "@/lib/workspace/last-workspace";

describe("parseLastBackend", () => {
  it("accepts the two sides it knows", () => {
    expect(parseLastBackend("local")).toBe("local");
    expect(parseLastBackend("github")).toBe("github");
  });

  it("treats anything else as nothing saved", () => {
    // "/" falls through to the docs on null, which is the right answer for a
    // first-time visitor and for a cookie somebody hand-edited alike.
    expect(parseLastBackend(undefined)).toBeNull();
    expect(parseLastBackend(null)).toBeNull();
    expect(parseLastBackend("")).toBeNull();
    expect(parseLastBackend("gh")).toBeNull();
    expect(parseLastBackend("Local")).toBeNull();
    expect(parseLastBackend("local; Domain=evil.example")).toBeNull();
  });
});
