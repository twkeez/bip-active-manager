import type Anthropic from "@anthropic-ai/sdk";
import type { SupabaseClient } from "@supabase/supabase-js";
import { MODELS } from "@/lib/ai/models";
import { anthropicClient } from "@/lib/ai/usage";
import { getReviewTask, postReviewTask, type ReviewRecord } from "@/lib/dataforseo/reputation";
import { fetchAllRows } from "@/lib/data-integrity/fetch-all";
import { sendGmailAs, userIdForEmail } from "@/lib/email/gmail-send";
import { getDataForSeoConfig } from "@/lib/env";
import { isReputationClient } from "@/lib/gbp/reputation-only";
import { alertRecipient } from "@/lib/job-watch/notify";
import {
  alertEmail,
  badReviewKey,
  badReviewsToAlert,
  decidePull,
  ratingDrop,
  ratingDropKey,
  replyPrompt,
  type LatestReading,
  type WatchState,
} from "@/lib/reviews/alerts";

// The nightly review-alerts job (app/api/cron/review-alerts). Runs after the
// Business Profile check. See lib/reviews/alerts.ts for the rules.
//
// Who gets the emails: REVIEW_ALERT_EMAIL, else the job-alert address (Tom).
// Pilot on Tom's inbox first; routing to each strategist is a later step.

const FEATURE = "Review Pulse: new review pulls";
const POLL_MS = 10_000;
/** Stop waiting for DataForSEO well inside the 800s Vercel limit. */
const PULL_DEADLINE_MS = 9 * 60_000;
/** Unsent alerts are retried for this long. */
const RETRY_DAYS = 3;
const FRESH_READING_HOURS = 48;

export type AlertJobOptions = { dryRun?: boolean; clientIds?: number[]; now?: Date };

type ClientRow = { id: number; account_name: string; public_name: string | null; orm: string | null; google_place_id: string | null; marketing_strategist: string | null };
type SnapRow = { id: number; client_id: number; created_at: string; rating: number | string | null; user_ratings_total: number | null };
type StateRow = { client_id: number; last_count: number; last_rating: number | string | null };
type AlertRow = {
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
};

export type ClientOutcome = { clientId: number; name: string; status: "ok" | "skipped" | "failed"; detail: string };
export type AlertJobSummary = {
  dryRun: boolean;
  clients: number;
  pulled: number;
  newReviews: number;
  alertsCreated: number;
  emailed: number;
  failed: number;
  results: ClientOutcome[];
  /** Dry run only: what would have been alerted. */
  preview?: Array<{ clientId: number; name: string; kind: string; rating: number | null; text: string | null; suggestedReply: string | null }>;
};

const num = (v: number | string | null): number | null => (v == null ? null : Number(v));
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

let claude: Anthropic | null = null;
async function suggestReply(practice: string, rating: number, text: string): Promise<string> {
  claude ??= anthropicClient("Review Pulse: suggested replies");
  const message = await claude.messages.create({
    model: MODELS.reviewReply,
    // The model may think first; leave room for that plus a five-sentence reply.
    max_tokens: 3000,
    messages: [{ role: "user", content: replyPrompt(practice, rating, text) }],
  });
  const reply = message.content
    .filter((b): b is Anthropic.Messages.TextBlock => b.type === "text")
    .map((b) => b.text)
    .join("\n")
    .trim();
  if (!reply) throw new Error("Claude returned an empty reply.");
  return reply;
}

