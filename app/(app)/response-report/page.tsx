import { redirect } from "next/navigation";

// The Response Report is part of Client Watch since Dec 14, 2026 (Tom: "Build
// it all"). Kept so bookmarks and links in emails already sent still land in
// the right place, with the tab they asked for.
export default async function ResponseReportPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string; tab?: string }>;
}) {
  const { status, tab } = await searchParams;
  const query = new URLSearchParams();
  if (status) query.set("status", status);
  if (tab) query.set("tab", tab);
  const rest = query.toString();
  redirect(rest ? `/client-watch?${rest}` : "/client-watch");
}
