// Review Pulse alerts: the rules, kept free of I/O so they can be tested.
//
// Each night, after the Business Profile check, the review-alerts job looks at
// every ORM client's latest review count and rating:
//   - the count went up since the last pull → pull the newest reviews and
//     alert on any new one- or two-star review;
//   - the shown rating dropped by a tenth or more → alert.
// The very first pull for a practice only sets a baseline: older bad reviews
// are recorded, not alerted, so switching this on doesn't flood the inbox.

export type WatchState = { lastCount: number; lastRating: number | null } | null;
export type LatestReading = { at: string; rating: number | null; count: number };
export type PulledReview = {
  reviewId: string;
  rating: number | null;
  reviewText: string | null;
  profileName: string | null;
  reviewedAt: string | null;
};

/** Bad reviews older than this are recorded but never alerted. */
export const ALERT_MAX_AGE_DAYS = 14;
export const BAD_RATING_MAX = 2;

export type PullDecision = { pull: false } | { pull: true; baseline: boolean; depth: number };

export function decidePull(state: WatchState, latest: LatestReading): PullDecision {
  if (!state) return { pull: true, baseline: true, depth: 20 };
  const gained = latest.count - state.lastCount;
  if (gained <= 0) return { pull: false };
  // Room for removed-and-replaced reviews; DataForSEO's minimum is 10.
  return { pull: true, baseline: false, depth: Math.min(60, Math.max(10, gained + 5)) };
}

/** New bad reviews worth an alert: not seen before, 1–2 stars, recent, and not on a baseline pull. */
export function badReviewsToAlert(
  pulled: PulledReview[],
  alreadyStored: Set<string>,
  baseline: boolean,
  now: Date,
): PulledReview[] {
  if (baseline) return [];
  const oldest = now.getTime() - ALERT_MAX_AGE_DAYS * 86_400_000;
  return pulled.filter(
    (r) =>
      !alreadyStored.has(r.reviewId) &&
      r.rating != null &&
      r.rating <= BAD_RATING_MAX &&
      (r.reviewedAt == null || Date.parse(r.reviewedAt) >= oldest),
  );
}

/** A drop of a tenth or more in the shown rating since the last check. */
export function ratingDrop(state: WatchState, latest: LatestReading): { before: number; after: number } | null {
  if (!state || state.lastRating == null || latest.rating == null) return null;
  return latest.rating <= state.lastRating - 0.1 + 1e-9 ? { before: state.lastRating, after: latest.rating } : null;
}

export const badReviewKey = (clientId: number, reviewId: string) => `review:${clientId}:${reviewId}`;
export const ratingDropKey = (clientId: number, before: number, after: number, at: string) =>
  `drop:${clientId}:${before.toFixed(1)}-${after.toFixed(1)}:${at.slice(0, 10)}`;

const stars = (n: number) => `${n}-star`;

export type AlertEmailInput = {
  kind: "bad_review" | "rating_drop";
  practice: string;
  strategist: string | null;
  pulseUrl: string;
  googleReviewsUrl: string | null;
  rating?: number | null;
  reviewText?: string | null;
  reviewer?: string | null;
  reviewedAt?: string | null;
  ratingBefore?: number | null;
  ratingAfter?: number | null;
  suggestedReply?: string | null;
};

const fmt = (iso: string) =>
  new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "America/Chicago" });

/** Plain-text email for one alert. */
export function alertEmail(a: AlertEmailInput): { subject: string; body: string } {
  const lines: string[] = [];
  let subject: string;
  if (a.kind === "bad_review") {
    subject = `${stars(a.rating ?? 1)} Google review for ${a.practice}`;
    lines.push(`${a.practice} has a new ${stars(a.rating ?? 1)} Google review${a.reviewedAt ? `, posted ${fmt(a.reviewedAt)}` : ""}.`);
    lines.push("");
    if (a.reviewer) lines.push(`Reviewer: ${a.reviewer}`);
    lines.push(a.reviewText?.trim() ? `Review:\n${a.reviewText.trim()}` : "The review has a rating but no text.");
    lines.push("");
    if (a.suggestedReply) {
      lines.push("Suggested reply (check it, then post it from the practice's Google Business Profile):");
      lines.push(a.suggestedReply.trim());
    } else {
      lines.push("No suggested reply this time; write one from the practice's Google Business Profile.");
    }
  } else {
    subject = `Google rating dropped to ${a.ratingAfter?.toFixed(1)} for ${a.practice}`;
    lines.push(`${a.practice}'s Google rating now shows ${a.ratingAfter?.toFixed(1)}, down from ${a.ratingBefore?.toFixed(1)}.`);
    lines.push("Check the newest reviews for anything that needs a reply.");
  }
  lines.push("");
  if (a.strategist) lines.push(`Strategist: ${a.strategist}`);
  lines.push(`Review Pulse: ${a.pulseUrl}`);
  if (a.googleReviewsUrl) lines.push(`Google reviews: ${a.googleReviewsUrl}`);
  lines.push("");
  lines.push("Sent by BIP Control's Review Pulse.");
  return { subject, body: lines.join("\n") };
}

/** The prompt for a suggested owner reply. */
export function replyPrompt(practice: string, rating: number, reviewText: string): string {
  return [
    `Write a short public owner reply to this ${rating}-star Google review of ${practice}, a veterinary practice.`,
    "",
    "Rules:",
    "- 3 to 5 sentences, warm and professional, not defensive.",
    "- Thank them, acknowledge the concern in general terms, and invite them to call the practice and ask for the practice manager.",
    "- Don't confirm they are a client and don't mention any pet, diagnosis, treatment, price or staff member by name.",
    "- Don't offer refunds, discounts or anything in exchange for changing the review.",
    "- No placeholders in brackets. Sign off as \"The team at " + practice + "\".",
    "- Reply with the text only.",
    "",
    "Review:",
    reviewText.trim().slice(0, 3000),
  ].join("\n");
}
