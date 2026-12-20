// Workspace plugins (#873): small scripts a workspace keeps in its own config
// folder that draw code blocks and add commands to the palette.
//
//   .workspace-md/plugins/<id>/manifest.json   what the plugin offers
//   .workspace-md/plugins/<id>/main.js         the script
//
// A plugin never runs in this page. Every block it draws and every command it
// runs is a frame of its own — the same opaque-origin sandbox a ```sandbox
// block gets (lib/markdown/html-sandbox.ts) — with a content security policy
// that allows no network at all. A plugin can draw; it cannot read the session,
// the token, other notes, or send what it was shown anywhere. Writing to the
// workspace is not part of the API.
//
// It also does not run until someone enables it on this device, and enabling
// it pins the exact files: a later commit that changes them turns it back off
// until it is enabled again (lib/plugins/plugin-consent.ts).
//
// This file is the part with no DOM: finding plugins in a file list, reading
// their manifests, and writing the document a frame is given.

import { WORKSPACE_CONFIG_DIR } from "@/lib/workspace/config-dir";

export const PLUGIN_DIR = `${WORKSPACE_CONFIG_DIR}/plugins`;
export const PLUGIN_API_VERSION = 1;

const ID_RE = /^[a-z0-9][a-z0-9_-]{0,63}$/i;
const LANG_RE = /^[a-z][a-z0-9-]{0,31}$/;
const COMMAND_ID_RE = /^[a-z0-9][a-z0-9_-]{0,63}$/i;
const MAX_ITEMS = 20;
const MAX_MAIN_BYTES = 256 * 1024;

export type PluginCommand = { id: string; title: string };

export type PluginManifest = {
  id: string;
  name: string;
  version: string;
  description: string;
  /** Fence languages it draws (```<lang>). */
  codeBlocks: string[];
  commands: PluginCommand[];
};

export function pluginPaths(id: string): { manifest: string; main: string } {
  return { manifest: `${PLUGIN_DIR}/${id}/manifest.json`, main: `${PLUGIN_DIR}/${id}/main.js` };
}

/** The plugins in a workspace: every `<id>/` with both a manifest and a script. */
export function pluginIdsFromPaths(paths: Iterable<string>): string[] {
  const prefix = `${PLUGIN_DIR}/`;
  const manifests = new Set<string>();
  const mains = new Set<string>();
  for (const path of paths) {
    if (!path.startsWith(prefix)) continue;
    const rest = path.slice(prefix.length).split("/");
    if (rest.length !== 2 || !ID_RE.test(rest[0])) continue;
    if (rest[1] === "manifest.json") manifests.add(rest[0]);
    else if (rest[1] === "main.js") mains.add(rest[0]);
  }
  return [...manifests].filter((id) => mains.has(id)).sort((a, b) => a.localeCompare(b));
}

export type ManifestResult = { ok: true; manifest: PluginManifest } | { ok: false; error: string };

/**
 * Reads a manifest. Strict about the shape of what it offers — a fence name
 * or command id that could not be matched reliably is an error rather than
 * something quietly dropped — and lenient about prose.
 */
export function parsePluginManifest(
  text: string,
  id: string,
  /** Fence languages the app draws itself, which a plugin may not take. */
  reservedLangs: ReadonlySet<string> = new Set(),
): ManifestResult {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return { ok: false, error: "manifest.json is not valid JSON" };
  }
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    return { ok: false, error: "manifest.json must be an object" };
  }
  const m = raw as Record<string, unknown>;
  const str = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");
  const name = str(m.name, 80) || id;

  const codeBlocks: string[] = [];
  if (m.codeBlocks !== undefined) {
    if (!Array.isArray(m.codeBlocks)) return { ok: false, error: "codeBlocks must be a list" };
    for (const lang of m.codeBlocks) {
      if (typeof lang !== "string" || !LANG_RE.test(lang)) {
        return { ok: false, error: `"${String(lang)}" is not a valid code block name (a-z, 0-9, -)` };
      }
      if (reservedLangs.has(lang)) {
        return { ok: false, error: `"${lang}" is drawn by the app itself` };
      }
      if (!codeBlocks.includes(lang)) codeBlocks.push(lang);
    }
  }

  const commands: PluginCommand[] = [];
  if (m.commands !== undefined) {
    if (!Array.isArray(m.commands)) return { ok: false, error: "commands must be a list" };
    for (const c of m.commands) {
      const cid = typeof c === "object" && c !== null ? (c as Record<string, unknown>).id : undefined;
      const title = typeof c === "object" && c !== null ? str((c as Record<string, unknown>).title, 80) : "";
      if (typeof cid !== "string" || !COMMAND_ID_RE.test(cid)) {
        return { ok: false, error: `command id "${String(cid)}" is not valid (a-z, 0-9, -, _)` };
      }
      if (!title) return { ok: false, error: `command "${cid}" needs a title` };
      if (!commands.some((x) => x.id === cid)) commands.push({ id: cid, title });
    }
  }

  if (codeBlocks.length > MAX_ITEMS || commands.length > MAX_ITEMS) {
    return { ok: false, error: `at most ${MAX_ITEMS} code blocks and ${MAX_ITEMS} commands` };
  }
  if (codeBlocks.length === 0 && commands.length === 0) {
    return { ok: false, error: "the manifest offers no codeBlocks and no commands" };
  }
  return {
    ok: true,
    manifest: {
      id,
      name,
      version: str(m.version, 32),
      description: str(m.description, 300),
      codeBlocks,
      commands,
    },
  };
}

