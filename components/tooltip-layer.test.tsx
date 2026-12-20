// @vitest-environment jsdom
import { describe, expect, it } from "vitest";

import { tooltipText } from "@/components/tooltip-layer";

// What the tooltip says is the name the button already has; it says nothing
// when the button's own text already says it.

function el(html: string): Element {
  const host = document.createElement("div");
  host.innerHTML = html;
  document.body.append(host);
  return host.firstElementChild!;
}

describe("tooltipText", () => {
  it("names an icon-only button from aria-label or title", () => {
    expect(tooltipText(el('<button aria-label="Home"><svg></svg></button>'))).toBe("Home");
    expect(tooltipText(el('<button title="Search — ⌘K" aria-label="Search"><svg></svg></button>'))).toBe("Search — ⌘K");
  });

  it("prefers data-tooltip, and reads a title held back while showing", () => {
    expect(tooltipText(el('<button data-tooltip="Pin note" aria-label="Pin">x</button>'))).toBe("Pin note");
    expect(tooltipText(el('<button data-wsd-title="Close"><svg></svg></button>'))).toBe("Close");
  });

  it("says nothing when the visible text already says it", () => {
    expect(tooltipText(el('<button aria-label="Save">Save</button>'))).toBeNull();
    expect(tooltipText(el('<button title="save">  Save  </button>'))).toBeNull();
    expect(tooltipText(el("<button>Done</button>"))).toBeNull();
  });

  it("still shows a name that adds to the text", () => {
    expect(tooltipText(el('<button title="Save — ⌘S">Save</button>'))).toBe("Save — ⌘S");
  });

  it("follows aria-labelledby", () => {
    el('<span id="row-title">Read after save</span>');
    expect(tooltipText(el('<button role="switch" aria-labelledby="row-title"></button>'))).toBe("Read after save");
  });

  it("can be turned off per element", () => {
    expect(tooltipText(el('<button aria-label="X" data-no-tooltip><svg></svg></button>'))).toBeNull();
  });
});
