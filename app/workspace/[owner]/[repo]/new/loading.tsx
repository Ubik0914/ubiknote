import { NoteSkeleton } from "@/components/skeletons";

/** Shown inside the workspace shell while the new-note draft page loads. */
export default function NewNoteLoading() {
  return (
    <main className="flex min-h-0 flex-1 flex-col overflow-hidden">
      <NoteSkeleton />
    </main>
  );
}
