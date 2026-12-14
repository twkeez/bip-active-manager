import type Anthropic from "@anthropic-ai/sdk";
import type { SupabaseClient } from "@supabase/supabase-js";
import { MODELS } from "@/lib/ai/models";
import { anthropicClient, costOf } from "@/lib/ai/usage";
import { fetchAllRows } from "@/lib/data-integrity/fetch-all";
import { getReviewTask, postReviewTask } from "@/lib/dataforseo/reputation";
import { getDataForSeoConfig } from "@/lib/env";
import { isReputationClient } from "@/lib/gbp/reputation-only";
import { storeReviews } from "@/lib/reviews/alert-job";

// Review Pulse: what reviewers say. Monthly per ORM practice: pull its newest
// 100 Google reviews (DataForSEO, about 1.5¢), store them, then have Claude
// summarise the last 12 months of review text (up to 150 reviews, about 5¢):
// what reviewers praise, what they raise as concerns, and what to act on.
// Quotes Claude gives are kept only if they appear word for word in a review.

const FEATURE = "Review Pulse: review themes";
export const PULL_DEPTH = 100;
export const MAX_REVIEWS = 150;
export const MONTHS_BACK = 12;
const POLL_MS = 10_000;
const PULL_DEADLINE_MS = 6 * 60_000;
const CONCURRENCY = 5;

export type Theme = { label: string; detail: string; mentions: number | null; quote: string | null };
export type Themes = { summary: string; praised: Theme[]; concerns: Theme[]; actions: string[] };
export type ThemeReview = { rating: number | null; text: string; at: string | null };

export function themesPrompt(practice: string, reviews: ThemeReview[]): string {
  const lines = reviews.map((r, i) => `[${i + 1}] ${r.rating ?? "?"}★ ${r.at ? r.at.slice(0, 10) : ""}: ${r.text.replace(/\s+/g, " ").trim().slice(0, 1200)}`);
  return [
    `These are ${reviews.length} recent Google reviews of ${practice}, a veterinary practice, newest first.`,
    "Summarise what reviewers say, for the marketing agency that manages the practice's reputation.",
    "",
    "Reply with JSON only, in this shape:",
    '{"summary": "two sentences on the overall picture",',
    ' "praised": [{"label": "short theme", "detail": "one sentence", "mentions": number of reviews that say this, "quote": "a short exact phrase from one review"}],',
    ' "concerns": [same shape],',
    ' "actions": ["one concrete thing the practice or agency could do, tied to a theme"]}',
    "",
    "Rules:",
    "- praised: up to 5 themes, most mentioned first. concerns: up to 4, only real patterns or serious single issues; an empty list is fine.",
    "- mentions is a count of reviews, not of words. Don't guess: count.",
    "- quote: copy 3 to 15 words exactly as written in one review, or null. No reviewer names.",
    "- Staff may be named only when praised by name in several reviews.",
    "- actions: 2 or 3, plain and specific. No invented facts about the practice.",
    "",
    "Reviews:",
    ...lines,
  ].join("\n");
}

