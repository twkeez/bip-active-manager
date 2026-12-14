import type { SupabaseClient } from "@supabase/supabase-js";
import { fetchAllRows } from "@/lib/data-integrity/fetch-all";
import { fetchPlaceSnapshot } from "@/lib/dataforseo/reputation";
import { getDataForSeoConfig } from "@/lib/env";
import { isReputationClient } from "@/lib/gbp/reputation-only";
import { compareListings, searchMaps, toListings } from "@/lib/website-audit/competitors";
import type { CompetitorListing } from "@/lib/website-audit/types";

// Review Pulse: the vets Google Maps shows near a practice for "veterinarian",
// with their rating and review count. One Maps search per check (about 0.2¢);
// the first check also looks up the practice's map location (about 0.5¢) and
// later checks reuse it. Reuses the Website & AI Audit's Maps code.

const FEATURE = "Review Pulse: nearby competitors";
const SEARCH = "veterinarian";

export type CompetitorCheck = {
  clientId: number;
  checkedAt: string;
  yourPosition: number | null;
  listings: CompetitorListing[];
  error: string | null;
};

type Config = { login: string; password: string };
type CheckRow = { client_id: number; checked_at: string; latitude: number | null; longitude: number | null; your_position: number | null; listings: CompetitorListing[] | null; error: string | null };

/** Check one practice and store the result (a failed check is stored too, with its error). */
export async function checkPracticeCompetitors(
  admin: SupabaseClient,
  client: { id: number; google_place_id: string | null },
  config: Config,
  known?: { latitude: number; longitude: number } | null,
): Promise<{ ok: boolean; error: string | null }> {
  const placeId = (client.google_place_id ?? "").trim();
  let cost = 0;
  let at = known ?? null;
  let error: string | null = null;
  let yourPosition: number | null = null;
  let listings: CompetitorListing[] = [];

  if (!placeId) error = "No Google Place ID.";
  if (!error && !at) {
    const snap = await fetchPlaceSnapshot(config, placeId, FEATURE);
    if (!snap.ok) error = `Could not read the practice's Google listing: ${snap.error}`;
    else {
      cost += snap.cost;
      const { latitude, longitude } = snap.snapshot;
      if (latitude == null || longitude == null) error = "Google gave no map location for the practice's listing.";
      else at = { latitude, longitude };
    }
  }
  if (!error && at) {
    const got = await searchMaps(config, SEARCH, at, FEATURE);
    cost += got.cost;
    if (!got.ok) error = `Google Maps search failed: ${got.error ?? "unknown error"}`;
    else {
      const compared = compareListings("vet", toListings(got.items, { placeId, domain: "", ...at }));
      yourPosition = compared.yourPosition;
      listings = compared.listings;
      if (listings.length === 0) error = "Google Maps showed no other vets nearby.";
    }
  }

  const { error: saveError } = await admin.from("review_competitor_checks").insert({
    client_id: client.id,
    search: SEARCH,
    latitude: at?.latitude ?? null,
    longitude: at?.longitude ?? null,
    your_position: yourPosition,
    listings,
    error,
    cost_usd: Number(cost.toFixed(4)),
  });
  if (saveError) return { ok: false, error: `Could not save the check: ${saveError.message}` };
  return { ok: error == null, error };
}

/** The practice's last known map location, from earlier checks. */
async function knownLocations(admin: SupabaseClient, ids: number[]) {
  const rows = await fetchAllRows<{ client_id: number; latitude: number | null; longitude: number | null }>(
    (from, to) =>
      admin
        .from("review_competitor_checks")
        .select("client_id,latitude,longitude")
        .in("client_id", ids)
        .not("latitude", "is", null)
        .order("id")
        .range(from, to),
    "competitor check locations",
  );
  const map = new Map<number, { latitude: number; longitude: number }>();
  for (const r of rows) map.set(r.client_id, { latitude: r.latitude as number, longitude: r.longitude as number });
  return map;
}

