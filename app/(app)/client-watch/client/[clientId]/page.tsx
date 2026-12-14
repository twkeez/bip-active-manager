import { notFound, redirect } from "next/navigation";
import StartNotes from "@/components/poobah/start-notes";
import { loadClientWaiting } from "@/lib/poobah/waiting";
import { loadWatchViewer, mayUseClient } from "@/lib/poobah/viewer";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

/**
 * A Master Sheet client with no Client Watch page yet. Its Basecamp waiting
 * info shows right away; the page itself is made the first time someone
 * writes a status, so nobody has to "add" a client first.
 */
export default async function ClientWatchStartPage({ params }: { params: Promise<{ clientId: string }> }) {
  const supabase = await createClient();
  const viewer = await loadWatchViewer(supabase);
  const { clientId: raw } = await params;
  if (!viewer) redirect(`/login?next=/client-watch/client/${encodeURIComponent(raw)}`);
  const clientId = Number(raw);
  if (!Number.isInteger(clientId) || clientId <= 0 || !mayUseClient(viewer, clientId)) notFound();

  const admin = createAdminClient();
  const [watch, client] = await Promise.all([
    admin.from("poobah_watches").select("id").eq("client_id", clientId).maybeSingle(),
    admin.from("clients").select("id,account_name,public_name").eq("id", clientId).is("hidden_at", null).maybeSingle(),
  ]);
  if (watch.error) throw new Error(`Could not read Client Watch: ${watch.error.message}`);
  if (watch.data) redirect(`/client-watch/${(watch.data as { id: number }).id}`);
  if (client.error) throw new Error(`Could not read the client: ${client.error.message}`);
  if (!client.data) notFound();
  const row = client.data as { id: number; account_name: string | null; public_name: string | null };
  const name = row.public_name?.trim() || row.account_name?.trim() || `Client ${row.id}`;

  const waiting = await loadClientWaiting(admin, clientId);
  return <StartNotes clientId={clientId} name={name} waiting={waiting} />;
}
