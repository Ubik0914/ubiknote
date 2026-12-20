"use client";

import {
  ArchiveIcon,
  FolderMoveIcon,
  FolderPlusIcon,
  PencilIcon,
  PlusIcon,
  TrashIcon,
  UnarchiveIcon,
} from "@/components/file-tree-icons";
import { CopyIcon, GlobeIcon, LinkIcon } from "@/components/workspace-icons";
import { type PopupMenuItem } from "@/components/popup-menu";
import { type Translate } from "@/components/i18n";
import { isArchived } from "@/lib/workspace/archive";
import type { TreeNode } from "@/lib/workspace/tree";

// ─── context menu items ───────────────────────────────────────────────────────

// Maps a tree node to the shared PopupMenu's data model. Directories carry an
// extra "New note" / "フォルダを追加" pair; both kinds end with a destructive
// action separated from the rest.
export function contextMenuItems(
  node: TreeNode,
  onAction: (action: string, node: TreeNode) => void,
  t: Translate,
  archiveFolder: string,
  // A folder row has its own "+" (the creation sheet) wherever the tree is
  // given one, and that is the one way to make things: its "⋯" then holds
  // only what can be done to the folder itself.
  hasAddButton: boolean,
  // What the workspace publishes (#867), or null where it cannot publish.
  publish: { notes: string[]; folders: string[] } | null = null,
): PopupMenuItem[] {
  // Archive sits directly above Delete — the same reach, but reversible. Where
  // the file lives is what makes it archived, so an item already under
  // `Archive/` offers the way back instead. The archive folder itself gets
  // neither: it has nowhere to go and no origin to return to.
  const archived = isArchived(node.path, archiveFolder);
  const isArchiveRoot = node.path === archiveFolder;
  const dir = node.type === "dir";
  const archiveItem: PopupMenuItem[] = isArchiveRoot
    ? []
    : [
        archived
          ? {
              key: "unarchive",
              icon: <UnarchiveIcon />,
              label: t(dir ? "tree.unarchiveFolder" : "tree.unarchive"),
              separatorBefore: true,
              onSelect: () => onAction("unarchive", node),
            }
          : {
              key: "archive",
              icon: <ArchiveIcon />,
              label: t(dir ? "tree.archiveFolder" : "tree.archive"),
              separatorBefore: true,
              onSelect: () => onAction("archive", node),
            },
      ];

  // The row as something to paste elsewhere. A folder gets the path only: it
  // is a place in the tree, not a page, so there is no address to copy.
  const copyPath: PopupMenuItem = {
    key: "copy-path",
    icon: <CopyIcon />,
    label: t("copy.path"),
    separatorBefore: true,
    onSelect: () => onAction("copy-path", node),
  };
  const copyItems: PopupMenuItem[] = dir
    ? [copyPath]
    : [
        {
          key: "copy-url",
          icon: <LinkIcon />,
          label: t("copy.url"),
          separatorBefore: true,
          onSelect: () => onAction("copy-url", node),
        },
        { ...copyPath, separatorBefore: false },
      ];

  const publishItems: PopupMenuItem[] = !publish
    ? []
    : dir
      ? [
          publish.folders.includes(node.path)
            ? { key: "unpublish", icon: <GlobeIcon />, label: t("tree.unpublishFolder"), separatorBefore: true, onSelect: () => onAction("unpublish-folder", node) }
            : { key: "publish", icon: <GlobeIcon />, label: t("tree.publishFolder"), separatorBefore: true, onSelect: () => onAction("publish-folder", node) },
        ]
      : /\.(md|markdown)$/i.test(node.path)
        ? [
            publish.notes.includes(node.path)
              ? { key: "unpublish", icon: <GlobeIcon />, label: t("tree.unpublish"), separatorBefore: true, onSelect: () => onAction("unpublish-note", node) }
              : { key: "publish", icon: <GlobeIcon />, label: t("tree.publish"), separatorBefore: true, onSelect: () => onAction("publish-note", node) },
          ]
        : [];

  if (dir) {
    return [
      ...(hasAddButton
        ? []
        : [
            { key: "new-note", icon: <PlusIcon />, label: t("tree.newNote"), onSelect: () => onAction("new-note", node) },
            { key: "new-folder", icon: <FolderPlusIcon />, label: t("tree.newFolder"), onSelect: () => onAction("new-folder", node) },
          ]),
      { key: "rename", icon: <PencilIcon />, label: t("tree.rename"), onSelect: () => onAction("rename", node) },
      { key: "move", icon: <FolderMoveIcon />, label: t("tree.moveFolder"), onSelect: () => onAction("move", node) },
      ...copyItems,
      ...publishItems,
      ...archiveItem,
      { key: "delete-folder", icon: <TrashIcon />, label: t("tree.deleteFolder"), danger: true, onSelect: () => onAction("delete-folder", node) },
    ];
  }
  return [
    { key: "rename", icon: <PencilIcon />, label: t("tree.rename"), onSelect: () => onAction("rename", node) },
    { key: "move", icon: <FolderMoveIcon />, label: t("tree.move"), onSelect: () => onAction("move", node) },
    ...copyItems,
    ...publishItems,
    ...archiveItem,
    { key: "delete-file", icon: <TrashIcon />, label: t("tree.delete"), danger: true, onSelect: () => onAction("delete-file", node) },
  ];
}
