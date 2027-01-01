/**
 * Keyboard-shortcut configuration — the parsing/matching core shared by the
 * server loader (`lib/axisnote/config.ts`, the workspace-settings API) and the
 * client (`components/use-workspace-shortcuts.ts`, the shortcuts modal).
 *
 * Bindings live in the workspace's `keybindings.json` as `action → chord(s)`:
 *
 * ```json
 * {
 *   "search": ["Mod+K", "Mod+G"],
 *   "toggle-sidebar": "Mod+Shift+D",
 *   "new-note": []
 * }
 * ```
 *
 * A chord is written `Modifier+...+Key` where the modifiers are `Mod` (⌘ on
 * macOS, Ctrl elsewhere), `Ctrl`, `Alt` (⌥) and `Shift`. Setting an action to
 * an empty array disables it. Parsing is tolerant like the rest of
 * `.websidian`: unknown actions and malformed chords are dropped and missing
 * actions keep their defaults, so a hand-edited file can never brick a workspace.
 *
 * This module is deliberately NOT `server-only` — matching runs in the
 * browser on every keydown.
 */

/** Actions that can be bound in `keybindings.json`. */
export const KEYBINDING_ACTIONS = [
  { id: "search", label: "Open search palette", group: "general" },
  { id: "search-in-vault", label: "Search in workspace (Search view)", group: "general" },
  { id: "new-note", label: "New Inbox note", group: "general" },
  { id: "daily-note", label: "Open the daily note", group: "general" },
  { id: "toggle-sidebar", label: "Toggle sidebar", group: "general" },
  { id: "previous-tab", label: "Previous tab (installed desktop app)", group: "general" },
  { id: "next-tab", label: "Next tab (installed desktop app)", group: "general" },
  { id: "new-tab", label: "Open a note in a new tab (installed desktop app)", group: "general" },
  { id: "close-tab", label: "Close tab (installed desktop app)", group: "general" },
  { id: "reopen-tab", label: "Reopen closed tab (installed desktop app)", group: "general" },
  { id: "switch-profile", label: "Switch workspace (profiles)", group: "general" },
  { id: "open-settings", label: "Open settings", group: "general" },
  { id: "shortcut-help", label: "Show keyboard shortcuts", group: "general" },
] as const;

export type KeybindingActionId = (typeof KEYBINDING_ACTIONS)[number]["id"];

/** `action → serialized chords`. Empty array = the action is disabled. */
export type AppKeybindings = Record<KeybindingActionId, string[]>;

/** Browser-style defaults for the workspace shell's global shortcuts. */
export const DEFAULT_KEYBINDINGS: AppKeybindings = {
  search: ["Mod+K", "Mod+G"],
  "search-in-vault": ["Mod+Shift+F"],
  "new-note": ["Mod+N"],
  // J for journal. ⌘⇧D would be the obvious one and is the sidebar toggle;
  // ⌘⇧J is free and sits next to ⌘N, which is the other way a note starts.
  "daily-note": ["Mod+Shift+J"],
  "toggle-sidebar": ["Mod+Shift+D"],
  // The browser's own keys for its tabs. They act only where the app shows
  // tabs (components/note-tabs.tsx) and are the browser's everywhere else.
  "previous-tab": ["Mod+Alt+ArrowLeft"],
  "next-tab": ["Mod+Alt+ArrowRight"],
  "new-tab": ["Mod+T"],
  "close-tab": ["Mod+W"],
  "reopen-tab": ["Mod+Shift+T"],
  // ⌘⇧M — "move". ⌘M is the window minimise on macOS and a browser menu
  // elsewhere, so the shifted one is the first free chord in that family.
  "switch-profile": ["Mod+Shift+M"],
  // Both chords are bound on purpose: in the installed PWA ⌘, works like a
  // native app, while in a browser tab ⌘, is reserved by the browser itself
  // (macOS preferences), so ⌘⇧, is the one that actually fires there.
  "open-settings": ["Mod+,", "Mod+Shift+,"],
  "shortcut-help": ["?"],
};

/** A parsed chord. `mod` is the primary modifier (⌘ on macOS, Ctrl elsewhere). */
export type Chord = {
  key: string;
  mod: boolean;
  ctrl: boolean;
  alt: boolean;
  shift: boolean;
};

