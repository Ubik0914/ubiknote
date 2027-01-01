"use client";

import {
  BAR_BUTTON,
  BAR_ICON_IDLE,
  EDGE_INSET,
  EDIT_PEN_RIGHT,
} from "@/components/note-view/layout";
import { FloppyDiskIcon, MoreDotsIcon, PlusIcon, SpinnerIcon } from "@/components/note-view-icons";
import type { ToolbarItem } from "@/components/toolbar-items-context";

export type NoteMobileBarProps = {
  t: import("@/components/i18n").Translate;
  readOnly: boolean;
  busy: boolean;
  locked: boolean;
  needsName: boolean;
  dirty: boolean;
  titleDirty: boolean;
  setExportOpen: import("react").Dispatch<import("react").SetStateAction<boolean>>;
  saveRef: import("react").RefObject<() => void>;
  headerSlot: import("@/components/header-slot-context").HeaderSlotContextValue | null;
  pillRoomRef: import("react").RefObject<HTMLDivElement | null>;
  pillInline: ToolbarItem[];
  toolbarVisible: boolean;
};

export function NoteMobileBar(props: NoteMobileBarProps) {
  const {
    t,
    readOnly,
    busy,
    locked,
    needsName,
    dirty,
    titleDirty,
    setExportOpen,
    saveRef,
    headerSlot,
    pillRoomRef,
    pillInline,
    toolbarVisible,
  } = props;
  return (
    <>
      {/* Mobile bottom tools: read/edit toggle, search, and a "⋯" overflow
          menu (Export). Desktop keeps these in the header instead (see above).
          Hides on scroll down, shows on scroll up — the mobile FAB (rendered
          in workspace-shell) mirrors this via headerSlot.

          A floating stadium centred over the note, not a strip across the
          bottom edge. The two were a bar and a button that happened to share a
          corner; as a pill and a button at the same height, on the same inset,
          they are one set of controls floating over the note — which is what
          the rest of the chrome in this app already is.

          It was opaque, for a good reason: at 90% and no blur the note
          scrolled visibly through it, and words moving behind three small
          icons cost them more contrast than any colour change could give
          back. The glass material settles that the other way round — the
          blur is what stops the leak, not the opacity, because text behind
          20px of blur is shape and colour and never words. So this is the
          material now. */}
      {!readOnly && !needsName && (
        // Two elements, not one, and the split is load-bearing: a transform on
        // the *same* element as a backdrop-filter cancels the filter in
        // Chromium (an identity matrix is enough), while a transform on an
        // ancestor leaves it alone. So the slide lives out here and the glass
        // lives inside.
        <div
          // The scroll-driven hide uses an explicit `transform: translateY(...)`
          // rather than Tailwind's standalone `translate-y-*` utility (a
          // separate, much newer CSS property, same family as the `scale-*`
          // issue fixed on the FAB above) — real mobile browsers have been
          // seen to leave a fixed-position element stuck on that property's
          // last value instead of animating it when it changes rapidly during
          // momentum scroll. The classic `transform` property doesn't have
          // that failure mode.
          // Leaves downward and fades, like the FAB beside it. The travel is
          // the pill's own height plus its inset, so it clears the screen edge
          // rather than stopping halfway off it the way `100%` did when this
          // was flush with the bottom.
          style={{
            // `undefined`, not `translateY(0)`, while it is up. The glass is on
            // the pill inside this wrapper, and a transform on an ancestor makes
            // that ancestor the backdrop root — so an identity transform here
            // would leave the pill translucent but unblurred for as long as it
            // is on screen. (The same correction the desktop cluster needed.)
            // The slide still animates: `none` interpolates against the offset.
            transform: toolbarVisible ? undefined : "translateY(calc(100% + 1.5rem + var(--wsd-safe-bottom)))",
            opacity: toolbarVisible ? 1 : 0,
          }}
          // A full-width row, `h-14` tall, with the pill absolutely placed
          // inside it. The row is wider than the pill, so it passes taps
          // through and only the pill itself takes them.
          className="wsd-pane-chrome pointer-events-none fixed inset-x-0 bottom-[calc(1.5rem+var(--wsd-safe-bottom))] z-40 h-14 md:hidden"
        >
        {/* Reading, this is one centred pill of three buttons. Editing, it
            becomes Save alone at the left edge, mirroring the FAB's switch back
            to reading at the right.

            The box that slides, with the pill centred inside it. Reading it is
            the whole row, so centred means centred on the screen — except on a
            phone narrow enough that the centred pill would reach the FAB.
            Measured: the pill is 160px and the FAB's footprint ends 80px from
            the right edge, so they touch at 320px and clear by 34px at 390px.
            Below 380px it goes back to the left rather than overlapping or
            shrinking its buttons past the touch minimum.

            Editing, the box is the 3.5rem square at the left edge, and the
            pill — which has collapsed to exactly that by then — lands in it. */}
        <div
          ref={pillRoomRef}
          style={{
            left: locked ? "0px" : EDGE_INSET,
            right: locked ? "0px" : EDIT_PEN_RIGHT,
          }}
          className={`pointer-events-none absolute inset-y-0 flex items-center transition-[left,right] duration-200 ease-out ${
            locked ? "justify-center max-[379px]:justify-start max-[379px]:pl-6" : "justify-center"
          }`}
        >
        {/* `h-14` and the round ends match the FAB exactly, so the two sit as a
            pair. The two buttons that leave collapse their own width, so the
            pill shrinks into the slide rather than snapping to its new size at
            the end — and the tighter padding, with the gap between the buttons
            gone along with the buttons, is what makes the collapsed pill 3.5rem
            on the nose: a circle the same size as the FAB, not a short stadium.
            3px rather than a round number because the rim counts: 48px button +
            2×3 + 2×1 is the 56 the FAB is. */}
        <div
          className={`wsd-glass wsd-glass-thick wsd-glass-lift pointer-events-auto flex h-14 items-center overflow-hidden rounded-full border transition-[padding,gap] duration-200 ease-out ${
            locked ? "gap-0.5 px-1.5" : "px-[3px]"
          }`}
        >
          {/* The pill's first button: a new note while reading, Save while
              writing. The read/edit switch that used to be here is the FAB
              now. `disabled` mirrors whichever header Save button is live: the
              needsName one is only ever blocked by an in-flight save, the
              ordinary one also waits for something to actually be dirty. */}
          {locked ? (
            <button
              type="button"
              onClick={() => headerSlot?.openCompose()}
              aria-haspopup="menu"
              aria-label={t("shell.newNote")}
              title={t("shell.newNote")}
              className={`${BAR_BUTTON} shrink-0 ${BAR_ICON_IDLE}`}
            >
              <PlusIcon />
            </button>
          ) : (
            <button
              type="button"
              onClick={() => saveRef.current()}
              disabled={busy || (!needsName && !dirty && !titleDirty)}
              aria-label={busy ? t("note.saving") : t("note.saveNow")}
              title={busy ? t("note.saving") : t("note.saveNow")}
              className={`${BAR_BUTTON} shrink-0 text-blue-600 disabled:opacity-50 dark:text-blue-300`}
            >
              {busy ? <SpinnerIcon /> : <FloppyDiskIcon />}
            </button>
          )}
          {/* These are reading tools. They go while the note is being written,
              and the width they give up is what lets the pill shrink to
              Save on its way to the edge.

              The cap is only there for that animation to have somewhere to go,
              so it is well clear of what the row holds rather than cut to it:
              this row's contents are the reader's to choose now, and a button
              dragged in from the sidebar must not be clipped by a number
              picked when there were three. What actually keeps the pill clear
              of the FAB is the fitting above, which folds the surplus into the
              row's own menu. */}
          <div
            aria-hidden={!locked}
            className={`flex items-center gap-0.5 overflow-hidden transition-[max-width,opacity] duration-200 ease-out ${
              locked ? "max-w-[28rem] opacity-100" : "max-w-0 opacity-0"
            }`}
          >
            {pillInline.map((item) => (
              <button
                key={item.id}
                type="button"
                tabIndex={locked ? undefined : -1}
                onClick={item.onSelect}
                aria-label={item.label}
                title={item.hint ? `${item.label} — ${item.hint}` : item.label}
                className={`${BAR_BUTTON} shrink-0 ${BAR_ICON_IDLE}`}
              >
                {item.icon}
              </button>
            ))}
            {/* "⋯", always last: the note's options sheet — export, version
                history, a link to it — and whatever the row had no room for.
                It used to be a download button second in the row, and a
                separate "⋯" appeared only when buttons folded. */}
            <button
              type="button"
              tabIndex={locked ? undefined : -1}
              onClick={() => setExportOpen(true)}
              aria-label={t("note.moreActions")}
              aria-haspopup="dialog"
              title={t("note.moreActions")}
              className={`${BAR_BUTTON} shrink-0 ${BAR_ICON_IDLE}`}
            >
              <MoreDotsIcon />
            </button>
          </div>
        </div>
        </div>
        </div>
      )}
    </>
  );
}
