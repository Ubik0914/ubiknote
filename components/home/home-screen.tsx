"use client";

// The workspace's front page: the home sections (home-dashboard.tsx) and
// nothing else. Notes are found from the sidebar and the ⌘K palette; the
// home is for picking work back up and seeing where the workspace stands.

import { useEffect, useMemo, useRef, useState } from "react";

import { HomeDashboard } from "@/components/home/home-dashboard";
import { HomeSkeleton } from "@/components/home/home-skeleton";
import { ActivityHeatmap } from "@/components/home/activity-heatmap";
import { HomeSection } from "@/components/home/home-parts";
import { HOME_SECTIONS } from "@/components/home/home-sections";
import { NoteMenuProvider } from "@/components/home/note-menu";
import { usePendingCaptures } from "@/components/home/pending-captures";
import { QuickCapture } from "@/components/home/quick-capture";
import { invalidateHomeData, useHomeLayout } from "@/components/home/use-home-data";
import { useHeaderSlot } from "@/components/header-slot-context";
import { useT } from "@/components/i18n";
import { useToast } from "@/components/toast";
import { useHideOnScroll } from "@/components/use-hide-on-scroll";
import { useWorkspaceNotes } from "@/components/use-workspace-notes";
import { redirectToLoginExpired } from "@/lib/auth/callback-url";
import { storageKey } from "@/lib/branding";
import { MISSING_PARAM, missingName } from "@/lib/workspace/missing-note";
import { notePreview, type NotePreview } from "@/lib/workspace/note-preview";

const NO_DAYS: Record<string, number> = {};

/** Dot-prefixed folders hold the workspace's own machinery, not its notes. */
function inDotDir(path: string): boolean {
  return path.split("/").some((seg) => seg.startsWith("."));
}