/** Whether a script is small enough to load. */
export function pluginScriptTooLarge(main: string): boolean {
  return new TextEncoder().encode(main).length > MAX_MAIN_BYTES;
}

/**
 * What a plugin's files are, as one string: enabling a plugin records this,
 * and a plugin whose files no longer match is not run.
 */
export async function pluginFingerprint(manifestText: string, main: string): Promise<string> {
  const bytes = new TextEncoder().encode(`${manifestText}\u0000${main}`);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

// ─── The frame ──────────────────────────────────────────────────────────────

/**
 * The frame's content security policy. Inline script and style only — the
 * plugin's script is written into the document, so nothing is fetched — and
 * images only from data: and blob: URLs. No `connect-src`, no form action, no
 * frames: a plugin shown a note's text has no way to send it anywhere.
 */
export const PLUGIN_CSP =
  "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; " +
  "img-src data: blob:; font-src data:; media-src data: blob:; form-action 'none'; base-uri 'none'";

export type PluginCall =
  | { kind: "codeBlock"; lang: string; source: string }
  | { kind: "command"; id: string; note: { path: string; text: string } | null };

/** JSON safe to sit inside a `<script>`: nothing in it can close the element. */
function scriptJson(value: unknown): string {
  return JSON.stringify(value)
    .replace(/</g, "\\u003c")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
}

/**
 * A script's text, kept from closing the `<script>` it is written into.
 * `<\/` means `</` everywhere it can legally appear in a script — in a
 * string, a template or a regular expression — so the rewrite changes nothing
 * the script does.
 */
function scriptText(code: string): string {
  return code.replace(/<\/(script)/gi, "<\\/$1");
}

/** The API a plugin sees as `axisnote`. */
const RUNTIME = `
(function () {
  var blocks = Object.create(null);
  var commands = Object.create(null);
  var root = document.getElementById("axisnote-root");
  function fail(message) {
    var p = document.createElement("pre");
    p.className = "axisnote-error";
    p.textContent = "Plugin error: " + message;
    root.appendChild(p);
  }
  addEventListener("error", function (e) { fail(e.message || String(e.error)); });
  addEventListener("unhandledrejection", function (e) {
    fail(e.reason && e.reason.message ? e.reason.message : String(e.reason));
  });
  function register(table, kind) {
    return function (name, fn) {
      if (typeof fn !== "function") throw new TypeError(kind + " handler must be a function");
      table[String(name)] = fn;
    };
  }
  window.axisnote = Object.freeze({
    apiVersion: ${PLUGIN_API_VERSION},
    registerCodeBlock: register(blocks, "registerCodeBlock"),
    registerCommand: register(commands, "registerCommand"),
  });
  window.__axisnoteRun = function (call) {
    var dark = document.documentElement.classList.contains("dark");
    var ctx = { theme: dark ? "dark" : "light", note: call.note || null };
    var fn, args;
    if (call.kind === "codeBlock") {
      fn = blocks[call.lang];
      ctx.lang = call.lang;
      ctx.source = call.source;
      args = [call.source, root, ctx];
      if (!fn) return fail("this plugin does not register the code block \\"" + call.lang + "\\"");
    } else {
      fn = commands[call.id];
      args = [root, ctx];
      if (!fn) return fail("this plugin does not register the command \\"" + call.id + "\\"");
    }
    try {
      var out = fn.apply(null, args);
      if (out && typeof out.then === "function") out.then(null, function (e) { fail(e && e.message ? e.message : String(e)); });
    } catch (e) {
      fail(e && e.message ? e.message : String(e));
    }
  };
})();
`;

/**
 * The body of the frame that runs one call: the runtime, the plugin's script,
 * then the call. Each in its own `<script>`, so an exception while the plugin
 * loads is reported rather than taking the runtime with it.
 */
export function buildPluginHtml(main: string, call: PluginCall): string {
  // A code block sits in a bordered box in the note, so its content is kept
  // off the border; a command fills a dialog that has its own padding.
  const pad = call.kind === "codeBlock" ? "8px 12px" : "0";
  return `<style>
  #axisnote-root { padding: ${pad}; }
  .axisnote-error { color: #dc2626; font: 12px/1.5 ui-monospace, monospace; white-space: pre-wrap; margin: 4px 0; }
</style>
<div id="axisnote-root"></div>
<script>${RUNTIME}<\/script>
<script>${scriptText(main)}\n<\/script>
<script>window.__axisnoteRun(${scriptJson(call)});<\/script>`;
}
