// Review pace from the nightly Business Profile readings.
//
// The nightly GBP sync (ORM clients only) stores each listing's rating and
// Google's review count. Comparing those counts over time gives how many new
// reviews arrived in a month or the last 90 days, at no extra API cost.
//
// The figures are NET: Google's count also drops when a review is removed, so
// a month with 5 new reviews and 1 removed shows 4. A month is only counted
// when there is a reading within GAP_DAYS of both its start and its end, so a
// stretch of failed nights never passes for a quiet month.

export type CountReading = { at: string; rating: number | null; count: number };

export type MonthPace = {
  /** "2026-11" */
  month: string;
  /** "Nov" */
  label: string;
  /** Net new reviews; null when the readings don't cover the month. */
  newReviews: number | null;
  /** The month in progress: counted to the latest reading. */
  partial: boolean;
};

export type ReviewPace = {
  current: CountReading | null;
  historyStart: string | null;
  /** Hours since the latest reading. */
  ageHours: number | null;
  months: MonthPace[];
  last90: { newReviews: number; ratingThen: number | null; since: string } | null;
  /** Date of the first reading that showed the latest rise in the count. */
  lastIncreaseAt: string | null;
  /** Days since the latest new review (or since checks began, if none seen). */
  quietDays: number | null;
};

export const GAP_DAYS = 3;
const DAY = 86_400_000;
const MONTH_LABELS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** The last reading at or before `t`, if it is no more than GAP_DAYS earlier. */
function readingAt(sorted: CountReading[], t: number): CountReading | null {
  let found: CountReading | null = null;
  for (const r of sorted) {
    if (Date.parse(r.at) <= t) found = r;
    else break;
  }
  if (!found || t - Date.parse(found.at) > GAP_DAYS * DAY) return null;
  return found;
}

export function computeReviewPace(readings: CountReading[], now: Date = new Date(), monthsBack = 12): ReviewPace {
  const sorted = readings
    .filter((r) => Number.isFinite(r.count) && !Number.isNaN(Date.parse(r.at)))
    .sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
  const current = sorted.at(-1) ?? null;
  const nowMs = now.getTime();
  if (!current) {
    return { current: null, historyStart: null, ageHours: null, months: [], last90: null, lastIncreaseAt: null, quietDays: null };
  }

  const months: MonthPace[] = [];
  for (let back = monthsBack - 1; back >= 0; back -= 1) {
    const start = Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - back, 1);
    const end = Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - back + 1, 1);
    const d = new Date(start);
    const partial = back === 0;
    const from = readingAt(sorted, start);
    const to = partial ? current : readingAt(sorted, end);
    // The first reading may land a little after the 1st; let it open the month
    // when it is within the gap.
    const opener = from ?? sorted.find((r) => Date.parse(r.at) >= start && Date.parse(r.at) - start <= GAP_DAYS * DAY) ?? null;
    const usable = opener && to && Date.parse(to.at) >= Date.parse(opener.at);
    months.push({
      month: `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`,
      label: MONTH_LABELS[d.getUTCMonth()],
      newReviews: usable ? to.count - opener.count : null,
      partial,
    });
  }

  const then = readingAt(sorted, nowMs - 90 * DAY);
  const last90 = then ? { newReviews: current.count - then.count, ratingThen: then.rating, since: then.at } : null;

  let lastIncreaseAt: string | null = null;
  for (let i = sorted.length - 1; i > 0; i -= 1) {
    if (sorted[i].count > sorted[i - 1].count) {
      lastIncreaseAt = sorted[i].at;
      break;
    }
  }

  return {
    current,
    historyStart: sorted[0].at,
    ageHours: Math.max(0, (nowMs - Date.parse(current.at)) / 3_600_000),
    months,
    last90,
    lastIncreaseAt,
    quietDays: Math.max(0, Math.floor((nowMs - Date.parse(lastIncreaseAt ?? sorted[0].at)) / DAY)),
  };
}

/** Google's own "write a review" page for a listing. */
export function reviewLinkForPlace(placeId: string): string {
  return `https://search.google.com/local/writereview?placeid=${encodeURIComponent(placeId.trim())}`;
}

export type RatingMath = {
  /** The next shown rating up, e.g. 4.7 → 4.8; null at 5.0. */
  nextTarget: number | null;
  /** About how many five-star reviews reach it. */
  fiveStarsNeeded: number | null;
  /** The average after one one-star review. */
  afterOneStar: number;
  /** About how many one-star reviews drop the shown rating by a tenth; null at 1.0. */
  oneStarsToDrop: number | null;
};

/**
 * What moves the rating. Google shows the average rounded to one decimal, so
 * the true average is unknown within ±0.05; this treats the shown figure as
 * the average and is labelled "about" where shown.
 */
export function ratingMath(rating: number, count: number): RatingMath {
  const afterOneStar = Math.round(((rating * count + 1) / (count + 1)) * 100) / 100;
  // Shown a tenth lower once the average falls below rating - 0.05.
  const floor = rating - 0.05;
  const oneStarsToDrop = count > 0 && floor > 1 ? Math.floor((count * (rating - floor)) / (floor - 1)) + 1 : null;
  if (count <= 0 || rating >= 4.95) return { nextTarget: null, fiveStarsNeeded: null, afterOneStar, oneStarsToDrop };
  const nextTarget = Math.round((Math.round(rating * 10) + 1)) / 10;
  // Shown as nextTarget once the average reaches nextTarget - 0.05.
  const threshold = nextTarget - 0.05;
  const needed = Math.max(1, Math.ceil((threshold * count - rating * count) / (5 - threshold)));
  return { nextTarget, fiveStarsNeeded: needed, afterOneStar, oneStarsToDrop };
}
