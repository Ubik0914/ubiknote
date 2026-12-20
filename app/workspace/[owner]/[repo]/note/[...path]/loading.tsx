import { NoteSkeleton } from "@/components/skeletons";

/** Shown inside the workspace shell while a note's content loads. */
export default function NoteLoading() {
  return (
    <main className="flex min-h-0 flex-1 flex-col overflow-hidden">
      <NoteSkeleton />
    </main>
  );
}
