import { LocalNote } from "@/components/local/local-note";
import { localDraftFromQuery } from "@/lib/workspace/local-draft";

// New local note — the browser-only counterpart of /workspace/[owner]/[repo]/new.
// NoteView's draft flow (saveDraft) writes to IndexedDB, so nothing here
// touches the network. What the query asks for is worked out in
// lib/workspace/local-draft.ts, shared with the offline shell.
export default async function LocalNewPage({
  searchParams,
}: PageProps<"/local/new">) {
  const draft = localDraftFromQuery(await searchParams);
  return (
    <LocalNote
      path={draft.path}
      isDraft
      inbox={draft.inbox}
      template={draft.template}
      seedType={draft.type}
    />
  );
}