const norm = (s: string) => s.toLowerCase().replace(/[“”"]/g, '"').replace(/[‘’]/g, "'").replace(/\s+/g, " ").trim();

/** Parse Claude's JSON; drop quotes that aren't in any review; cap list lengths. */
export function parseThemes(text: string, reviews: ThemeReview[]): Themes {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start < 0 || end <= start) throw new Error("Claude did not return JSON.");
  const raw = JSON.parse(text.slice(start, end + 1)) as Partial<{ summary: unknown; praised: unknown; concerns: unknown; actions: unknown }>;
  const corpus = reviews.map((r) => norm(r.text));
  const theme = (t: unknown): Theme | null => {
    if (!t || typeof t !== "object") return null;
    const o = t as Record<string, unknown>;
    if (typeof o.label !== "string" || !o.label.trim()) return null;
    const quote = typeof o.quote === "string" && o.quote.trim() && corpus.some((c) => c.includes(norm(o.quote as string))) ? o.quote.trim() : null;
    return {
      label: o.label.trim(),
      detail: typeof o.detail === "string" ? o.detail.trim() : "",
      mentions: typeof o.mentions === "number" && o.mentions >= 0 ? Math.round(o.mentions) : null,
      quote,
    };
  };
  const list = (v: unknown, max: number) => (Array.isArray(v) ? v.map(theme).filter((t): t is Theme => t != null).slice(0, max) : []);
  const summary = typeof raw.summary === "string" ? raw.summary.trim() : "";
  if (!summary) throw new Error("Claude's summary was empty.");
  return {
    summary,
    praised: list(raw.praised, 5),
    concerns: list(raw.concerns, 4),
    actions: Array.isArray(raw.actions) ? raw.actions.filter((a): a is string => typeof a === "string" && a.trim() !== "").map((a) => a.trim()).slice(0, 3) : [],
  };
}

let claude: Anthropic | null = null;
async function summarise(practice: string, reviews: ThemeReview[]): Promise<{ themes: Themes; cost: number }> {
  claude ??= anthropicClient("Review Pulse: review themes");
  const message = await claude.messages.create({
    model: MODELS.reviewThemes,
    max_tokens: 8000,
    messages: [{ role: "user", content: themesPrompt(practice, reviews) }],
  });
  const text = message.content
    .filter((b): b is Anthropic.Messages.TextBlock => b.type === "text")
    .map((b) => b.text)
    .join("\n");
  const cost = costOf({ model: MODELS.reviewThemes, input: message.usage.input_tokens, output: message.usage.output_tokens, cacheRead: 0, cacheWrite: 0, webSearches: 0 });
  return { themes: parseThemes(text, reviews), cost };
}

type ClientRow = { id: number; account_name: string; public_name: string | null; orm: string | null; google_place_id: string | null };
export type ThemesRunSummary = { clients: number; done: number; failed: number; results: Array<{ clientId: number; name: string; ok: boolean; detail: string }> };

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const practiceName = (c: ClientRow) => (c.public_name ?? "").trim() || c.account_name;

/** Pull, store and summarise. All ORM practices with a Place ID, or the ones named. */
export async function runReviewThemes(admin: SupabaseClient, options: { clientIds?: number[]; now?: Date } = {}): Promise<ThemesRunSummary> {
  const now = options.now ?? new Date();
  const config = getDataForSeoConfig();
  if (!config) throw new Error("DataForSEO is not configured (DATAFORSEO_LOGIN / DATAFORSEO_PASSWORD).");
  const all = await fetchAllRows<ClientRow>(
    (from, to) => admin.from("clients").select("id,account_name,public_name,orm,google_place_id").is("hidden_at", null).order("id").range(from, to),
    "clients",
  );
  const clients = all.filter((c) => isReputationClient(c.orm) && (c.google_place_id ?? "").trim() && (!options.clientIds || options.clientIds.includes(c.id)));
  const summary: ThemesRunSummary = { clients: clients.length, done: 0, failed: 0, results: [] };
  const pullNote = new Map<number, string>();
  const pullCost = new Map<number, number>();

  // 1. Queue a pull of the newest reviews for every practice, then wait for them all.
  const waiting: Array<{ c: ClientRow; taskId: string }> = [];
  for (const c of clients) {
    const task = await postReviewTask(config, c.google_place_id!, PULL_DEPTH, FEATURE);
    if (task.ok) {
      waiting.push({ c, taskId: task.taskId });
      pullCost.set(c.id, task.cost);
    } else pullNote.set(c.id, `Review pull failed (${task.error}); summarised the reviews already stored.`);
  }
  const started = Date.now();
  let pending = waiting;
  while (pending.length) {
    await sleep(POLL_MS);
    const still: typeof pending = [];
    for (const p of pending) {
      const got = await getReviewTask(config, p.taskId);
      if (got.ok && got.pending) {
        if (Date.now() - started > PULL_DEADLINE_MS) pullNote.set(p.c.id, "Review pull took too long; summarised the reviews already stored.");
        else still.push(p);
        continue;
      }
      if (!got.ok) {
        pullNote.set(p.c.id, `Review pull failed (${got.error}); summarised the reviews already stored.`);
        continue;
      }
      try {
        await storeReviews(admin, p.c.id, got.reviews, false, now);
      } catch (error) {
        pullNote.set(p.c.id, `Could not store pulled reviews (${error instanceof Error ? error.message : error}); summarised the reviews already stored.`);
      }
    }
    pending = still;
  }

  // 2. Summarise each practice from its stored reviews, a few at a time.
  const since = new Date(now.getTime());
  since.setMonth(since.getMonth() - MONTHS_BACK);
  const queue = [...clients];
  const worker = async () => {
    for (let c = queue.shift(); c; c = queue.shift()) {
      const name = practiceName(c);
      let row: Record<string, unknown> = { client_id: c.id };
      let ok = false;
      let detail = "";
      try {
        const stored = await fetchAllRows<{ rating: number | null; review_text: string | null; reviewed_at: string | null }>(
          (from, to) =>
            admin
              .from("client_reviews")
              .select("rating,review_text,reviewed_at")
              .eq("client_id", c.id)
              .not("review_text", "is", null)
              .gte("reviewed_at", since.toISOString())
              .order("reviewed_at", { ascending: false })
              .order("review_id")
              .range(from, to),
          "stored reviews",
        );
        const reviews: ThemeReview[] = stored
          .filter((r) => (r.review_text ?? "").trim().length >= 15)
          .slice(0, MAX_REVIEWS)
          .map((r) => ({ rating: r.rating, text: r.review_text as string, at: r.reviewed_at }));
        if (reviews.length < 5) {
          detail = `Only ${reviews.length} review${reviews.length === 1 ? "" : "s"} with text in the last ${MONTHS_BACK} months; too few to summarise.`;
          row = { ...row, reviews_used: reviews.length, error: detail, cost_usd: pullCost.get(c.id) ?? 0 };
          // Not a failure: there is nothing to summarise yet. The page says so.
          ok = true;
        } else {
          const out = await summarise(name, reviews);
          ok = true;
          detail = `${reviews.length} reviews summarised.${pullNote.has(c.id) ? ` ${pullNote.get(c.id)}` : ""}`;
          row = {
            ...row,
            reviews_used: reviews.length,
            reviews_from: reviews.at(-1)?.at ?? null,
            reviews_to: reviews[0]?.at ?? null,
            themes: out.themes,
            model: MODELS.reviewThemes,
            error: pullNote.get(c.id) ?? null,
            cost_usd: Number(((pullCost.get(c.id) ?? 0) + out.cost).toFixed(4)),
          };
        }
      } catch (error) {
        detail = error instanceof Error ? error.message : String(error);
        row = { ...row, error: detail, cost_usd: pullCost.get(c.id) ?? 0 };
      }
      const { error: saveError } = await admin.from("review_themes").insert(row);
      if (saveError) {
        ok = false;
        detail = `Could not save: ${saveError.message}`;
      }
      summary.results.push({ clientId: c.id, name, ok, detail });
      if (ok) summary.done += 1;
      else summary.failed += 1;
    }
  };
  await Promise.all(Array.from({ length: CONCURRENCY }, worker));
  return summary;
}

export type ThemesRecord = { createdAt: string; reviewsUsed: number; reviewsFrom: string | null; reviewsTo: string | null; themes: Themes | null; error: string | null };

/** The latest summary for one practice, and the latest successful one if that failed. */
export async function loadThemes(
  supabase: SupabaseClient,
  clientId: number,
): Promise<{ ok: true; latest: ThemesRecord | null; lastGood: ThemesRecord | null } | { ok: false; error: string }> {
  const map = (r: Record<string, unknown>): ThemesRecord => ({
    createdAt: r.created_at as string,
    reviewsUsed: Number(r.reviews_used ?? 0),
    reviewsFrom: (r.reviews_from as string | null) ?? null,
    reviewsTo: (r.reviews_to as string | null) ?? null,
    themes: (r.themes as Themes | null) ?? null,
    error: (r.error as string | null) ?? null,
  });
  const cols = "created_at,reviews_used,reviews_from,reviews_to,themes,error";
  const latest = await supabase.from("review_themes").select(cols).eq("client_id", clientId).order("created_at", { ascending: false }).limit(1);
  if (latest.error) return { ok: false, error: latest.error.message };
  const good = await supabase.from("review_themes").select(cols).eq("client_id", clientId).not("themes", "is", null).order("created_at", { ascending: false }).limit(1);
  if (good.error) return { ok: false, error: good.error.message };
  return { ok: true, latest: latest.data?.[0] ? map(latest.data[0]) : null, lastGood: good.data?.[0] ? map(good.data[0]) : null };
}