/** Aliases accepted for named keys, normalized to the canonical spelling. */
const KEY_ALIASES: Record<string, string> = {
  arrowleft: "ArrowLeft",
  left: "ArrowLeft",
  arrowright: "ArrowRight",
  right: "ArrowRight",
  arrowup: "ArrowUp",
  up: "ArrowUp",
  arrowdown: "ArrowDown",
  down: "ArrowDown",
  tab: "Tab",
  enter: "Enter",
  return: "Enter",
  escape: "Escape",
  esc: "Escape",
  space: "Space",
  backspace: "Backspace",
  delete: "Delete",
  home: "Home",
  end: "End",
  pageup: "PageUp",
  pagedown: "PageDown",
  plus: "Plus",
  minus: "-",
  comma: ",",
  period: ".",
  slash: "/",
};

/**
 * Parses one chord string (e.g. `"Mod+Alt+ArrowLeft"`). Returns `null` when
 * the string has no key, an unknown multi-character key, or repeated keys.
 */
export function parseChord(raw: string): Chord | null {
  if (typeof raw !== "string" || raw.length === 0) return null;
  const chord: Chord = { key: "", mod: false, ctrl: false, alt: false, shift: false };
  for (const token of raw.split("+")) {
    if (token === "") continue; // tolerate stray separators; "+" itself is "Plus"
    const lower = token.toLowerCase();
    if (lower === "mod" || lower === "cmd" || lower === "meta" || lower === "command") {
      chord.mod = true;
    } else if (lower === "ctrl" || lower === "control") {
      chord.ctrl = true;
    } else if (lower === "alt" || lower === "opt" || lower === "option") {
      chord.alt = true;
    } else if (lower === "shift") {
      chord.shift = true;
    } else {
      if (chord.key) return null; // two keys in one chord
      if (token.length === 1) {
        chord.key = /[a-z]/i.test(token) ? token.toUpperCase() : token;
      } else if (KEY_ALIASES[lower]) {
        chord.key = KEY_ALIASES[lower];
      } else {
        return null;
      }
    }
  }
  return chord.key ? chord : null;
}

/** Serializes a chord back to the canonical `Mod+Ctrl+Alt+Shift+Key` form. */
export function serializeChord(chord: Chord): string {
  const parts: string[] = [];
  if (chord.mod) parts.push("Mod");
  if (chord.ctrl) parts.push("Ctrl");
  if (chord.alt) parts.push("Alt");
  if (chord.shift) parts.push("Shift");
  parts.push(chord.key);
  return parts.join("+");
}

const MAC_KEY_LABELS: Record<string, string> = {
  ArrowLeft: "←",
  ArrowRight: "→",
  ArrowUp: "↑",
  ArrowDown: "↓",
  Backspace: "⌫",
  Delete: "⌦",
  Enter: "⏎",
  Escape: "⎋",
  Tab: "⇥",
  Plus: "+",
};

/** Human-readable label: `"⌥⌘←"` on macOS, `"Ctrl+Alt+Left"` elsewhere. */
export function formatChordLabel(serialized: string, isMac: boolean): string {
  const chord = parseChord(serialized);
  if (!chord) return serialized;
  const keyLabel = isMac
    ? (MAC_KEY_LABELS[chord.key] ?? chord.key)
    : chord.key === "Plus"
      ? "+"
      : chord.key.replace(/^Arrow/, "");
  if (isMac) {
    return [
      chord.ctrl ? "⌃" : "",
      chord.alt ? "⌥" : "",
      chord.shift ? "⇧" : "",
      chord.mod ? "⌘" : "",
      keyLabel,
    ].join("");
  }
  const parts: string[] = [];
  if (chord.mod || chord.ctrl) parts.push("Ctrl");
  if (chord.alt) parts.push("Alt");
  if (chord.shift) parts.push("Shift");
  parts.push(keyLabel);
  return parts.join("+");
}

/** `event.code` values for the US-layout base symbols, used to match
 * explicit Shift+symbol chords whose produced character differs. */
const SYMBOL_CODES: Record<string, string> = {
  ",": "Comma",
  ".": "Period",
  "/": "Slash",
  ";": "Semicolon",
  "'": "Quote",
  "[": "BracketLeft",
  "]": "BracketRight",
  "\\": "Backslash",
  "`": "Backquote",
  "-": "Minus",
  "=": "Equal",
};

/** The subset of KeyboardEvent that chord matching reads (testable shape). */
export type ChordEvent = {
  key: string;
  code: string;
  metaKey: boolean;
  ctrlKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
};

/**
 * True when a keydown event matches a chord.
 *
 * Letters and digits are matched by `event.code` (falling back to `key`) so
 * that macOS Alt-combos still match — ⌥W produces `key: "∑"` but keeps
 * `code: "KeyW"`. Single-character symbol keys (`?`, `/`, …) are matched by
 * `event.key` with Shift ignored, since the character already encodes it.
 */