export async function runReviewAlerts(admin: SupabaseClient, options: AlertJobOptions = {}): Promise<AlertJobSummary> {
  const now = options.now ?? new Date();
  const dryRun = options.dryRun === true;
  const config = getDataForSeoConfig();
  if (!config) throw new Error("DataForSEO is not configured (DATAFORSEO_LOGIN / DATAFORSEO_PASSWORD).");

  const allClients = await fetchAllRows<ClientRow>(
    (from, to) => admin.from("clients").select("id,account_name,public_name,orm,google_place_id,marketing_strategist").is("hidden_at", null).order("id").range(from, to),
    "clients",
  );
  const clients = allClients.filter(
    (c) => isReputationClient(c.orm) && (c.google_place_id ?? "").trim() && (!options.clientIds || options.clientIds.includes(c.id)),
  );
  const ids = clients.map((c) => c.id);
  const summary: AlertJobSummary = { dryRun, clients: clients.length, pulled: 0, newReviews: 0, alertsCreated: 0, emailed: 0, failed: 0, results: [] };
  if (ids.length === 0) return summary;
  if (dryRun) summary.preview = [];

  const since = new Date(now.getTime() - FRESH_READING_HOURS * 3_600_000).toISOString();
  const snaps = await fetchAllRows<SnapRow>(
    (from, to) =>
      admin
        .from("client_gbp_snapshots")
        .select("id,client_id,created_at,rating,user_ratings_total")
        .in("client_id", ids)
        .eq("run_status", "completed")
        .not("user_ratings_total", "is", null)
        .gte("created_at", since)
        .order("id")
        .range(from, to),
    "Business Profile readings",
  );
  const latestBy = new Map<number, LatestReading>();
  for (const s of snaps) {
    const prev = latestBy.get(s.client_id);
    if (!prev || s.created_at > prev.at) latestBy.set(s.client_id, { at: s.created_at, rating: num(s.rating), count: Number(s.user_ratings_total) });
  }

  const states = await fetchAllRows<StateRow>(
    (from, to) => admin.from("review_watch_state").select("client_id,last_count,last_rating").in("client_id", ids).order("client_id").range(from, to),
    "review watch state",
  );
  const stateBy = new Map<number, WatchState>(states.map((s) => [s.client_id, { lastCount: s.last_count, lastRating: num(s.last_rating) }]));

  const name = (c: ClientRow) => (c.public_name ?? "").trim() || c.account_name;
  const newAlerts: Array<Omit<AlertRow, "id"> & { dedupe_key: string; review_id: string | null }> = [];
  const stateUpdates: Array<{ client_id: number; last_count: number; last_rating: number | null; last_pulled_at?: string; updated_at: string }> = [];
  const pulls: Array<{ client: ClientRow; latest: LatestReading; baseline: boolean; taskId: string }> = [];

  // 1. Decide, and queue the review pulls.
  for (const c of clients) {
    const latest = latestBy.get(c.id);
    if (!latest) {
      summary.results.push({ clientId: c.id, name: name(c), status: "skipped", detail: `No Business Profile check in the last ${FRESH_READING_HOURS} hours (the Business Profile sync reports that).` });
      continue;
    }
    const state = stateBy.get(c.id) ?? null;
    const drop = ratingDrop(state, latest);
    if (drop) {
      newAlerts.push({
        client_id: c.id, kind: "rating_drop", dedupe_key: ratingDropKey(c.id, drop.before, drop.after, latest.at), review_id: null,
        rating: null, review_text: null, reviewer: null, reviewed_at: null, rating_before: drop.before, rating_after: drop.after, suggested_reply: null,
      });
    }
    const decision = decidePull(state, latest);
    if (!decision.pull) {
      stateUpdates.push({ client_id: c.id, last_count: latest.count, last_rating: latest.rating, updated_at: now.toISOString() });
      summary.results.push({ clientId: c.id, name: name(c), status: "ok", detail: drop ? "Rating drop; no new reviews to pull." : "No new reviews." });
      continue;
    }
    const task = await postReviewTask(config, c.google_place_id!, decision.depth, FEATURE);
    if (!task.ok) {
      // Leave the count where it was so tomorrow's run pulls again.
      if (state) stateUpdates.push({ client_id: c.id, last_count: state.lastCount, last_rating: latest.rating, updated_at: now.toISOString() });
      summary.results.push({ clientId: c.id, name: name(c), status: "failed", detail: `Could not queue the review pull: ${task.error}` });
      continue;
    }
    pulls.push({ client: c, latest, baseline: decision.baseline, taskId: task.taskId });
  }

  // 2. Wait for the pulls, then store the reviews and find the bad new ones.
  const started = Date.now();
  let waiting = [...pulls];
  while (waiting.length > 0) {
    await sleep(POLL_MS);
    const still: typeof waiting = [];
    for (const p of waiting) {
      const got = await getReviewTask(config, p.taskId);
      const label = name(p.client);
      const keepCount = () => {
        const prior = stateBy.get(p.client.id);
        if (prior) stateUpdates.push({ client_id: p.client.id, last_count: prior.lastCount, last_rating: p.latest.rating, updated_at: now.toISOString() });
      };
      if (!got.ok) {
        keepCount();
        summary.results.push({ clientId: p.client.id, name: label, status: "failed", detail: `Review pull failed: ${got.error}` });
        continue;
      }
      if (got.pending) {
        if (Date.now() - started > PULL_DEADLINE_MS) {
          keepCount();
          summary.results.push({ clientId: p.client.id, name: label, status: "failed", detail: "DataForSEO took too long to return reviews; tomorrow's run tries again." });
        } else still.push(p);
        continue;
      }
      try {
        const stored = await storeReviews(admin, p.client.id, got.reviews, dryRun, now);
        // Not "already stored": the monthly themes job stores reviews too, and a
        // bad review it stored first must still alert. Each alert is made once
        // anyway (dedupe_key), and only reviews from the last 14 days count.
        const bad = badReviewsToAlert(got.reviews, new Set(), p.baseline, now);
        summary.pulled += 1;
        summary.newReviews += got.reviews.filter((r) => !stored.existing.has(r.reviewId)).length;
        for (const r of bad) {
          newAlerts.push({
            client_id: p.client.id, kind: "bad_review", dedupe_key: badReviewKey(p.client.id, r.reviewId), review_id: r.reviewId,
            rating: r.rating, review_text: r.reviewText, reviewer: r.profileName, reviewed_at: r.reviewedAt, rating_before: null, rating_after: null, suggested_reply: null,
          });
        }
        stateUpdates.push({ client_id: p.client.id, last_count: p.latest.count, last_rating: p.latest.rating, last_pulled_at: now.toISOString(), updated_at: now.toISOString() });
        summary.results.push({
          clientId: p.client.id, name: label, status: "ok",
          detail: p.baseline ? `Baseline set from ${got.reviews.length} newest reviews; no alerts on a first pull.` : `${bad.length} bad review${bad.length === 1 ? "" : "s"} among the new ones.`,
        });
      } catch (error) {
        keepCount();
        summary.results.push({ clientId: p.client.id, name: label, status: "failed", detail: `Could not store reviews: ${error instanceof Error ? error.message : String(error)}` });
      }
    }
    waiting = still;
  }

  const byId = new Map(clients.map((c) => [c.id, c]));

  if (dryRun) {
    for (const a of newAlerts) {
      const c = byId.get(a.client_id)!;
      let reply: string | null = null;
      if (a.kind === "bad_review" && a.review_text) reply = await suggestReply(name(c), a.rating ?? 1, a.review_text).catch((e) => `(reply failed: ${e instanceof Error ? e.message : e})`);
      summary.preview!.push({ clientId: c.id, name: name(c), kind: a.kind, rating: a.rating ?? a.rating_after as number | null, text: a.review_text, suggestedReply: reply });
    }
    summary.alertsCreated = newAlerts.length;
    summary.failed = summary.results.filter((r) => r.status === "failed").length;
    return summary;
  }

  // 3. Save state and alerts. A dedupe_key already present means the alert exists.
  if (stateUpdates.length) {
    const { error } = await admin.from("review_watch_state").upsert(stateUpdates, { onConflict: "client_id" });
    if (error) throw new Error(`Could not save review watch state: ${error.message}`);
  }
  if (newAlerts.length) {
    const { data, error } = await admin.from("review_alerts").upsert(newAlerts, { onConflict: "dedupe_key", ignoreDuplicates: true }).select("id");
    if (error) throw new Error(`Could not save review alerts: ${error.message}`);
    summary.alertsCreated = (data ?? []).length;
  }

  // 4. Email every alert not yet sent (new ones, and failed sends from the last few days).
  const retryFrom = new Date(now.getTime() - RETRY_DAYS * 86_400_000).toISOString();
  const { data: unsent, error: unsentError } = await admin
    .from("review_alerts")
    .select("id,client_id,kind,rating,review_text,reviewer,reviewed_at,rating_before,rating_after,suggested_reply")
    .is("emailed_at", null)
    .gte("created_at", retryFrom)
    .order("id");
  if (unsentError) throw new Error(`Could not read unsent alerts: ${unsentError.message}`);

  const to = process.env.REVIEW_ALERT_EMAIL?.trim() || alertRecipient();
  const appUrl = (process.env.NEXT_PUBLIC_APP_URL ?? "").replace(/\/$/, "");
  let senderId: string | null = null;
  for (const a of (unsent ?? []) as AlertRow[]) {
    const c = byId.get(a.client_id) ?? allClients.find((x) => x.id === a.client_id);
    if (!c) continue;
    let reply = a.suggested_reply;
    let replyError: string | null = null;
    if (a.kind === "bad_review" && !reply && a.review_text) {
      try {
        reply = await suggestReply(name(c), a.rating ?? 1, a.review_text);
      } catch (error) {
        replyError = error instanceof Error ? error.message : String(error);
      }
    }
    const placeId = (c.google_place_id ?? "").trim();
    const email = alertEmail({
      kind: a.kind,
      practice: name(c),
      strategist: (c.marketing_strategist ?? "").trim() || null,
      pulseUrl: `${appUrl}/review-pulse/${c.id}`,
      googleReviewsUrl: placeId ? `https://search.google.com/local/reviews?placeid=${encodeURIComponent(placeId)}` : null,
      rating: a.rating,
      reviewText: a.review_text,
      reviewer: a.reviewer,
      reviewedAt: a.reviewed_at,
      ratingBefore: num(a.rating_before),
      ratingAfter: num(a.rating_after),
      suggestedReply: reply,
    });
    try {
      senderId ??= await userIdForEmail(admin, to);
      await sendGmailAs(admin, senderId, { to, ...email });
      await admin.from("review_alerts").update({ suggested_reply: reply, reply_error: replyError, emailed_to: to, emailed_at: new Date().toISOString(), email_error: null }).eq("id", a.id);
      summary.emailed += 1;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      await admin.from("review_alerts").update({ suggested_reply: reply, reply_error: replyError, email_error: message }).eq("id", a.id);
      summary.results.push({ clientId: c.id, name: name(c), status: "failed", detail: `Alert email failed: ${message}` });
    }
  }

  summary.failed = summary.results.filter((r) => r.status === "failed").length;
  return summary;
}

/** Upsert pulled reviews into client_reviews; returns the ids that were already stored. */
export async function storeReviews(admin: SupabaseClient, clientId: number, reviews: ReviewRecord[], dryRun: boolean, now: Date) {
  const ids = reviews.map((r) => r.reviewId);
  const existing = new Set<string>();
  if (ids.length) {
    const { data, error } = await admin.from("client_reviews").select("review_id").eq("client_id", clientId).in("review_id", ids);
    if (error) throw new Error(error.message);
    for (const row of (data ?? []) as Array<{ review_id: string }>) existing.add(row.review_id);
  }
  if (!dryRun && reviews.length) {
    const { error } = await admin.from("client_reviews").upsert(
      reviews.map((r) => ({
        client_id: clientId,
        review_id: r.reviewId,
        rating: r.rating,
        review_text: r.reviewText,
        profile_name: r.profileName,
        reviewed_at: r.reviewedAt,
        owner_answer: r.ownerAnswer,
        local_guide: r.localGuide,
        fetched_at: now.toISOString(),
      })),
      { onConflict: "client_id,review_id" },
    );
    if (error) throw new Error(error.message);
  }
  return { existing };
}
