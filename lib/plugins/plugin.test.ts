import { readFileSync } from "node:fs";
import { join } from "node:path";

import { JSDOM } from "jsdom";
import { describe, expect, it } from "vitest";

import {
  PLUGIN_DIR,
  buildPluginHtml,
  parsePluginManifest,
  pluginFingerprint,
  pluginIdsFromPaths,
  type PluginCall,
} from "@/lib/plugins/plugin";

const SAMPLE = join(__dirname, "..", "..", "examples", "plugins", "simple-chart");
const sampleMain = readFileSync(join(SAMPLE, "main.js"), "utf8");
const sampleManifest = readFileSync(join(SAMPLE, "manifest.json"), "utf8");

/** Runs a plugin call the way a frame would, and hands back its root. */
function run(main: string, call: PluginCall, dark = false): HTMLElement {
  const dom = new JSDOM(
    `<!doctype html><html${dark ? ' class="dark"' : ""}><body>${buildPluginHtml(main, call)}</body></html>`,
    { runScripts: "dangerously" },
  );
  return dom.window.document.getElementById("axisnote-root") as unknown as HTMLElement;
}

describe("pluginIdsFromPaths", () => {
  it("finds folders that have both a manifest and a script", () => {
    expect(
      pluginIdsFromPaths([
        `${PLUGIN_DIR}/b/manifest.json`,
        `${PLUGIN_DIR}/b/main.js`,
        `${PLUGIN_DIR}/a/manifest.json`,
        `${PLUGIN_DIR}/a/main.js`,
        `${PLUGIN_DIR}/only-manifest/manifest.json`,
        `${PLUGIN_DIR}/x/nested/main.js`,
        `${PLUGIN_DIR}/x/nested/manifest.json`,
        `${PLUGIN_DIR}/bad id/main.js`,
        `${PLUGIN_DIR}/bad id/manifest.json`,
        "Notes/a.md",
      ]),
    ).toEqual(["a", "b"]);
  });
});

describe("parsePluginManifest", () => {
  it("reads the sample", () => {
    const r = parsePluginManifest(sampleManifest, "simple-chart");
    expect(r.ok && r.manifest).toMatchObject({
      id: "simple-chart",
      name: "Simple Chart",
      codeBlocks: ["bars"],
      commands: [{ id: "note-stats", title: "ノートの統計を表示" }],
    });
  });

  it("rejects what it could not match reliably", () => {
    expect(parsePluginManifest("{", "a").ok).toBe(false);
    expect(parsePluginManifest("[]", "a").ok).toBe(false);
    expect(parsePluginManifest(`{"codeBlocks":["Bad Name"]}`, "a").ok).toBe(false);
    expect(parsePluginManifest(`{"codeBlocks":["mermaid"]}`, "a", new Set(["mermaid"]))).toEqual({
      ok: false,
      error: '"mermaid" is drawn by the app itself',
    });
    expect(parsePluginManifest(`{"commands":[{"id":"x"}]}`, "a").ok).toBe(false);
    expect(parsePluginManifest(`{"name":"Nothing"}`, "a").ok).toBe(false);
  });

  it("falls back to the folder name", () => {
    const r = parsePluginManifest(`{"codeBlocks":["x"]}`, "folder");
    expect(r.ok && r.manifest.name).toBe("folder");
  });
});

describe("pluginFingerprint", () => {
  it("changes with either file", async () => {
    const a = await pluginFingerprint("m", "s");
    expect(a).toMatch(/^[0-9a-f]{64}$/);
    expect(await pluginFingerprint("m", "s")).toBe(a);
    expect(await pluginFingerprint("m", "s2")).not.toBe(a);
    expect(await pluginFingerprint("m2", "s")).not.toBe(a);
  });
});

describe("buildPluginHtml", () => {
  it("runs the sample's code block", () => {
    const root = run(sampleMain, { kind: "codeBlock", lang: "bars", source: "Apples: 12\nPears: 6" });
    expect(root.textContent).toContain("Apples");
    expect(root.textContent).toContain("12");
    expect(root.querySelector(".axisnote-error")).toBeNull();
  });

  it("runs the sample's command against the note it is given", () => {
    const root = run(sampleMain, {
      kind: "command",
      id: "note-stats",
      note: { path: "a.md", text: "# T\n- [x] a\n- [ ] b\n[[Other]]" },
    });
    expect(root.textContent).toContain("a.md");
    expect(root.textContent).toContain("1 / 2");
  });

  it("reports a plugin's own errors in the frame", () => {
    expect(run("throw new Error('boom')", { kind: "codeBlock", lang: "x", source: "" }).textContent).toContain(
      "boom",
    );
    expect(
      run("axisnote.registerCodeBlock('x', function () { throw new Error('in render'); })", {
        kind: "codeBlock",
        lang: "x",
        source: "",
      }).textContent,
    ).toContain("in render");
    expect(run("", { kind: "command", id: "missing", note: null }).textContent).toContain('"missing"');
  });

  it("cannot be closed early by what it is given", () => {
    const root = run(
      "axisnote.registerCodeBlock('x', function (s, root) { root.textContent = s + ' / ' + '</script>'.length; })",
      { kind: "codeBlock", lang: "x", source: "</script><script>document.body.dataset.pwned='1'</script>" },
    );
    expect(root.textContent).toBe("</script><script>document.body.dataset.pwned='1'</script> / 9");
    expect(root.ownerDocument.body.dataset.pwned).toBeUndefined();
  });
});
