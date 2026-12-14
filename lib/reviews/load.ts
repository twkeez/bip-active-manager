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
        .is("hidden_at", null)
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

export type PulseAlert = {
  id: number;
  clientId: number;
  kind: "bad_review" | "rating_drop";
  rating: number | null;
  reviewText: string | null;
  reviewer: string | null;
  reviewedAt: string | null;
  ratingBefore: number | null;
  ratingAfter: number | null;
  suggestedReply: string | null;
  emailedAt: string | null;
  emailError: string | null;
  createdAt: string;
};

type AlertDbRow = {
  id: number;
  client_id: number;
  kind: "bad_review" | "rating_drop";
  rating: number | null;
  review_text: string | null;
  reviewer: string | null;
  reviewed_at: string | null;
  rating_before: number | string | null;
  rating_after: number | string | null;
  suggested_reply: string | null;
  emailed_at: string | null;
  email_error: string | null;
  created_at: string;
};

/** Review Pulse alerts from the last `days` days, newest first; one client or all. */
export async function loadPulseAlerts(
  supabase: SupabaseClient,
  days: number,
  clientId?: number,
): Promise<{ ok: true; alerts: PulseAlert[] } | { ok: false; error: string }> {
  const sinceIso = new Date(Date.now() - days * 86_400_000).toISOString();
  try {
    const rows = await fetchAllRows<AlertDbRow>((from, to) => {
      let q = supabase
        .from("review_alerts")
        .select("id,client_id,kind,rating,review_text,reviewer,reviewed_at,rating_before,rating_after,suggested_reply,emailed_at,email_error,created_at")
        .gte("created_at", sinceIso);
      if (clientId != null) q = q.eq("client_id", clientId);
      return q.order("id", { ascending: false }).range(from, to);
    }, "review alerts");
    return {
      ok: true,
      alerts: rows.map((r) => ({
        id: r.id,
        clientId: r.client_id,
        kind: r.kind,
        rating: r.rating,
        reviewText: r.review_text,
        reviewer: r.reviewer,
        reviewedAt: r.reviewed_at,
        ratingBefore: r.rating_before == null ? null : Number(r.rating_before),
        ratingAfter: r.rating_after == null ? null : Number(r.rating_after),
        suggestedReply: r.suggested_reply,
        emailedAt: r.emailed_at,
        emailError: r.email_error,
        createdAt: r.created_at,
      })),
    };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) };
  }
}
