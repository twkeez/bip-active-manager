import { redirect } from "next/navigation";

// Follow-ups are a tab of the Response Report since 2026-10-29, and of Client
// Watch since Dec 14, 2026. Kept so links
// in emails already sent still land in the right place.
export default function FollowupsPage() {
  redirect("/client-watch?tab=followups");
}
