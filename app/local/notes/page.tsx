import { redirect } from "next/navigation";

// The old address of the local workspace's notes list, which is its front page
// now (see the GitHub workspace's counterpart).
export default function LocalNotesPage() {
  redirect("/local");
}
