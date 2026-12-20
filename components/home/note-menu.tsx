"use client";

// The actions menu for a note listed on the home: right-click on a desktop,
// press and hold on a touch screen — the same two ways a file tree row opens
// its menu, and the same menu. Pin comes first, as the home's own action; what
// follows is the tree's menu for that note (rename, move, copy, archive,
// delete), acting through the tree so it behaves and undoes as it does there.
//
// One provider for the whole home, so a list of a hundred rows holds one menu
// rather than a hundred.

import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from "react";

import { useHeaderSlot } from "@/components/header-slot-context";
import { PinIcon } from "@/components/home/home-icons";
import { useT } from "@/components/i18n";
import { PopupMenu, type PopupMenuItem } from "@/components/popup-menu";
import { useLongPressMenu } from "@/components/use-long-press-menu";
import { isPinned, togglePin } from "@/lib/workspace/home-store";

type RowMenuProps = {
  onContextMenu: (e: React.MouseEvent) => void;
  onTouchStart: (e: React.TouchEvent) => void;
};

const NoteMenuContext = createContext<((path: string) => RowMenuProps) | null>(null);

/** Props that make an element open its note's menu. Null outside the home. */
export function useNoteMenu(): ((path: string) => RowMenuProps) | null {
  return useContext(NoteMenuContext);
}

const noteName = (path: string) => (path.split("/").pop() ?? path).replace(/\.md$/i, "");

export function NoteMenuProvider({
  owner,
  repo,
  children,
}: {
  owner: string;
  repo: string;
  children: ReactNode;
}) {
  const t = useT();
  const slot = useHeaderSlot();
  const [target, setTarget] = useState<string | null>(null);

  const longPress = useLongPressMenu(true, { onMenuOpen: (path) => setTarget(path) });
  const { rowProps } = longPress;
  const bind = useCallback(
    (path: string): RowMenuProps => ({
      onContextMenu: (e) => {
        e.preventDefault();
        // A touch screen fires its own contextmenu around the hold; the hold
        // gesture above is what opens the menu there.
        if (window.matchMedia("(pointer: coarse)").matches) return;
        setTarget(path);
      },
      onTouchStart: rowProps(path, false).onTouchStart,
    }),
    [rowProps],
  );

  const items = useMemo<PopupMenuItem[]>(() => {
    if (!target) return [];
    const pinned = isPinned(owner, repo, target);
    const own: PopupMenuItem = {
      key: "pin",
      icon: <PinIcon filled={pinned} />,
      label: t(pinned ? "home.unpin" : "home.pin"),
      onSelect: () => togglePin(owner, repo, target),
    };
    const tree = slot?.noteMenuItems?.(target) ?? [];
    return [own, ...tree.map((item, i) => (i === 0 ? { ...item, separatorBefore: true } : item))];
  }, [target, owner, repo, slot, t]);

  return (
    <NoteMenuContext.Provider value={bind}>
      {children}
      {target && (
        <PopupMenu
          label={t("tree.actionsFor", { name: noteName(target) })}
          items={items}
          onClose={() => setTarget(null)}
        />
      )}
    </NoteMenuContext.Provider>
  );
}
