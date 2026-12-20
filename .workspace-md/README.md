# .workspace-md

Configuration for this workspace, created automatically the first time it was
opened — the workspace's own settings directory, versioned alongside the notes
it styles.

- `settings.json` — app behavior (e.g. beta features)
- `appearance.json` — default CSS theme + base color scheme
- `keybindings.json` — keyboard shortcuts (`action → "Mod+Alt+Key"` chords;
  `Mod` is ⌘ on macOS / Ctrl elsewhere, an empty array disables an action)
- `template/` — notes offered under the + button as a way to start a new one

Edit these files to change the defaults. You can also add your own CSS theme
under `themes/<Name>/` (a `manifest.json` + `theme.css`).
