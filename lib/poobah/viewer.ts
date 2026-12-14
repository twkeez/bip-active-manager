import type { SupabaseClient } from "@supabase/supabase-js";
import { getProfile } from "@/lib/auth/profile";
import { fetchAllRows } from "@/lib/data-integrity/fetch-all";
import { PoobahError } from "./validate";

/**
 * Who is looking at Client Watch, and which clients they may see.
 *
 * Since Dec 14, 2026 (Tom: "Build it all", from the merge plan) the team uses
 * Client Watch too. Admins see and edit every notebook, including ones not
 * linked to a client. Anyone else sees and edits the notebooks of the clients
 * the clients table shows them: their own, from the Master Sheet's Strategist
 * column. That list is read with their own session, so the table's rule
 * decides, the same way as the client report routes
 * (lib/reporting/client-access.ts).
 *
 * The Claude connector is separate and stays admins only (app/api/mcp).
 */
export type WatchViewer = {
  userId: string;
  email: string;
  isAdmin: boolean;
  /** Null for admins (every client). */
  clientIds: Set<number> | null;
};

export async function loadWatchViewer(supabase: SupabaseClient): Promise<WatchViewer | null> {
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user?.email) return null;
  const profile = await getProfile(supabase);
  if (profile?.role === "admin") return { userId: user.id, email: user.email, isAdmin: true, clientIds: null };
  const rows = await fetchAllRows<{ id: number }>(
    (from, to) => supabase.from("clients").select("id").is("hidden_at", null).order("id").range(from, to),
    "your clients",
  );
  return { userId: user.id, email: user.email, isAdmin: false, clientIds: new Set(rows.map((row) => row.id)) };
}

/** True when this viewer may see and edit the notebook of this client (null = not linked to a client). */
export function mayUseClient(viewer: WatchViewer, clientId: number | null): boolean {
  if (viewer.isAdmin) return true;
  return clientId != null && viewer.clientIds!.has(clientId);
}

/** Throws a 404 (not a 403, so it says nothing about other people's clients) when the viewer may not. */
export function assertMayUseClient(viewer: WatchViewer, clientId: number | null): void {
  if (!mayUseClient(viewer, clientId)) {
    throw new PoobahError("No such client on your Client Watch, or it isn't one of yours.", 404);
  }
}

/** The client a notebook belongs to, read with the service role. */
export async function clientOfWatch(admin: SupabaseClient, watchId: number): Promise<number | null> {
  const { data, error } = await admin.from("poobah_watches").select("client_id").eq("id", watchId).maybeSingle();
  if (error) throw new PoobahError(`Could not read the notebook: ${error.message}`, 500);
  if (!data) throw new PoobahError(`No notebook has id ${watchId}.`, 404);
  return (data as { client_id: number | null }).client_id;
}

/** The client an open item's notebook belongs to. */
export async function clientOfItem(admin: SupabaseClient, itemId: number): Promise<number | null> {
  const { data, error } = await admin.from("poobah_items").select("watch_id").eq("id", itemId).maybeSingle();
  if (error) throw new PoobahError(`Could not read the item: ${error.message}`, 500);
  if (!data) throw new PoobahError(`No open item has id ${itemId}.`, 404);
  return clientOfWatch(admin, (data as { watch_id: number }).watch_id);
}
