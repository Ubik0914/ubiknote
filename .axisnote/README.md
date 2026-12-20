# `.axisnote`

App-level configuration and CSS themes for **UbikNote** — the vault's own
settings directory, versioned alongside the notes it styles.

```
.axisnote/
├── appearance.json          # active CSS theme + base color scheme
├── settings.json            # app behavior (e.g. beta features)
├── keybindings.json         # keyboard shortcuts (action → chord)
└── themes/
    ├── Kanagawa/
    │   ├── manifest.json     # theme metadata
    │   └── theme.css         # the theme (Lotus light + Wave dark variants)
    ├── Nord/                 # Snow Storm (light) + Polar Night (dark)
    ├── Dracula/              # Alucard (light) + Dracula (dark)
    ├── Gruvbox/              # light + dark
    ├── Catppuccin/           # Latte (light) + Mocha (dark)
    ├── TokyoNight/           # Day (light) + Night (dark)
    ├── Solarized/            # light + dark
    └── RosePine/             # Dawn (light) + Main (dark)
```

Each theme directory has the same shape as `Kanagawa/` — a `manifest.json`
plus a `theme.css` that ships both a light and a dark variant.

## `settings.json` — app behavior

The versioned default for non-appearance settings:

| Key            | Default    | Affects                                                                 |
| -------------- | ---------- | ------------------------------------------------------------------------ |
| `betaFeatures` | `false`    | Opt-in to in-progress features (currently **Tasks**)                   |
| `noteFont`     | `"system"` | Font for note titles/body — `system` \| `serif` \| `mono` \| `rounded` |
| `showImages`   | `false`    | Show image files (png/jpg/…) in the file tree                          |

`betaFeatures` gates the **Tasks** sidebar tab. The live, per-browser choice is
toggled under 設定 → **Beta features** and persisted in `localStorage`
(`websidian:beta`), mirroring how `appearance.json` documents the default while
`websidian:cssTheme` holds the active CSS theme.

`showImages` reveals image files in the file tree (they're hidden by default so
the tree stays note-focused). Toggled under 設定 → **Show images**; image rows
open the picture in a new tab. Regardless of this toggle, you can **attach an
image to a note** by pasting or dropping it into the editor (or via the
toolbar's image button): the file is committed into the note's own directory and
an `![[image]]` embed is inserted at the cursor.

`noteFont` picks the font used for note titles and body text, in both the read
view and the editor — a system stack per option (`--wsd-note-font` in
`app/globals.css`), so no web fonts are fetched and the choice always renders
instantly, even offline. Changed under 設定 → **Font**, which shows a live
preview right in the settings panel; persisted like the other appearance
settings.

## `keybindings.json` — keyboard shortcuts

Maps an action to one or more chords, written `Modifier+...+Key`:

```json
{
  "search": ["Mod+K", "Mod+G"],
  "toggle-sidebar": "Mod+Shift+D",
  "new-note": []
}
```

- **Modifiers** — `Mod` (⌘ on macOS, Ctrl elsewhere), `Ctrl`, `Alt`/`Opt`,
  `Shift`.
- **Keys** — letters, digits, symbols, or named keys (`ArrowLeft`, `Tab`,
  `Enter`, `Space`, …).
- A single string or an array of strings both work; an **empty array disables**
  the action. Unknown actions and malformed chords are ignored, and actions
  missing from the file keep their defaults.

Actions: `search`, `search-in-vault`, `new-note`, `toggle-sidebar`,
`switch-profile`, `open-settings`, `shortcut-help`.

`switch-profile` (`Mod+Shift+M`) opens the workspace switcher: every workspace
this browser can open — the local one and each GitHub repository — in one list,
so moving between them is one gesture. `⌘M` is the window minimise on macOS and
a browser menu elsewhere, which is why the default is the shifted chord.

`open-settings` defaults to **both** `Mod+,` and `Mod+Shift+,`: in the
installed PWA `⌘,` works like a native app, while in a regular browser tab
`⌘,` is reserved by the browser (macOS preferences), so `⌘⇧,` is the chord
that fires there.

Shortcuts can also be rebound in-app: open **Keyboard Shortcuts** from the
account menu (or press `?`), click a binding and press the new chord. Changes
auto-save to the vault's `keybindings.json`; the parsing/matching core lives in
`lib/websidian/keybindings.ts`.

## How a theme is applied

1. `app/globals.css` `@import`s the active theme's `theme.css`, so the theme's
   CSS variables are part of the bundle.
2. A theme is **activated** by adding a `theme-<slug>` class to `<html>`
   (e.g. `theme-kanagawa`). The pre-paint script in `app/layout.tsx` adds it
   before first paint to avoid a flash, and `components/vault-shell.tsx` exposes
   a **CSSテーマ** selector under 設定 that toggles it and persists the choice in
   `localStorage` (`websidian:cssTheme`).
3. Light vs. dark follows the existing theme toggle (`.dark` on `<html>`), so a
   theme can ship both variants — Kanagawa uses **Lotus** for light and
   **Wave** for dark.

A theme recolors the **whole page**, not just rendered notes — see below.

## The variables a theme controls

### Rendered-note tokens

Themes set these custom properties (defaults live in `app/globals.css`):

| Variable          | Affects                                  |
| ----------------- | ---------------------------------------- |
| `--background`    | page background                          |
| `--foreground`    | body text                                |
| `--wsd-link`      | links in rendered notes                  |
| `--wsd-border`    | table / blockquote / hr borders          |
| `--wsd-muted`     | blockquote / secondary text              |
| `--wsd-code-bg`   | inline code background                   |
| `--wsd-pre-bg`    | fenced code-block background             |
| `--wsd-heading`   | note heading color                       |
| `--wsd-accent`    | accent color                             |

### App-chrome palette (sidebar, header, file tree, modals, buttons …)

The app's chrome is built from Tailwind's `zinc` / `white` / `blue` / `red`
utilities. Tailwind v4 compiles those to `var(--color-<name>)`, so a theme can
**recolor the entire UI** by redefining that palette inside its `.theme-<slug>`
scope — no component changes required:

| Variable group           | Affects                                          |
| ------------------------ | ------------------------------------------------ |
| `--color-white`          | raised chrome (header / sidebar / cards / inputs)|
| `--color-zinc-50…950`    | neutral surfaces, borders, and UI text           |
| `--color-blue-50…950`    | links, primary actions, focus / active states    |
| `--color-red-50…950`     | destructive actions and error states             |

Keep the neutral (`zinc`) ramp ordered light → dark: low steps are light
surfaces (or, in dark mode, bright text) and high steps are body text (or, in
dark mode, the deepest surfaces). Scoping these under `.theme-<slug>` (light)
and `.theme-<slug>.dark` (dark) lets each variant pick its own palette while the
existing utilities keep their surface-vs-text meaning.

## Adding another theme

1. Create `themes/<Name>/theme.css` with a `.theme-<slug>` block (and a
   `.theme-<slug>.dark` block for a dark variant). Set the rendered-note tokens
   and, for full-page theming, the app-chrome palette (see above).
2. `@import` it from `app/globals.css`.
3. Add the option to the CSSテーマ selector in `components/vault-shell.tsx`.