/** Check one practice now (the "Check again" button). */
export async function checkOnePractice(admin: SupabaseClient, clientId: number) {
  const config = getDataForSeoConfig();
  if (!config) return { ok: false, error: "DataForSEO is not configured." };
  const { data: c, error } = await admin.from("clients").select("id,orm,google_place_id").eq("id", clientId).maybeSingle();
  if (error) return { ok: false, error: error.message };
  if (!c || !isReputationClient(c.orm as string | null)) return { ok: false, error: "Not a reputation (ORM) client." };
  const known = (await knownLocations(admin, [clientId])).get(clientId) ?? null;
  return checkPracticeCompetitors(admin, c as { id: number; google_place_id: string | null }, config, known);
}

export type CompetitorRunSummary = { clients: number; checked: number; failed: number; results: Array<{ clientId: number; name: string; ok: boolean; error: string | null }> };

/** Monthly: every ORM practice with a Place ID. */
export async function checkAllCompetitors(admin: SupabaseClient): Promise<CompetitorRunSummary> {
  const config = getDataForSeoConfig();
  if (!config) throw new Error("DataForSEO is not configured (DATAFORSEO_LOGIN / DATAFORSEO_PASSWORD).");
  const all = await fetchAllRows<{ id: number; account_name: string; orm: string | null; google_place_id: string | null }>(
    (from, to) => admin.from("clients").select("id,account_name,orm,google_place_id").is("hidden_at", null).order("id").range(from, to),
    "clients",
  );
  const clients = all.filter((c) => isReputationClient(c.orm) && (c.google_place_id ?? "").trim());
  const known = await knownLocations(admin, clients.map((c) => c.id));
  const summary: CompetitorRunSummary = { clients: clients.length, checked: 0, failed: 0, results: [] };
  for (const c of clients) {
    const r = await checkPracticeCompetitors(admin, c, config, known.get(c.id) ?? null);
    summary.results.push({ clientId: c.id, name: c.account_name, ok: r.ok, error: r.error });
    if (r.ok) summary.checked += 1;
    else summary.failed += 1;
  }
  return summary;
}

/** The latest check for one practice (or null if never checked). */
export async function loadCompetitorCheck(
  supabase: SupabaseClient,
  clientId: number,
): Promise<{ ok: true; check: CompetitorCheck | null } | { ok: false; error: string }> {
  const { data, error } = await supabase
    .from("review_competitor_checks")
    .select("client_id,checked_at,latitude,longitude,your_position,listings,error")
    .eq("client_id", clientId)
    .order("checked_at", { ascending: false })
    .limit(1);
  if (error) return { ok: false, error: error.message };
  const r = (data?.[0] ?? null) as CheckRow | null;
  if (!r) return { ok: true, check: null };
  return { ok: true, check: { clientId: r.client_id, checkedAt: r.checked_at, yourPosition: r.your_position, listings: r.listings ?? [], error: r.error } };
}

export type RankRow = { name: string; rating: number | null; reviewCount: number | null; miles: number | null; isYou: boolean };

/** The practice among nearby vets, most reviews first, with where it places on reviews and rating. */
export function rankNearby(you: { name: string; rating: number | null; reviewCount: number | null }, listings: CompetitorListing[]) {
  const others = listings.filter((l) => !l.isYou);
  const rows: RankRow[] = [
    { name: you.name, rating: you.rating, reviewCount: you.reviewCount, miles: 0, isYou: true },
    ...others.map((l) => ({ name: l.name, rating: l.rating, reviewCount: l.reviewCount, miles: l.miles, isYou: false })),
  ].sort((a, b) => (b.reviewCount ?? -1) - (a.reviewCount ?? -1) || (b.rating ?? 0) - (a.rating ?? 0));
  const place = (better: number) => better + 1;
  const reviewsPlace = you.reviewCount == null ? null : place(others.filter((l) => (l.reviewCount ?? -1) > you.reviewCount!).length);
  const ratingPlace = you.rating == null ? null : place(others.filter((l) => (l.rating ?? 0) > you.rating!).length);
  const rated = others.filter((l) => l.rating != null).map((l) => l.rating as number);
  const avgRating = rated.length ? rated.reduce((s, x) => s + x, 0) / rated.length : null;
  const counted = others.filter((l) => l.reviewCount != null).map((l) => l.reviewCount as number);
  const avgReviews = counted.length ? counted.reduce((s, x) => s + x, 0) / counted.length : null;
  return { rows, of: others.length + 1, reviewsPlace, ratingPlace, avgRating, avgReviews };
}
