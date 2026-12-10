import type { SupabaseClient } from "@supabase/supabase-js";
import { fetchAllRows } from "@/lib/data-integrity/fetch-all";
import { isReputationClient } from "@/lib/gbp/reputation-only";
import { computeReviewPace, reviewLinkForPlace, type CountReading, type ReviewPace } from "@/lib/reviews/pace";

// Review Pulse data: every ORM client the caller can see, with its review pace
// worked out from the nightly Business Profile readings (client_gbp_snapshots).
// Reads with the caller's own session, so the clients table's rule decides
// whose clients appear. Calls no outside API.

export type PulseClient = {
  id: number;
  name: string;
  city: string | null;
  state: string | null;
  strategist: string | null;
  placeId: string | null;
  reviewLink: string | null;
  pace: ReviewPace;
};

type ClientFields = {
  id: number;
  account_name: string;
  public_name: string | null;
  orm: string | null;
  google_place_id: string | null;
  city: string | null;
  state: string | null;
  marketing_strategist: string | null;
};
type SnapshotRow = { id: number; client_id: number; created_at: string; rating: number | string | null; user_ratings_total: number | null };

export async function loadPulseClients(supabase: SupabaseClient, now: Date = new Date()): Promise<PulseClient[]> {
  const clients = await fetchAllRows<ClientFields>(
    (from, to) =>
      supabase
        .from("clients")
        .select("id,account_name,public_name,orm,google_place_id,city,state,marketing_strategist")
        .order("id")
        .range(from, to),
    "clients",
  );
  const orm = clients.filter((c) => isReputationClient(c.orm));
  if (orm.length === 0) return [];

  const rows = await fetchAllRows<SnapshotRow>(
    (from, to) =>
      supabase
        .from("client_gbp_snapshots")
        .select("id,client_id,created_at,rating,user_ratings_total")
        .in("client_id", orm.map((c) => c.id))
        .eq("run_status", "completed")
        .not("user_ratings_total", "is", null)
        .order("id")
        .range(from, to),
    "Business Profile readings",
  );
  const byClient = new Map<number, CountReading[]>();
  for (const r of rows) {
    const list = byClient.get(r.client_id) ?? [];
    list.push({ at: r.created_at, rating: r.rating == null ? null : Number(r.rating), count: Number(r.user_ratings_total) });
    byClient.set(r.client_id, list);
  }

  return orm
    .map((c) => {
      const placeId = (c.google_place_id ?? "").trim() || null;
      return {
        id: c.id,
        name: (c.public_name ?? "").trim() || c.account_name,
        city: (c.city ?? "").trim() || null,
        state: (c.state ?? "").trim() || null,
        strategist: (c.marketing_strategist ?? "").trim() || null,
        placeId,
        reviewLink: placeId ? reviewLinkForPlace(placeId) : null,
        pace: computeReviewPace(byClient.get(c.id) ?? [], now),
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name));
}
