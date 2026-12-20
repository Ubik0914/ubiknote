import { describe, expect, it } from "vitest";

import { wordStopAfter, wordStopBefore } from "@/lib/markdown/word-motion";

/** Every stop a caret would make walking a line one word at a time. */
function walk(text: string, forward: boolean): number[] {
  const stops: number[] = [];
  let pos = forward ? 0 : text.length;
  for (let guard = 0; guard < 200; guard++) {
    const next = forward ? wordStopAfter(text, pos) : wordStopBefore(text, pos);
    if (next === null || next === pos) break;
    stops.push(next);
    pos = next;
  }
  return stops;
}

describe("wordStopAfter", () => {
  it("ends a Japanese sentence a word at a time", () => {
    // The whole point: CodeMirror's own grouping has no stop anywhere in here,
    // because every one of these characters is a word character to it.
    const text = "吾輩は猫である";
    expect(walk(text, true)).toEqual([2, 3, 4, 5, 7]);
    expect(text.slice(0, 2)).toBe("吾輩");
    expect(text.slice(5, 7)).toBe("ある");
  });

  it("stops at the end of each word, not at its start", () => {
    // Which is the side CodeMirror's group motion lands on, so the two agree
    // about where a press ends up in text they both have an opinion on.
    expect(wordStopAfter("hello world", 0)).toBe(5);
    expect(wordStopAfter("hello world", 5)).toBe(11);
  });

  it("reads a word already begun from where the caret is", () => {
    expect(wordStopAfter("吾輩は猫", 1)).toBe(2);
  });

  it("passes over spaces and punctuation to the next word", () => {
    // Not a stop of its own: a run of them is one press of CodeMirror's, and
    // taking the nearer of the two answers would cut that in three.
    expect(wordStopAfter("foo ... bar", 3)).toBe(11);
    expect(wordStopAfter("日本語、ですね", 3)).toBe(6);
  });

  it("has nothing to say past the last word", () => {
    expect(wordStopAfter("fin.", 3)).toBeNull();
    expect(wordStopAfter("fin.", 4)).toBeNull();
    expect(wordStopAfter("   ", 0)).toBeNull();
    expect(wordStopAfter("", 0)).toBeNull();
  });
});

describe("wordStopBefore", () => {
  it("walks the same sentence back by its starts", () => {
    expect(walk("吾輩は猫である", false)).toEqual([5, 4, 3, 2, 0]);
  });

  it("stops at the start of each word", () => {
    expect(wordStopBefore("hello world", 11)).toBe(6);
    expect(wordStopBefore("hello world", 6)).toBe(0);
  });

  it("reads a word already entered from where the caret is", () => {
    expect(wordStopBefore("吾輩は猫", 1)).toBe(0);
    expect(wordStopBefore("吾輩は猫", 3)).toBe(2);
  });

  it("has nothing to say before the first word", () => {
    expect(wordStopBefore("  hi", 2)).toBeNull();
    expect(wordStopBefore("", 0)).toBeNull();
  });
});

describe("what it adds to CodeMirror's own grouping", () => {
  // The rule is that this only ever moves a stop *nearer*; the caller takes
  // whichever of the two comes first. So a stop here that sits beyond one
  // CodeMirror already makes is simply never used, and English keeps the
  // motion it has: these are the cases where the two disagree.
  it("does not pull an apostrophe or a decimal point into one word", () => {
    // Intl.Segmenter reads "don't" and "3.14" as single words; CodeMirror
    // stops at the ' and the . , and the nearer answer wins, so it still does.
    expect(wordStopAfter("don't", 0)).toBe(5);
    expect(wordStopAfter("3.14", 0)).toBe(4);
  });

  it("finds the ends inside a run CodeMirror crosses whole", () => {
    expect(wordStopAfter("ノートは人間が読める", 0)).toBe(3);
    expect(wordStopAfter("ノートは人間が読める", 3)).toBe(4);
  });

  it("reads mixed Japanese and English", () => {
    const text = "これはtestです";
    expect(walk(text, true)).toEqual([2, 3, 7, 9]);
    expect(text.slice(3, 7)).toBe("test");
  });
});
