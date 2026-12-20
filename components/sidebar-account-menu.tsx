"use client";

import { useRouter } from "next/navigation";
import {
  useCallback,
  useRef,
  type Dispatch,
  type SetStateAction,
} from "react";

import {
  FolderWorkspaceIcon,
  LocalWorkspaceIcon,
  SettingsIcon,
  SwitchWorkspaceIcon,
} from "@/components/workspace-icons";
import { useT } from "@/components/i18n";
import { SidebarRiseMenu } from "@/components/sidebar-rise-menu";
import { useToast } from "@/components/toast";
import {
  connectFolder,
  disconnectFolder,
  forgetBackendChoice,
  isFolderPickerSupported,
  openRememberedFolder,
  reconnectFolder,
} from "@/lib/workspace/local-store";
import { otherFolders } from "@/lib/workspace/local-store-choice";
import { useLocalBackendInfo } from "@/components/use-local-backend";

type AccountUser = {
  name?: string | null;
  image?: string | null;
};

// The keyboard highlight is the hover highlight: the arrow keys move focus
// through these, so a focused entry has to look like the one Enter will pick.
// As tall as the account row below them, which is the row this menu grows out
// of: 52px on a desktop, 60 on a phone. They were 36 — a stack of thin rows
// hanging off a tall one, reading as a different kind of thing from the row
// that opened them. The padding is what makes up the difference, because the
// two have different content (a 24px avatar there, a 20px line of text here).
const itemClass =
  "flex w-full items-center gap-2 px-3 py-5 text-sm text-ink-soft hover:bg-fill focus:bg-fill focus:outline-none md:py-4";

/**
 * Sidebar-footer account button + dropdown. The popup mechanics (open/close
 * animation, portal, click-outside, roving focus) live in SidebarRiseMenu, the
 * one component shared with the toolbar's "⋯" menu; this supplies the account
 * row and the workspace/account entries.
 *
 * Works for both workspaces: the GitHub workspace names the signed-in account
 * and links out to it; the local workspace names the folder it is in, or says
 * browser storage. Either way the menu is about *where you are working* — the
 * other workspace, the other folder, the other store — and the one way out to
 * Settings, which is where how-the-app-behaves lives.
 */