export function eventMatchesChord(e: ChordEvent, chord: Chord): boolean {
  if (e.altKey !== chord.alt) return false;
  if (chord.mod) {
    if (!e.metaKey && !e.ctrlKey) return false;
  } else if (!chord.ctrl && (e.metaKey || e.ctrlKey)) {
    return false;
  }
  if (chord.ctrl && !e.ctrlKey) return false;

  const key = chord.key;
  if (/^[A-Z]$/.test(key)) {
    if (e.shiftKey !== chord.shift) return false;
    return e.code === `Key${key}` || e.key.toUpperCase() === key;
  }
  if (/^[0-9]$/.test(key)) {
    if (e.shiftKey !== chord.shift) return false;
    return e.code === `Digit${key}` || e.key === key;
  }
  if (key.length === 1) {
    if (!chord.shift) {
      // Symbol keys: the produced character encodes Shift ("?" is Shift+/).
      return e.key === key;
    }
    // Explicit Shift+symbol chords (e.g. "Mod+Shift+,"): Shift changes the
    // produced character ("," becomes "<" on US layouts), so require Shift
    // and match the physical key by code.
    return e.shiftKey && (e.code === SYMBOL_CODES[key] || e.key === key);
  }
  if (e.shiftKey !== chord.shift) return false;
  if (key === "Space") return e.key === " " || e.code === "Space";
  if (key === "Plus") return e.key === "+";
  return e.key === key;
}

/** True when the chord uses no modifier at all (e.g. `"?"`) — such chords
 * must not fire while the user is typing in an input. */
export function chordIsBare(chord: Chord): boolean {
  return !chord.mod && !chord.ctrl && !chord.alt;
}

/**
 * Builds a chord from a captured keydown (the rebind UI). Returns `null` for
 * pure-modifier presses. `isMac` decides which physical modifier becomes
 * `Mod` so the stored chord stays portable across platforms.
 */
export function chordFromEvent(e: ChordEvent, isMac: boolean): Chord | null {
  if (e.key === "Meta" || e.key === "Control" || e.key === "Alt" || e.key === "Shift") {
    return null;
  }
  let key = "";
  const codeLetter = /^Key([A-Z])$/.exec(e.code);
  const codeDigit = /^Digit([0-9])$/.exec(e.code);
  if (codeLetter) key = codeLetter[1];
  else if (codeDigit) key = codeDigit[1];
  else if (e.key === " ") key = "Space";
  else if (e.key === "+") key = "Plus";
  else if (e.key.length === 1) key = e.key;
  else if (e.key !== "Dead" && e.key !== "Unidentified") key = e.key;
  if (!key) return null;
  return {
    key,
    mod: isMac ? e.metaKey : e.ctrlKey,
    ctrl: isMac ? e.ctrlKey : false,
    alt: e.altKey,
    shift: e.shiftKey,
  };
}

/** `navigator`-based platform check for the client-side formatting/capture. */
export function isMacPlatform(): boolean {
  if (typeof navigator === "undefined") return false;
  return /Mac|iPhone|iPad|iPod/.test(navigator.platform ?? navigator.userAgent);
}

const ACTION_IDS = new Set<string>(KEYBINDING_ACTIONS.map((a) => a.id));

/**
 * Parses a `keybindings.json` document. Accepts a chord string or an array of
 * chord strings per action; a present-but-empty array disables the action.
 * Unknown actions and unparsable chords are dropped; actions missing from the
 * document fall back to `defaults`.
 */
export function parseKeybindings(
  text: string,
  defaults: AppKeybindings = DEFAULT_KEYBINDINGS,
): AppKeybindings {
  const result: AppKeybindings = { ...defaults };
  let doc: unknown;
  try {
    doc = JSON.parse(text);
  } catch {
    return result;
  }
  if (typeof doc !== "object" || doc === null || Array.isArray(doc)) return result;
  for (const [action, value] of Object.entries(doc as Record<string, unknown>)) {
    if (!ACTION_IDS.has(action)) continue;
    const raw = typeof value === "string" ? [value] : Array.isArray(value) ? value : null;
    if (raw === null) continue;
    const chords: string[] = [];
    for (const item of raw) {
      if (typeof item !== "string") continue;
      const chord = parseChord(item);
      if (chord) chords.push(serializeChord(chord));
    }
    // An explicitly-listed action takes the parsed set even when empty —
    // that's how a binding is disabled.
    result[action as KeybindingActionId] = chords;
  }
  return result;
}
