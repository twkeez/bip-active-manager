import { NextResponse } from "next/server";
import { requireSignedIn } from "@/lib/auth/guard";
import { fetchAllRows } from "@/lib/data-integrity/fetch-all";
import { isReputationClient } from "@/lib/gbp/reputation-only";
import { rejectUnlessClientVisible } from "@/lib/reporting/client-access";
import { computeReviewPace, reviewLinkForPlace, type CountReading } from "@/lib/reviews/pace";

/**
 * The Reviews tab for one ORM client: rating, review count, review pace and
 * the review link.
 *
 * Built only from the nightly Business Profile readings already stored in
 * client_gbp_snapshots, so it calls no outside API and costs nothing extra.
 * Read-only. Any signed-in person may read a client they can see.
 */

type ClientFields = { id: number; account_name: string; public_name: string | null; orm: string | null; google_place_id: string | null };
type SnapshotRow = { id: number; created_at: string; rating: number | string | null; user_ratings_total: number | null };

export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  const auth = await requireSignedIn();
  if ("response" in auth) return auth.response;
  const clientId = Number((await context.params).id);
  if (!Number.isInteger(clientId) || clientId <= 0) return NextResponse.json({ error: "Invalid client ID" }, { status: 400 });

  const rejected = await rejectUnlessClientVisible(auth.supabase, clientId);
  if (rejected) return rejected;

  const { data: client, error } = await auth.supabase
    .from("clients")
    .select("id,account_name,public_name,orm,google_place_id")
    .eq("id", clientId)
    .single<ClientFields>();
  if (error || !client) {
    return NextResponse.json({ error: `Could not read the client: ${error?.message ?? "not found"}` }, { status: 500 });
  }
  if (!isReputationClient(client.orm)) {
    return NextResponse.json({ error: "Reviews are tracked for reputation (ORM) clients only." }, { status: 409 });
  }
  const placeId = (client.google_place_id ?? "").trim();
  if (!placeId) {
    return NextResponse.json({ error: "This client has no Google Place ID, so its reviews can't be tracked. Add it under Edit." }, { status: 409 });
  }

  let rows: SnapshotRow[];
  try {
    rows = await fetchAllRows<SnapshotRow>(
      (from, to) =>
        auth.supabase
          .from("client_gbp_snapshots")
          .select("id,created_at,rating,user_ratings_total")
          .eq("client_id", clientId)
          .eq("run_status", "completed")
          .not("user_ratings_total", "is", null)
          .order("created_at", { ascending: true })
          .order("id", { ascending: true })
          .range(from, to),
      "Business Profile readings",
    );
  } catch (readError) {
    return NextResponse.json({ error: readError instanceof Error ? readError.message : "Could not read the readings." }, { status: 503 });
  }

  const readings: CountReading[] = rows.map((r) => ({
    at: r.created_at,
    rating: r.rating == null ? null : Number(r.rating),
    count: Number(r.user_ratings_total),
  }));

  return NextResponse.json({
    client: { id: client.id, name: (client.public_name ?? "").trim() || client.account_name, orm: client.orm },
    placeId,
    reviewLink: reviewLinkForPlace(placeId),
    pace: computeReviewPace(readings),
  });
}