export function SidebarAccountMenu({
  user,
  local = false,
  open,
  setOpen,
  onOpenSettings,
  onSwitchWorkspace,
}: {
  user?: AccountUser;
  /** True when this is the browser-only local workspace (no GitHub account). */
  local?: boolean;
  open: boolean;
  setOpen: Dispatch<SetStateAction<boolean>>;
  onOpenSettings: () => void;
  /** Opens the ⌘⇧M workspace switcher — the menu's one way out of here. */
  onSwitchWorkspace: () => void;
}) {
  const menuRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const t = useT();
  const toastCtx = useToast();
  const router = useRouter();
  const backend = useLocalBackendInfo();
  // A note open from one backend could exist (with different content, or not
  // at all) under the other — leaving it open across a switch risks a stale
  // edit buffer getting saved over whatever's really at that path now. The
  // workspace root is always valid for either backend, so land there instead.
  const leaveOpenNote = useCallback(() => {
    if (local) router.push("/local");
  }, [local, router]);
  // A linked real folder gets its own name in the trigger, so it's visible at
  // a glance which workspace (browser storage vs. an actual folder on disk) is
  // open — otherwise the generic "Local workspace" label.
  const label = local
    ? (backend.kind === "fs" ? backend.folderName : null) ?? t("shell.localWorkspace")
    : (user?.name ?? t("shell.account"));

  const handleConnectFolder = useCallback(async () => {
    // The button is always shown (a browser that lacks this entirely — Safari,
    // Firefox, mobile, or a Chromium browser like Brave that disables it on
    // purpose — is common enough that hiding the option outright just reads as
    // "the feature doesn't exist" with no way to find out why). Route those
    // browsers to the doc that explains it instead of silently doing nothing.
    if (!isFolderPickerSupported()) {
      setOpen(false);
      router.push("/docs/limits#対応ブラウザ");
      return;
    }
    try {
      await connectFolder();
      setOpen(false);
      leaveOpenNote();
    } catch (err) {
      // The user closing the picker without choosing anything isn't an error.
      if (err instanceof DOMException && err.name === "AbortError") return;
      toastCtx?.toast(
        "error",
        err instanceof Error ? err.message : "Couldn't open that folder",
      );
    }
  }, [setOpen, toastCtx, leaveOpenNote, router]);

  const handleReconnectFolder = useCallback(async () => {
    const ok = await reconnectFolder().catch(() => false);
    if (ok) {
      setOpen(false);
      leaveOpenNote();
    } else {
      toastCtx?.toast("error", "Couldn't reconnect — try opening the folder again.");
    }
  }, [setOpen, toastCtx, leaveOpenNote]);

  const handleOpenRemembered = useCallback(
    async (id: string) => {
      const ok = await openRememberedFolder(id).catch(() => false);
      if (ok) {
        setOpen(false);
        leaveOpenNote();
      } else {
        toastCtx?.toast("error", "Couldn't open that folder — try opening it again.");
      }
    },
    [setOpen, toastCtx, leaveOpenNote],
  );

  const handleDisconnectFolder = useCallback(async () => {
    await disconnectFolder();
    setOpen(false);
    leaveOpenNote();
  }, [setOpen, leaveOpenNote]);

  // Put the workspace back in front of the storage picker. Neither store's
  // contents are touched — this only forgets which one was picked — so it is
  // the way back to "a folder on disk" for anyone who answered "browser
  // storage" once and meant it only for that day.
  const handleChooseStorage = useCallback(async () => {
    await forgetBackendChoice();
    setOpen(false);
    leaveOpenNote();
  }, [setOpen, leaveOpenNote]);

  // The footer's box drives the panel's width and where its bottom edge sits
  // (flush to the footer's top), so the menu lines up with the row below it.
  const getAnchorRect = useCallback(
    () =>
      menuRef.current?.parentElement?.getBoundingClientRect() ??
      triggerRef.current?.getBoundingClientRect() ??
      null,
    [],
  );

  // The account row — the trigger. It stays put in the footer whether the menu
  // is open or closed; only the items panel above it animates. Nothing is
  // swapped or duplicated, so there is nothing to flicker on close.
  const accountRow = (
    <button
      ref={triggerRef}
      type="button"
      aria-haspopup="menu"
      aria-expanded={open}
      onClick={() => setOpen((v) => !v)}
      // Fills the footer panel it sits in, which is why the padding that used
      // to be on that panel is here instead: the hover highlight is this
      // element's own background, so anything outside it is a part of the
      // panel that looks like the control and does not behave like one. The
      // numbers are the two added together, unchanged — 8px of panel plus
      // 10px of row on a phone, 8 plus 6 on a desktop.
      //
      // Square, because the panel is what rounds (and clips) the top corners
      // while the menu is closed. At the bottom it is the screen edge on a
      // phone, where the home indicator is, so that side takes the larger of
      // its own padding and the inset.
      className="flex w-full items-center gap-2 px-2 pt-4.5 pb-[max(1.125rem,var(--wsd-safe-bottom))] text-left hover:bg-fill/60 md:touch:min-h-11 md:pt-3.5 md:pb-3.5"
    >
      {local ? (
        <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-zinc-200 text-ink-detail dark:bg-zinc-700">
          {backend.kind === "fs" ? <FolderWorkspaceIcon /> : <LocalWorkspaceIcon />}
        </span>
      ) : user?.image ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={user.image} alt="" className="h-6 w-6 shrink-0 rounded-full" />
      ) : (
        <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-zinc-200 text-xs dark:bg-zinc-700">
          {label[0] ?? "?"}
        </span>
      )}
      <span className="min-w-0 truncate text-xs text-ink-soft">
        {label}
      </span>
    </button>
  );

  return (
    <div ref={menuRef} className="relative order-1 min-w-0 flex-1">
      {accountRow}

      <SidebarRiseMenu
        open={open}
        setOpen={setOpen}
        direction="up"
        getAnchorRect={getAnchorRect}
        ignoreRef={menuRef}
        triggerRef={triggerRef}
        label={t("shell.account")}
      >
        {/* One row for leaving this workspace, whichever one it is: the ⌘⇧M
            switcher, which lists the local workspace and every repository
            together and marks the one you are in.

            It replaces two rows that each knew about one destination — "switch
            to the other kind", which could only ever name the other kind, and
            a link out to this repository on github.com. Neither could show you
            your other repository, which is the switch anyone with more than
            two workspaces actually wants.

            The old local→GitHub link had to clear the saved workspace first,
            because it went to "/" and "/" sends you back where you were. This
            goes straight to the workspace picked, so there is nothing to
            forget. */}
        <button
          type="button"
          onClick={() => {
            setOpen(false);
            onSwitchWorkspace();
          }}
          className={itemClass}
        >
          <SwitchWorkspaceIcon />
          {t("profiles.title")}
        </button>

        {/* Whatever the folder the workspace is in right now needs: a way out
            of it, or the one click that gets back into it. Chromium only
            re-grants a lapsed folder permission from a real gesture, which is
            why the second case exists at all. */}
        {local &&
          (backend.kind === "fs" ? (
            <button type="button" onClick={handleDisconnectFolder} className={itemClass}>
              <LocalWorkspaceIcon />
              {t("shell.disconnectFolder")}
            </button>
          ) : backend.pendingReconnectName ? (
            <button type="button" onClick={handleReconnectFolder} className={itemClass}>
              <FolderWorkspaceIcon />
              {t("shell.reconnectFolder", { name: backend.pendingReconnectName })}
            </button>
          ) : null)}

        {/* The folders this browser has already opened, so a second vault is a
            click from here rather than a trip back through the OS dialog —
            which is the whole reason the handles are kept. The one that is
            open now is left out; it is the name on the row below. */}
        {local &&
          otherFolders(backend.folders, backend.folderId).map((folder) => (
            <button
              key={folder.id}
              type="button"
              onClick={() => void handleOpenRemembered(folder.id)}
              className={itemClass}
              title={t("shell.openFolder", { name: folder.name })}
            >
              <FolderWorkspaceIcon />
              <span className="min-w-0 truncate">{folder.name}</span>
            </button>
          ))}

        {/* Always offered, whichever store is open: the way to a folder this
            browser has not seen before. Shown regardless of browser support —
            one that can't do this (Safari, Firefox, Brave, mobile, ...) routes
            to the doc explaining why rather than hiding the option, since a
            vanished menu item gives no way to find out it was ever there (see
            handleConnectFolder). */}
        {local && (
          <button type="button" onClick={handleConnectFolder} className={itemClass}>
            <FolderWorkspaceIcon />
            {backend.folders.length > 0
              ? t("shell.connectAnotherFolder")
              : t("shell.connectFolder")}
          </button>
        )}

        {/* Back to the picker. Distinct from the two above: those switch
            backends, this un-answers the question so both are offered again. */}
        {local && (
          <button type="button" onClick={handleChooseStorage} className={itemClass}>
            <FolderWorkspaceIcon />
            {t("shell.chooseStorage")}
          </button>
        )}

        <button
          type="button"
          onClick={() => {
            onOpenSettings();
            setOpen(false);
          }}
          className={itemClass}
        >
          <SettingsIcon />
          {t("shell.settings")}
        </button>
        {/* Keyboard shortcuts and signing out are in Settings now, under the
            categories — this menu is for where you are working, Settings for
            how the app behaves, and those two were the last of the second kind
            still here. */}
      </SidebarRiseMenu>
    </div>
  );
}