export function HomeScreen({ owner, repo, gitRef }: { owner: string; repo: string; gitRef: string }) {
  const t = useT();
  const slot = useHeaderSlot();
  const { notes, error, truncated } = useWorkspaceNotes(owner, repo, gitRef, redirectToLoginExpired);

  // A list that could not be read, or only in part, says so once per message.
  const toastCtx = useToast();
  const toasted = useRef<{ error: string | null; truncated: boolean }>({ error: null, truncated: false });
  useEffect(() => {
    if (error && toasted.current.error !== error) toastCtx?.toast("error", error);
    if (truncated && !toasted.current.truncated) toastCtx?.toast("info", t("notes.truncated"), { duration: 8000 });
    toasted.current = { error, truncated };
  }, [error, truncated, toastCtx, t]);

  // Sent here from a page that was not found (components/note-missing.tsx):
  // say which, once, and take the note of it out of the address so a reload
  // or a shared link does not say it again.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const missing = params.get(MISSING_PARAM);
    if (!missing) return;
    toastCtx?.toast("info", t("home.missing", { name: missingName(missing) }), { duration: 6000 });
    params.delete(MISSING_PARAM);
    const rest = params.toString();
    window.history.replaceState(window.history.state, "", window.location.pathname + (rest ? `?${rest}` : ""));
  }, [toastCtx, t]);

  // Dot directories follow the Files setting the tree and palette use.
  const [showDotDirs, setShowDotDirs] = useState(false);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- read from localStorage, which the server render cannot see
    setShowDotDirs(localStorage.getItem(storageKey("showDotDirs")) === "true");
  }, []);

  // Captures saved from the home whose write is still on its way are listed
  // as if it had landed (pending-captures.ts), until the notes carry them.
  const pending = usePendingCaptures(owner, repo);
  const allNotes = useMemo(() => {
    if (!notes || pending.length === 0) return notes;
    const have = new Set(notes.map((n) => n.path));
    const extra = pending
      .filter((p) => !have.has(p.path))
      .map((p) => ({ path: p.path, content: p.content }));
    return extra.length > 0 ? [...notes, ...extra] : notes;
  }, [notes, pending]);

  const previews = useMemo<NotePreview[]>(
    () =>
      (allNotes ?? [])
        .filter((n) => showDotDirs || !inDotDir(n.path))
        .map((n) => notePreview(n.path, n.content)),
    [allNotes, showDotDirs],
  );
  const contents = useMemo(() => new Map((allNotes ?? []).map((n) => [n.path, n.content])), [allNotes]);
  const takenPaths = useMemo(
    () => new Set((allNotes ?? []).map((n) => n.path.toLowerCase())),
    [allNotes],
  );

  // Quick capture needs none of the notes, so it is not a placeholder while
  // they load: when it heads the home it is drawn here, outside the
  // dashboard, from the first paint — and stays the same component once the
  // notes arrive, so whatever was typed meanwhile is still there.
  const layout = useHomeLayout(HOME_SECTIONS);
  // The activity grid is drawn empty while the notes load: it is the same
  // shape either way. Today is the client's, so it is read after mounting.
  const [today, setToday] = useState<Date | null>(null);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the client's clock, not the server render's
    setToday(new Date());
  }, []);
  const readOnly = slot?.readOnly ?? false;
  const captureFirst =
    !readOnly && layout !== null && layout.order.find((id) => !layout.hidden.includes(id)) === "capture";

  // Browser tab title, the same way an open note sets it. Arriving here from
  // a note, Next.js writes the route's own metadata title after this effect
  // has run, so the title is put back whenever it is replaced while the home
  // is on screen — in the interface language, which the route cannot know.
  useEffect(() => {
    const title = t("home.title");
    slot?.setTitle(title);
    const expected = document.title;
    const observer = new MutationObserver(() => {
      if (document.title !== expected) slot?.setTitle(title);
    });
    observer.observe(document.head, { subtree: true, childList: true, characterData: true });
    return () => {
      observer.disconnect();
      slot?.setTitle(null);
    };
    // `slot` is a fresh object each shell render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [t]);

  // Scrolling down hides the floating chrome (edge tab, compose button) and
  // scrolling up brings it back, as on a note.
  const scrollRef = useRef<HTMLDivElement>(null);
  const chromeVisible = useHideOnScroll(() => scrollRef.current);
  useEffect(() => {
    slot?.setContentToolbarPresent(true);
    return () => slot?.setContentToolbarPresent(false);
  }, [slot]);
  useEffect(() => {
    slot?.setContentToolbarVisible(chromeVisible);
    return () => slot?.setContentToolbarVisible(true);
  }, [slot, chromeVisible]);

  return (
    <main className="relative flex min-h-0 flex-1 flex-col overflow-hidden">
      <div
        ref={scrollRef}
        className="min-h-0 flex-1 overflow-y-auto overscroll-y-contain px-3 pb-[calc(6rem+var(--wsd-safe-bottom))] pt-[calc(var(--wsd-top-inset)+4.5rem)] [scrollbar-gutter:stable] sm:px-4 md:px-6"
      >
        <div className="mx-auto w-full max-w-5xl" aria-busy={notes === null || undefined}>
          {captureFirst && (
            <div className="mb-8">
              <QuickCapture
                owner={owner}
                repo={repo}
                gitRef={gitRef}
                folder={slot?.captureFolder ?? ""}
                commitMessageFormat={slot?.commitMessageFormat ?? ""}
                onSaved={() => invalidateHomeData(owner, repo)}
                takenPaths={takenPaths}
              />
            </div>
          )}
          {notes === null ? (
            <HomeSkeleton
              capture={layout === null}
              activity={
                today && !readOnly && layout !== null && !layout.hidden.includes("activity") ? (
                  <HomeSection id="activity" title={t("home.section.activity")}>
                    <ActivityHeatmap days={NO_DAYS} today={today} />
                  </HomeSection>
                ) : undefined
              }
            />
          ) : (
            <NoteMenuProvider owner={owner} repo={repo}>
              <HomeDashboard
                owner={owner}
                repo={repo}
                gitRef={gitRef}
                previews={previews}
                contents={contents}
                readOnly={readOnly}
                captureOutside={captureFirst}
                captureFolder={slot?.captureFolder ?? ""}
                commitMessageFormat={slot?.commitMessageFormat ?? ""}
                showActivity={!(slot?.readOnly ?? false)}
              />
            </NoteMenuProvider>
          )}
        </div>
      </div>
    </main>
  );
}

/** The home while the route below it loads: the same frame and placeholders. */
export function HomeScreenSkeleton() {
  return (
    <main className="relative flex min-h-0 flex-1 flex-col overflow-hidden">
      <div className="min-h-0 flex-1 px-3 pt-[calc(var(--wsd-top-inset)+4.5rem)] sm:px-4 md:px-6">
        <div className="mx-auto w-full max-w-5xl" aria-busy="true">
          <HomeSkeleton />
        </div>
      </div>
    </main>
  );
}
