// Protocol files in the local workspace: this browser's storage or the linked
// folder, written through the same store the notes use. There is no commit
// history here, so the store has no `history`; the screens say so.

import { sha256Hex } from "@/lib/protocols/model";
import { ProtocolError, type ProtocolStore } from "@/lib/protocols/service";
import { PROTOCOLS_DIR } from "@/lib/workspace/config-dir";
import { deleteFile, getFile, listDirFiles, putFile } from "@/lib/workspace/local-store";

export function localProtocolStore(): ProtocolStore {
  const stale = (path: string) =>
    new ProtocolError("stale", `${path} changed after it was read. Read it again and redo the change.`);

  return {
    async list() {
      const paths = (await listDirFiles(PROTOCOLS_DIR)).filter((p) => p.endsWith(".md"));
      const files = await Promise.all(
        paths.map(async (path) => {
          const content = await getFile(path);
          return content === null ? null : { path, content, rev: await sha256Hex(content) };
        }),
      );
      return files.filter((f): f is { path: string; content: string; rev: string } => f !== null);
    },

    async write(path, content, expectedRev) {
      const current = await getFile(path);
      if (expectedRev === null ? current !== null : current === null || (await sha256Hex(current)) !== expectedRev) {
        throw stale(path);
      }
      await putFile(path, content);
      return { commitSha: null };
    },

    async remove(path, expectedRev) {
      const current = await getFile(path);
      if (current === null || (await sha256Hex(current)) !== expectedRev) throw stale(path);
      await deleteFile(path);
      return { commitSha: null };
    },
  };
}
