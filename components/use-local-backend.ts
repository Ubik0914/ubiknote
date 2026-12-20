"use client";

import { useSyncExternalStore } from "react";

import {
  getBackendInfo,
  onBackendChange,
  type LocalBackendInfo,
} from "@/lib/workspace/local-store";

// Where the local workspace's notes live, as reactive state. Two components
// need it — the storage picker, which asks the question, and the account menu,
// which shows the answer — so the subscription lives here rather than in
// either of them.

// The server render: nothing is chosen and nothing is resolved, which is
// exactly the pre-hydration truth. `resolved: false` keeps the picker from
// flashing on a page that is about to resume a linked folder.
const IDLE_BACKEND_INFO: LocalBackendInfo = {
  kind: "idb",
  folderName: null,
  folderId: null,
  folders: [],
  pendingReconnectName: null,
  chosen: false,
  resolved: false,
};

export function useLocalBackendInfo(): LocalBackendInfo {
  return useSyncExternalStore(onBackendChange, getBackendInfo, () => IDLE_BACKEND_INFO);
}
