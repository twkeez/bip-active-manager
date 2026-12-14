import type { SocialDailySnapshot } from "@/lib/types/client";

export type SocialPlatform = "facebook" | "instagram";

export type PlatformSocial = {
  platform: SocialPlatform;
  // reach: null means "not available" (Facebook page reach is deprecated by Meta).
  reach: number | null;
  impressions: number | null;
  engagement: number;
  linkClicks: number;
  newFollowers: number;
};

const PLATFORM_ORDER: SocialPlatform[] = ["facebook", "instagram"];

// Builds correct per-platform social metrics from the daily snapshots. The two
// platforms store different things in the same fields, so each metric is
// computed per platform rather than summed across them:
//   - New followers: Facebook `follows` is a cumulative total → last − first;
//     Instagram `follows` is daily-new → sum.
//   - Reach: Instagram uses the stored de-duplicated period reach; Facebook is
//     unavailable from Meta's API → null ("not available").
//   - Engagement / link clicks / impressions: summed daily, per platform.
export function buildSocialByPlatform(
  rows: SocialDailySnapshot[],
  periodReach: Array<{ platform: string; reach: number }>,
  windowDays = 30,
): PlatformSocial[] {
  const cutoff = Date.now() - windowDays * 24 * 60 * 60 * 1000;
  const windowed = rows.filter((r) => new Date(r.snapshot_date).getTime() >= cutoff);

  const result: PlatformSocial[] = [];
  for (const platform of PLATFORM_ORDER) {
    const prows = windowed
      .filter((r) => r.platform === platform)
      .sort((a, b) => (a.snapshot_date < b.snapshot_date ? -1 : 1));
    if (prows.length === 0) continue;

    const engagement = prows.reduce((s, r) => s + (r.engagement ?? 0), 0);
    const linkClicks = prows.reduce((s, r) => s + (r.link_clicks ?? 0), 0);

    const imprRows = prows.filter((r) => r.impressions != null);
    const impressions = imprRows.length > 0 ? imprRows.reduce((s, r) => s + (r.impressions ?? 0), 0) : null;

    const followRows = prows.filter((r) => r.follows != null);
    let newFollowers = 0;
    if (followRows.length > 0) {
      newFollowers =
        platform === "facebook"
          ? (followRows[followRows.length - 1].follows ?? 0) - (followRows[0].follows ?? 0)
          : followRows.reduce((s, r) => s + (r.follows ?? 0), 0);
    }

    let reach: number | null = null;
    if (platform === "instagram") {
      const stored = periodReach.find((p) => p.platform === "instagram")?.reach;
      // Prefer the de-duplicated period reach; fall back to the daily sum until a
      // re-sync populates it (still better than nothing for Instagram).
      const dailyReachRows = prows.filter((r) => r.reach != null);
      reach = stored ?? (dailyReachRows.length > 0 ? dailyReachRows.reduce((s, r) => s + (r.reach ?? 0), 0) : null);
    }

    const hasData =
      reach != null || impressions != null || engagement > 0 || linkClicks > 0 || newFollowers !== 0;
    if (!hasData) continue;

    result.push({ platform, reach, impressions, engagement, linkClicks, newFollowers });
  }
  return result;
}

// ── Report period (calendar month or quarter) ───────────────────────────────
//
// The client report shows social for the report's own period (Tom, Dec 14
// 2026: "Change it"), not the 30 days before today. Reach is left off: Meta
// gives no Facebook page reach, and Instagram's stored reach is a rolling
// 30 days, not the month.
//
// Meta stamps each day's value with the NEXT day's date: its end_time. Its
// Page Insights docs: "if you set since to January 1, 2018, the end_time will
// be January 2, 2018 at 8:00 GMT", so that the first value "includes the since
// date data". The nightly sync stores end_time's date as snapshot_date
// (lib/social/meta.ts aggregateDailyMetrics). So November's activity is stored
// under Nov 2 to Dec 1, and the Facebook follower total at the end of Oct 31
// (the start of November) is stored under Nov 1.

export type SocialPeriodPlatform = {
  platform: SocialPlatform;
  /** Null when no stored day in the period has impressions. */
  impressions: number | null;
  /** Null when no stored day in the period has engagement (not 0). */
  engagement: number | null;
  linkClicks: number;
  /**
   * Followers gained in the period. Facebook: the follower total at the
   * period's end minus the total at its start. Instagram: the daily new
   * followers added up. Null when that can't be worked out from what is stored.
   */
  newFollowers: number | null;
  /** Stored days in the period, and how many days the period has. */
  daysStored: number;
  daysInPeriod: number;
};

export type SocialPeriodSummary = {
  /** The period the numbers cover, YYYY-MM-DD, inclusive. */
  start: string;
  end: string;
  platforms: SocialPeriodPlatform[];
};

