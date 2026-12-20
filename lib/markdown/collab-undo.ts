import { Facet } from "@codemirror/state";

// Undo while a note is being co-edited (components/use-collab.ts).
//
// CodeMirror's own history records every change to the document, the ones
// that arrived from somebody else included, so ⌘Z there would take back the
// other person's sentence. While co-editing, undo and redo go to the shared
// document's undo manager instead, which only ever undoes this tab's own
// changes. The keys are bound by the co-editing extension itself; this facet
// is how the toolbar's ↶ ↷ buttons find it.

export type CollabUndo = { undo: () => boolean; redo: () => boolean };

export const collabUndo = Facet.define<CollabUndo, CollabUndo | null>({
  combine: (values) => values[0] ?? null,
});
