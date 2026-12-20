import { describe, expect, it } from "vitest";

import { startsOnControl } from "@/components/sheet-gesture-guard";

function within(html: string, selector: string): Element {
  document.body.innerHTML = html;
  return document.querySelector(selector)!;
}

describe("startsOnControl", () => {
  it("claims a touch on a slider, a field, a select or a switch", () => {
    expect(startsOnControl(within('<input type="range" id="t">', "#t"))).toBe(true);
    expect(startsOnControl(within('<textarea id="t"></textarea>', "#t"))).toBe(true);
    expect(startsOnControl(within('<select id="t"></select>', "#t"))).toBe(true);
    expect(startsOnControl(within('<button role="switch"><span id="t"></span></button>', "#t"))).toBe(true);
  });

  it("claims a touch inside a segmented control or a marked custom control", () => {
    expect(startsOnControl(within('<div role="radiogroup"><button id="t"></button></div>', "#t"))).toBe(true);
    expect(startsOnControl(within('<div data-no-sheet-drag><span id="t"></span></div>', "#t"))).toBe(true);
  });

  it("leaves a touch on the sheet's own text and rows to the sheet", () => {
    expect(startsOnControl(within('<div><h2 id="t">Settings</h2></div>', "#t"))).toBe(false);
    expect(startsOnControl(within('<button id="t">Editing &amp; saving</button>', "#t"))).toBe(false);
    expect(startsOnControl(null)).toBe(false);
  });
});