export function shiftDate(date: string, days: number): string {
  const [y, m, d] = date.split("-").map(Number);
  const t = new Date(Date.UTC(y, m - 1, d + days));
  return t.toISOString().slice(0, 10);
}

function daysBetweenInclusive(start: string, end: string): number {
  const a = Date.parse(`${start}T00:00:00Z`);
  const b = Date.parse(`${end}T00:00:00Z`);
  return Math.round((b - a) / 86_400_000) + 1;
}

/**
 * The stored snapshot_date range to read for a period: from the day before
 * the period's first stored day (Facebook's starting follower total) to the
 * stored date of the period's last day.
 */
export function storedSocialDatesForPeriod(period: { start: string; end: string }): {
  /** Stored date holding the follower total at the start of the period. */
  baseline: string;
  /** Stored dates holding the period's own days. */
  first: string;
  last: string;
} {
  return { baseline: period.start, first: shiftDate(period.start, 1), last: shiftDate(period.end, 1) };
}

/** Social numbers for one report period, per platform, from the stored days. */
export function buildSocialForPeriod(
  rows: SocialDailySnapshot[],
  period: { start: string; end: string },
): SocialPeriodSummary {
  const { baseline, first, last } = storedSocialDatesForPeriod(period);
  const daysInPeriod = daysBetweenInclusive(period.start, period.end);
  const platforms: SocialPeriodPlatform[] = [];

  for (const platform of PLATFORM_ORDER) {
    const all = rows.filter((r) => r.platform === platform);
    // One row per stored date (the table is unique on client, platform, date).
    const byDate = new Map<string, SocialDailySnapshot>();
    for (const r of all) byDate.set(r.snapshot_date.slice(0, 10), r);
    const inPeriod = [...byDate.entries()]
      .filter(([date]) => date >= first && date <= last)
      .sort(([a], [b]) => (a < b ? -1 : 1))
      .map(([, r]) => r);
    if (inPeriod.length === 0) continue;

    const engRows = inPeriod.filter((r) => r.engagement != null);
    const engagement = engRows.length > 0 ? engRows.reduce((s, r) => s + (r.engagement ?? 0), 0) : null;
    const linkClicks = inPeriod.reduce((s, r) => s + (r.link_clicks ?? 0), 0);
    const imprRows = inPeriod.filter((r) => r.impressions != null);
    const impressions = imprRows.length > 0 ? imprRows.reduce((s, r) => s + (r.impressions ?? 0), 0) : null;

    let newFollowers: number | null = null;
    if (platform === "facebook") {
      const start = byDate.get(baseline)?.follows;
      const endRow = [...inPeriod].reverse().find((r) => r.follows != null);
      if (start != null && endRow?.follows != null) newFollowers = endRow.follows - start;
    } else {
      const followRows = inPeriod.filter((r) => r.follows != null);
      if (followRows.length > 0) newFollowers = followRows.reduce((s, r) => s + (r.follows ?? 0), 0);
    }

    platforms.push({
      platform,
      impressions,
      engagement,
      linkClicks,
      newFollowers,
      daysStored: inPeriod.length,
      daysInPeriod,
    });
  }
  return { start: period.start, end: period.end, platforms };
}

export type SocialPeriodTotal = {
  /** Null when no platform has the number. */
  value: number | null;
  /** Platforms in the period that have no stored number for it. */
  missing: SocialPlatform[];
};

/**
 * The period's totals across platforms, for the overview cards. A platform
 * with nothing stored for a number is left out and named in `missing`, so a
 * card can say the total is one platform only rather than read as complete.
 */
export function socialPeriodTotals(summary: SocialPeriodSummary): {
  engagement: SocialPeriodTotal;
  linkClicks: SocialPeriodTotal;
  impressions: SocialPeriodTotal;
  newFollowers: SocialPeriodTotal;
} {
  const total = (pick: (p: SocialPeriodPlatform) => number | null): SocialPeriodTotal => {
    const known = summary.platforms.filter((p) => pick(p) != null);
    return {
      value: known.length > 0 ? known.reduce((s, p) => s + (pick(p) ?? 0), 0) : null,
      missing: summary.platforms.filter((p) => pick(p) == null).map((p) => p.platform),
    };
  };
  return {
    engagement: total((p) => p.engagement),
    linkClicks: total((p) => p.linkClicks),
    impressions: total((p) => p.impressions),
    newFollowers: total((p) => p.newFollowers),
  };
}

/**
 * The Pacific calendar day of a timestamp ("2026-11-30"), the day Meta counts
 * it in (its daily values end at midnight Pacific, 08:00 GMT in its docs).
 */
export function pacificDate(iso: string): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Los_Angeles",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(iso));
}
