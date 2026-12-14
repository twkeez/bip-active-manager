import { notFound, redirect } from "next/navigation";
import PoobahDetailView from "@/components/poobah/poobah-detail-view";
import { statusFreshness } from "@/lib/poobah/freshness";
import { getWatch } from "@/lib/poobah/store";
import { PoobahError, todayEastern } from "@/lib/poobah/validate";
import { loadWatchViewer, mayUseClient } from "@/lib/poobah/viewer";
import { loadClientWaiting } from "@/lib/poobah/waiting";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

/** One client's Client Watch page. Admins: any. Anyone else: their own clients only. */
export default async function ClientWatchNotebookPage({ params }: { params: Promise<{ id: string }> }) {
  const supabase = await createClient();
  const viewer = await loadWatchViewer(supabase);
  const { id } = await params;
  if (!viewer) redirect(`/login?next=/client-watch/${encodeURIComponent(id)}`);
  const watchId = Number(id);
  if (!Number.isInteger(watchId) || watchId <= 0) notFound();
  const admin = createAdminClient();
  const detail = await getWatch(admin, watchId).catch((error: unknown) => {
    if (error instanceof PoobahError && error.status === 404) notFound();
    throw error;
  });
  // A 404, not a refusal, so the page says nothing about other people's clients.
  if (!mayUseClient(viewer, detail.watch.client_id)) notFound();
  const waiting = detail.watch.client_id != null ? await loadClientWaiting(admin, detail.watch.client_id) : null;
  const current = detail.statuses[0] ?? null;
  const freshness = statusFreshness(current?.set_at ?? null, detail.log[0]?.entry_date ?? null);
  return <PoobahDetailView detail={detail} today={todayEastern()} waiting={waiting} freshness={freshness} />;
}
