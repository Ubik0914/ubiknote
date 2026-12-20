import { SearchQuery } from "@codemirror/search";
import { EditorSelection, EditorState } from "@codemirror/state";
import { describe, expect, it } from "vitest";

import { matchPosition, MAX_COUNTED } from "@/lib/markdown/find-panel";

function state(doc: string, from = 0, to = from) {
  return EditorState.create({ doc, selection: EditorSelection.single(from, to) });
}

describe("matchPosition", () => {
  const doc = "apple Apple apple";

  it("counts every match and finds none selected", () => {
    expect(matchPosition(state(doc), new SearchQuery({ search: "apple" }))).toEqual({
      index: 0,
      total: 3,
      capped: false,
    });
  });

  it("knows which match the selection is on", () => {
    expect(matchPosition(state(doc, 6, 11), new SearchQuery({ search: "apple" })).index).toBe(2);
  });

  it("follows match case", () => {
    expect(
      matchPosition(state(doc), new SearchQuery({ search: "apple", caseSensitive: true })).total,
    ).toBe(2);
  });

  it("follows whole word", () => {
    expect(
      matchPosition(state("pineapple apple"), new SearchQuery({ search: "apple", wholeWord: true }))
        .total,
    ).toBe(1);
  });

  it("says nothing for an empty or invalid query", () => {
    expect(matchPosition(state(doc), new SearchQuery({ search: "" })).total).toBe(0);
    expect(matchPosition(state(doc), new SearchQuery({ search: "(", regexp: true })).total).toBe(0);
  });

  it("stops counting at the cap", () => {
    const many = "a ".repeat(MAX_COUNTED + 50);
    expect(matchPosition(state(many), new SearchQuery({ search: "a" }))).toMatchObject({
      total: MAX_COUNTED,
      capped: true,
    });
  });
});
