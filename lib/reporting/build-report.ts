import { formatDateRange, websiteLabel } from "@/lib/reporting/format";
import { blogPostTitle, mergePagesByAddress, sumSearchRows, type SearchTotals } from "@/lib/reporting/search-totals";
import {
  buildSocialByPlatform,
  socialPeriodTotals,
  type SocialPeriodSummary,
  type SocialPeriodTotal,
} from "@/lib/reporting/social-metrics";
import type {
  AdsSnapshot,
  MetaAdsSnapshot,
  Ga4Snapshot,
  GbpReviewRow,
  GbpSnapshot,
  KeywordHealthRow,
  ReportingAlertItem,
  ReportingFreshnessItem,
  ReportingKpiCard,
  SocialDailySnapshot,
  SocialPostSnapshot,
  StrategistSummaryResult,
  GscPageMetric,
  GscSignal,
  SitemapSnapshot,
  ClientRow,
} from "@/lib/types/client";
import type {
  ClientReportModel,
  DetailedBreakdownChartData,
  ManagedKeyword,
  ReportChannelBlock,
  ReportKeywordRow,
  ReportKeywordSection,
  ReportKeywordTrendPoint,
  ReportPeriodMetric,
  ReportingActionItem,
  ReportRecommendationItem,
  WeeklyPerfRow,
} from "@/lib/reporting/types";
import { REPORTING_METRIC_REGISTRY } from "@/lib/reporting/metric-registry";

function formatChangePercent(value: number | null) {
  if (value == null || !Number.isFinite(value)) return "N/A";
  const sign = value > 0 ? "+" : "";
  return `${sign}${value.toFixed(1)}%`;
}

function formatChangeAbsolute(value: number | null) {
  if (value == null || !Number.isFinite(value)) return "N/A";
  const sign = value > 0 ? "+" : "";
  return `${sign}${Math.round(value).toLocaleString()}`;
}

function aggregateSocialWindow(
  rows: SocialDailySnapshot[],
  startInclusive: number,
  endExclusive: number,
) {
  return rows
    .filter((row) => {
      const ts = new Date(row.snapshot_date).getTime();
      return Number.isFinite(ts) && ts >= startInclusive && ts < endExclusive;
    })
    .reduce(
      (acc, row) => {
        acc.reach += row.reach ?? 0;
        acc.engagement += row.engagement ?? 0;
        acc.impressions += row.impressions ?? 0;
        return acc;
      },
      { reach: 0, engagement: 0, impressions: 0 },
    );
}

export function buildWeeklyPerformanceRows(params: {
  socialDailyRows: SocialDailySnapshot[];
  keywordRows: KeywordHealthRow[];
  adsSnapshot: AdsSnapshot | null;
}): WeeklyPerfRow[] {
  const now = Date.now();
  const dayMs = 24 * 60 * 60 * 1000;
  const currentStart = now - 7 * dayMs;
  const previousStart = now - 14 * dayMs;

  const socialCurrent = aggregateSocialWindow(params.socialDailyRows, currentStart, now + dayMs);
  const socialPrevious = aggregateSocialWindow(params.socialDailyRows, previousStart, currentStart);
  const socialRows: WeeklyPerfRow[] = [
    {
      label: "Social Reach",
      category: "channel",
      current: socialCurrent.reach,
      previous: socialPrevious.reach,
      deltaAbsolute: socialCurrent.reach - socialPrevious.reach,
      deltaPercent:
        socialPrevious.reach > 0
          ? ((socialCurrent.reach - socialPrevious.reach) / socialPrevious.reach) * 100
          : null,
    },
    {
      label: "Social Engagement",
      category: "channel",
      current: socialCurrent.engagement,
      previous: socialPrevious.engagement,
      deltaAbsolute: socialCurrent.engagement - socialPrevious.engagement,
      deltaPercent:
        socialPrevious.engagement > 0
          ? ((socialCurrent.engagement - socialPrevious.engagement) / socialPrevious.engagement) *
            100
          : null,
    },
    {
      label: "Social Impressions",
      category: "channel",
      current: socialCurrent.impressions,
      previous: socialPrevious.impressions,
      deltaAbsolute: socialCurrent.impressions - socialPrevious.impressions,
      deltaPercent:
        socialPrevious.impressions > 0
          ? ((socialCurrent.impressions - socialPrevious.impressions) / socialPrevious.impressions) *
            100
          : null,
    },
  ];

  // 28-day totals from one snapshot each, not a sum of overlapping snapshots.
  // No comparison when the earlier 28 days were not captured.
  const keywordCurrent = params.keywordRows.reduce((sum, row) => sum + row.current_clicks, 0);
  const comparable =
    params.keywordRows.length > 0 && params.keywordRows.every((row) => row.previous_available !== false);
  const keywordPrevious = comparable
    ? params.keywordRows.reduce((sum, row) => sum + row.previous_clicks, 0)
    : null;
  const searchRow: WeeklyPerfRow = {
    label: "Search Clicks (Top Tracked Keywords)",
    category: "channel",
    current: keywordCurrent,
    previous: keywordPrevious,
    deltaAbsolute: keywordPrevious == null ? null : keywordCurrent - keywordPrevious,
    deltaPercent:
      keywordPrevious != null && keywordPrevious > 0
        ? ((keywordCurrent - keywordPrevious) / keywordPrevious) * 100
        : null,
  };

  const campaignRows: WeeklyPerfRow[] =
    params.adsSnapshot?.campaigns.slice(0, 4).map((campaign) => ({
      label: `Campaign: ${campaign.campaign_name}`,
      category: "campaign",
      current: campaign.conversions,
      previous: null,
      deltaAbsolute: null,
      deltaPercent: null,
    })) ?? [];

  return [...socialRows, searchRow, ...campaignRows];
}

export function buildDetailedBreakdownChartData(params: {
  socialDailyRows: SocialDailySnapshot[];
  perfRows: WeeklyPerfRow[];
}): DetailedBreakdownChartData {
  const trendData = params.socialDailyRows
    .slice(0, 14)
    .reverse()
    .map((row) => ({
      date: row.snapshot_date.slice(5),
      engagement: row.engagement ?? 0,
      reach: row.reach ?? 0,
    }));

  const channelData = params.perfRows
    .filter((row) => row.category === "channel")
    .map((row) => ({
      name: row.label.replace("Social ", "").replace(" (Top Tracked Keywords)", ""),
      value: Math.round(row.current),
    }));

  const positive = params.perfRows
    .filter((row) => (row.deltaAbsolute ?? 0) > 0)
    .reduce((sum, row) => sum + (row.deltaAbsolute ?? 0), 0);

  const negative = params.perfRows
    .filter((row) => (row.deltaAbsolute ?? 0) < 0)
    .reduce((sum, row) => sum + Math.abs(row.deltaAbsolute ?? 0), 0);

  const waterfallData = [
    { name: "Gains" as const, value: Math.round(positive), fill: "#22c55e" },
    { name: "Dips" as const, value: -Math.round(negative), fill: "#ef4444" },
  ];

  return { trendData, channelData, waterfallData };
}

export function buildReportRecommendations(params: {
  perfRows: WeeklyPerfRow[];
  adsSnapshot: AdsSnapshot | null;
  criticalAlerts: ReportingAlertItem[];
  strategistSummary: StrategistSummaryResult | null;
}): ReportRecommendationItem[] {
  const rowsWithTrend = params.perfRows.filter(
    (row) => row.deltaPercent != null && row.deltaAbsolute != null,
  );
  const sortedByTrend = [...rowsWithTrend].sort(
    (a, b) => (b.deltaPercent ?? -Infinity) - (a.deltaPercent ?? -Infinity),
  );
  const gains = sortedByTrend.filter((row) => (row.deltaPercent ?? 0) > 0).slice(0, 3);
  const dips = [...sortedByTrend].reverse().filter((row) => (row.deltaPercent ?? 0) < 0).slice(0, 3);

  const recs: ReportRecommendationItem[] = [];
  if (dips.length > 0) {
    const topDip = dips[0]!;
    recs.push({
      priority: "high",
      text: `Pause or reallocate budget from ${topDip.label} (down ${formatChangePercent(
        topDip.deltaPercent,
      )}, ${formatChangeAbsolute(topDip.deltaAbsolute)}).`,
    });
  }
  if (gains.length > 0) {
    const topGain = gains[0]!;
    recs.push({
      priority: "high",
      text: `Increase budget on ${topGain.label} by ~20% (up ${formatChangePercent(
        topGain.deltaPercent,
      )}).`,
    });
  }
  if (params.adsSnapshot?.campaigns?.length) {
    const worst = [...params.adsSnapshot.campaigns].sort((a, b) => a.conversions - b.conversions)[0];
    if (worst && worst.conversions < 5) {
      recs.push({
        priority: "medium",
        text: `Pause underperforming ad set "${worst.campaign_name}" (${worst.conversions} conversions).`,
      });
    }
  }
  if (params.criticalAlerts.length > 0) {
    recs.push({
      priority: "medium",
      text: `Resolve ${params.criticalAlerts.length} critical reporting issue(s) before next report.`,
    });
  }
  if (params.strategistSummary) {
    recs.push({ priority: "medium", text: params.strategistSummary.theNextMove });
  }
  if (recs.length === 0) {
    recs.push({
      priority: "medium",
      text: "Maintain current pacing and continue weekly trend checks by channel.",
    });
  }
  return recs.slice(0, 5);
}

export function buildWeeklySummaryText(params: {
  clientName: string;
  website: string | null | undefined;
  urgencyScore: number;
  staleSources: ReportingFreshnessItem[];
  criticalAlerts: ReportingAlertItem[];
  watchAlerts: ReportingAlertItem[];
  actions: ReportingActionItem[];
  kpis: ReportingKpiCard[];
  keywordRows: KeywordHealthRow[];
  socialDailyRows: SocialDailySnapshot[];
  adsSnapshot: AdsSnapshot | null;
  strategistSummary: StrategistSummaryResult | null;
}): string {
  const perfRows = buildWeeklyPerformanceRows({
    socialDailyRows: params.socialDailyRows,
    keywordRows: params.keywordRows,
    adsSnapshot: params.adsSnapshot,
  });
  const rowsWithTrend = perfRows.filter(
    (row) => row.deltaPercent != null && row.deltaAbsolute != null,
  );
  const overallGainLossPercent =
    rowsWithTrend.length > 0
      ? rowsWithTrend.reduce((sum, row) => sum + (row.deltaPercent ?? 0), 0) / rowsWithTrend.length
      : 0;
  const sortedByTrend = [...rowsWithTrend].sort(
    (a, b) => (b.deltaPercent ?? -Infinity) - (a.deltaPercent ?? -Infinity),
  );
  const gains = sortedByTrend.filter((row) => (row.deltaPercent ?? 0) > 0).slice(0, 3);
  const dips = [...sortedByTrend].reverse().filter((row) => (row.deltaPercent ?? 0) < 0).slice(0, 3);
  const recommendations = buildReportRecommendations({
    perfRows,
    adsSnapshot: params.adsSnapshot,
    criticalAlerts: params.criticalAlerts,
    strategistSummary: params.strategistSummary,
  });
  return [
    "Weekly Account Summary",
    `Client: ${params.clientName}`,
    `Website: ${websiteLabel(params.website)}`,
    `Urgency score: ${params.urgencyScore}/100`,
    "",
    "1) Executive Summary",
    `- Overall gain/loss: ${formatChangePercent(overallGainLossPercent)}.`,
    `- Data freshness: ${params.staleSources.length === 0 ? "All key channels fresh." : params.staleSources.map((s) => s.label).join(", ")}`,
    "",
    "2) Gains Highlights (Top 3)",
    ...(gains.length > 0
      ? gains.map((row, index) => `${index + 1}. ${row.label}: ${formatChangePercent(row.deltaPercent)}`)
      : ["1. No positive movers with comparable prior-period data."]),
    "",
    "3) Performance Dips (Bottom 3)",
    ...(dips.length > 0
      ? dips.map((row, index) => `${index + 1}. ${row.label}: ${formatChangePercent(row.deltaPercent)}`)
      : ["1. No negative movers with comparable prior-period data."]),
    "",
    "5) AI-Powered Recommendations",
    ...recommendations.map((rec, index) => `${index + 1}. [${rec.priority}] ${rec.text}`),
    "",
    "Immediate execution queue:",
    ...(params.actions.length > 0
      ? params.actions.slice(0, 3).map((action, index) => `${index + 1}. ${action.title}`)
      : ["1. No high-priority actions detected this week."]),
  ].join("\n");
}

export type TechnicalReportingFinding = {
  id: string;
  channel: "seo" | "ads" | "sitemaps" | "social";
  title: string;
  severity: "critical" | "watch";
  detectedAt: string;
};

export function buildReportingKpis(params: {
  adsSnapshot: AdsSnapshot | null;
  metaAdsSnapshot?: MetaAdsSnapshot | null;
  ga4Snapshot?: Ga4Snapshot | null;
  gscPageMetrics: GscPageMetric[];
  gscSignals: GscSignal[];
  gscSnapshotUpdatedAt: string | null;
  socialDailyRows: SocialDailySnapshot[];
  socialPeriodReach?: Array<{ platform: string; reach: number }>;
  /**
   * The client report's social numbers for its own period (month or
   * quarter). When given, the social cards show that period, not the last
   * 30 days, and socialPostCount must count that period's posts.
   */
  socialPeriod?: SocialPeriodSummary | null;
  socialPostCount: number;
  socialConnected: boolean;
  crawlIssueCount: number;
  technicalFindingCount: number;
  technicalCriticalCount?: number;
  sitemapSnapshot: SitemapSnapshot | null;
  gbpSnapshot: GbpSnapshot | null;
  gbpReviews: GbpReviewRow[];
  lighthouseFetchedAt: string | null;
  crawlUpdatedAt: string | null;
  /**
   * The stored period the Google Ads, Search Console and Analytics numbers
   * cover ("November 2026"). Their cards then say that period, not "30d".
   */
  periodLabel?: string;
}): ReportingKpiCard[] {
  const adsTotals = params.adsSnapshot?.totals;
  const metaAdsTotals = params.metaAdsSnapshot?.totals;
  const metaAdsResults =
    metaAdsTotals != null
      ? (metaAdsTotals.leads ?? 0) +
        (metaAdsTotals.messaging_conversations_started ?? 0) +
        (metaAdsTotals.link_clicks ?? 0)
      : null;
  const gscClicks = params.gscPageMetrics.reduce((sum, row) => sum + row.clicks, 0);
  const gscImpressions = params.gscPageMetrics.reduce((sum, row) => sum + row.impressions, 0);
  const gscCtr = gscImpressions > 0 ? gscClicks / gscImpressions : null;
  const socialCutoff = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).getTime();
  const socialWindow = params.socialDailyRows.filter((row) => {
    const ts = new Date(row.snapshot_date).getTime();
    return Number.isFinite(ts) && ts >= socialCutoff;
  });
  // Reach isn't additive across days (it's de-duplicated per period) or across
  // platforms (Facebook page reach is unavailable → excluded). Use the per-
  // platform reach (Instagram's de-duplicated period reach) instead of summing.
  const socialReach = buildSocialByPlatform(params.socialDailyRows, params.socialPeriodReach ?? [], 30).reduce(
    (sum, p) => sum + (p.reach ?? 0),
    0,
  );
  const socialEngagement = socialWindow.reduce((sum, row) => sum + (row.engagement ?? 0), 0);
  const socialLinkClicks = socialWindow.reduce(
    (sum, row) => sum + (row.link_clicks ?? 0),
    0,
  );
  // Net new followers per platform (Facebook `follows` is a cumulative total →
  // last − first; Instagram is daily-new → summed). Summing raw `follows` would
  // inflate this by orders of magnitude (Facebook's totals get added ~30 times).
  const socialFollows = buildSocialByPlatform(params.socialDailyRows, [], 30).reduce(
    (sum, p) => sum + p.newFollowers,
    0,
  );
  const socialImpressions = socialWindow.reduce((sum, row) => sum + (row.impressions ?? 0), 0);
  const periodSocial = params.socialPeriod ? socialPeriodTotals(params.socialPeriod) : null;
  const seoOpenCount = params.crawlIssueCount + params.technicalFindingCount;
  const seoCriticalCount = params.technicalCriticalCount ?? 0;
  const gscCritical = params.gscSignals.filter((signal) => signal.severity === "critical").length;
  // Use the conversion rate and CPA that the Ads sync stores on the snapshot so
  // the KPI cards and the Ads channel block always agree (single source of
  // truth). Both come from lib/ads/google-ads.ts; conversion_rate is a fraction
  // (0–1), cost_per_conversion is already in dollars.
  const adsConversionRate =
    adsTotals && typeof adsTotals.conversion_rate === "number" ? adsTotals.conversion_rate : null;
  const adsCpa =
    adsTotals && typeof adsTotals.cost_per_conversion === "number"
      ? adsTotals.cost_per_conversion
      : null;
  const auctionRows = params.adsSnapshot?.auction_insights ?? [];
  const auctionOverlapRows = auctionRows.filter(
    (row) => typeof row.overlap_rate === "number",
  );
  const auctionOverlapAvg =
    auctionOverlapRows.length > 0
      ? auctionOverlapRows.reduce((sum, row) => sum + (row.overlap_rate ?? 0), 0) /
        auctionOverlapRows.length
      : null;
  const auctionTopImpressionShare = auctionRows
    .map((row) => row.impression_share)
    .filter((value): value is number => typeof value === "number")
    .reduce((max, value) => Math.max(max, value), -Infinity);
  const hasAuctionTopImpressionShare = Number.isFinite(auctionTopImpressionShare);
  const gbpCutoffUnix = Math.floor((Date.now() - 30 * 24 * 60 * 60 * 1000) / 1000);
  const gbpRecentReviews = params.gbpReviews.filter(
    (row) => typeof row.review_time_unix === "number" && row.review_time_unix >= gbpCutoffUnix,
  );
  const gbpRecentRated = gbpRecentReviews.filter((row) => typeof row.rating === "number");
  const gbpRecentAvgRating =
    gbpRecentRated.length > 0
      ? gbpRecentRated.reduce((sum, row) => sum + (row.rating ?? 0), 0) / gbpRecentRated.length
      : null;
  const byId: Record<string, Omit<ReportingKpiCard, "id">> = {
    "ads-clicks": {
      label: "Ads clicks (30d)",
      value: adsTotals ? Math.round(adsTotals.clicks).toLocaleString() : "Not synced",
      source: "ads",
      definition: "Total ad clicks in the current 30-day snapshot.",
      updated_at: params.adsSnapshot?.updated_at ?? null,
    },
    "ads-cost-30d": {
      label: "Ads Cost (30d)",
      value: adsTotals ? `$${(adsTotals.cost_micros / 1_000_000).toFixed(2)}` : "Not synced",
      source: "ads",
      definition: "Total ad spend across synced campaigns for the current 30-day window.",
      updated_at: params.adsSnapshot?.updated_at ?? null,
    },
    "ads-cpc-30d": {
      label: "Ads Avg CPC (30d)",
      value: adsTotals ? `$${(adsTotals.average_cpc / 1_000_000).toFixed(2)}` : "Not synced",
      source: "ads",
      definition: "Average cost per click from synced Google Ads campaigns.",
      updated_at: params.adsSnapshot?.updated_at ?? null,
    },
    "ads-conversion-rate-30d": {
      label: "Ads Conversion Rate (30d)",
      value:
        adsConversionRate == null
          ? "Not synced"
          : `${(adsConversionRate * 100).toFixed(2)}%`,
      source: "ads",
      definition: "Conversions divided by clicks over the current 30-day window.",
      updated_at: params.adsSnapshot?.updated_at ?? null,
    },
    "ads-calls-30d": {
      label: "Calls from ads (30d)",
      value: adsTotals ? Math.round(adsTotals.phone_calls ?? 0).toLocaleString() : "Not synced",
      source: "ads",
      definition:
        "Phone calls driven by ads (via call assets / call-only ads) in the current 30-day window.",
      updated_at: params.adsSnapshot?.updated_at ?? null,
    },
    "ads-cpa-30d": {
      label: "Ads CPA (30d)",
      value: adsCpa == null ? "Not synced" : `$${adsCpa.toFixed(2)}`,
      source: "ads",
      definition: "Average ad cost per conversion over the current 30-day window.",
      updated_at: params.adsSnapshot?.updated_at ?? null,
    },
    "meta-ads-spend-30d": {
      label: "Meta Ads Spend (30d)",
      value: metaAdsTotals ? `$${metaAdsTotals.spend.toFixed(2)}` : "Not synced",
      source: "meta_ads",
      definition: "Total Facebook/Instagram ad spend in the current 30-day snapshot.",
      updated_at: params.metaAdsSnapshot?.updated_at ?? null,
    },
    "meta-ads-reach-30d": {
      label: "Meta Ads Reach (30d)",
      value: metaAdsTotals ? Math.round(metaAdsTotals.reach).toLocaleString() : "Not synced",
      source: "meta_ads",
      definition: "Unique people reached by paid Facebook/Instagram ads in the current 30-day snapshot.",
      updated_at: params.metaAdsSnapshot?.updated_at ?? null,
    },
    "meta-ads-results-30d": {
      label: "Meta Ads Results (30d)",
      value: metaAdsResults == null ? "Not synced" : Math.round(metaAdsResults).toLocaleString(),
      source: "meta_ads",
      definition: "Leads + messaging conversations + link clicks from paid Meta ads over the current 30-day window.",
      updated_at: params.metaAdsSnapshot?.updated_at ?? null,
    },
    "gsc-clicks": {
      label: "Search clicks (30d)",
      value: params.gscSnapshotUpdatedAt ? gscClicks.toLocaleString() : "Not synced",
      source: "search_console",
      definition: "Total Search Console page clicks for the latest 30-day range.",
      updated_at: params.gscSnapshotUpdatedAt,
    },
    "gsc-ctr-30d": {
      label: "Search CTR (30d)",
      value: gscCtr == null ? "Not synced" : `${(gscCtr * 100).toFixed(2)}%`,
      source: "search_console",
      definition: "Search clicks divided by impressions for the latest synced window.",
      updated_at: params.gscSnapshotUpdatedAt,
    },
    "social-reach": {
      label: "Social reach (30d)",
      value: params.socialConnected ? socialReach.toLocaleString() : "Not connected",
      source: "social",
      definition:
        "De-duplicated period reach per platform over the last 30 days (Instagram; Facebook page reach is unavailable from Meta and excluded).",
      updated_at: params.socialDailyRows[0]?.created_at ?? null,
    },
    "social-engagement": {
      label: "Social engagement (30d)",
      value: params.socialConnected ? socialEngagement.toLocaleString() : "Not connected",
      source: "social",
      definition: "Summed social engagement over the last 30 days.",
      updated_at: params.socialDailyRows[0]?.created_at ?? null,
    },
    "social-link-clicks-30d": {
      label: "Social Link Clicks (30d)",
      value: params.socialConnected ? socialLinkClicks.toLocaleString() : "Not connected",
      source: "social",
      definition: "Summed outbound link clicks from synced social insights over 30 days.",
      updated_at: params.socialDailyRows[0]?.created_at ?? null,
    },
    "social-follows-30d": {
      label: "Social Follows (30d)",
      value: params.socialConnected ? socialFollows.toLocaleString() : "Not connected",
      source: "social",
      definition: "Total follows gained from synced social insights over 30 days.",
      updated_at: params.socialDailyRows[0]?.created_at ?? null,
    },
    "social-posts-tracked": {
      label: "Social Posts Tracked (30d)",
      value: params.socialConnected ? String(params.socialPostCount) : "Not connected",
      source: "social",
      definition: "Number of social posts stored in the latest sync window.",
      updated_at: params.socialDailyRows[0]?.created_at ?? null,
    },
    "social-impressions-30d": {
      label: "Social Impressions (30d)",
      value: params.socialConnected ? socialImpressions.toLocaleString() : "Not connected",
      source: "social",
      definition: "Summed social impressions over the last 30 days.",
      updated_at: params.socialDailyRows[0]?.created_at ?? null,
    },
    "seo-open": {
      label: "SEO open issues",
      value: String(seoOpenCount),
      source: "seo",
      definition: "Combined SEO findings from technical checks and crawl results.",
      updated_at: params.lighthouseFetchedAt ?? params.crawlUpdatedAt ?? null,
    },
    "seo-critical-issues": {
      label: "SEO Critical Issues",
      value: String(seoCriticalCount),
      source: "seo",
      definition: "Count of critical-severity technical SEO findings currently detected.",
      updated_at: params.lighthouseFetchedAt ?? params.crawlUpdatedAt ?? null,
    },
    "gsc-critical": {
      label: "GSC critical signals",
      value: String(gscCritical),
      source: "search_console",
      definition: "Critical Search Console signals requiring attention.",
      updated_at: params.gscSnapshotUpdatedAt,
    },
    "sitemaps-stale": {
      label: "Stale sitemap URLs",
      value: params.sitemapSnapshot ? String(params.sitemapSnapshot.stale_90_count) : "Not synced",
      source: "sitemaps",
      definition: "URLs flagged as stale based on 90+ day age from sitemap metadata.",
      updated_at: params.sitemapSnapshot?.updated_at ?? null,
    },
    "sitemaps-url-count": {
      label: "Sitemap URL Count",
      value: params.sitemapSnapshot ? String(params.sitemapSnapshot.url_count) : "Not synced",
      source: "sitemaps",
      definition: "Total URLs discovered in the most recent sitemap sync.",
      updated_at: params.sitemapSnapshot?.updated_at ?? null,
    },
    "ads-ctr": {
      label: "Ads CTR (30d)",
      value: adsTotals ? `${(adsTotals.ctr * 100).toFixed(2)}%` : "Not synced",
      source: "ads",
      definition: "Click-through-rate from current Google Ads snapshot.",
      updated_at: params.adsSnapshot?.updated_at ?? null,
    },
    "ads-search-impression-share": {
      label: "Ads Search IS (30d)",
      value:
        adsTotals && typeof adsTotals.search_impression_share === "number"
          ? `${(adsTotals.search_impression_share * 100).toFixed(2)}%`
          : "Not synced",
      source: "ads",
      definition: "Search impression share across synced campaigns.",
      updated_at: params.adsSnapshot?.updated_at ?? null,
    },
    "ads-rank-lost-is": {
      label: "Ads Lost IS (Rank)",
      value:
        adsTotals && typeof adsTotals.search_rank_lost_impression_share === "number"
          ? `${(adsTotals.search_rank_lost_impression_share * 100).toFixed(2)}%`
          : "Not synced",
      source: "ads",
      definition: "Estimated lost search impression share due to rank.",
      updated_at: params.adsSnapshot?.updated_at ?? null,
    },
    "ads-budget-lost-is": {
      label: "Ads Lost IS (Budget)",
      value:
        adsTotals && typeof adsTotals.search_budget_lost_impression_share === "number"
          ? `${(adsTotals.search_budget_lost_impression_share * 100).toFixed(2)}%`
          : "Not synced",
      source: "ads",
      definition: "Estimated lost search impression share due to budget.",
      updated_at: params.adsSnapshot?.updated_at ?? null,
    },
    "ads-auction-competitors": {
      label: "Ads Auction Competitors",
      value: params.adsSnapshot?.auction_insights?.length
        ? String(new Set(params.adsSnapshot.auction_insights.map((row) => row.domain)).size)
        : "Not available",
      source: "ads",
      definition: "Unique competitor domains returned by auction insights.",
      updated_at: params.adsSnapshot?.updated_at ?? null,
    },
    "ads-auction-overlap-avg": {
      label: "Auction Overlap Rate (avg)",
      value:
        auctionOverlapAvg == null ? "Not available" : `${(auctionOverlapAvg * 100).toFixed(2)}%`,
      source: "ads",
      definition: "Average overlap rate across competitor domains in auction insights.",
      updated_at: params.adsSnapshot?.updated_at ?? null,
    },
    "ads-auction-top-impression-share": {
      label: "Top Competitor Impr. Share",
      value: hasAuctionTopImpressionShare
        ? `${(auctionTopImpressionShare * 100).toFixed(2)}%`
        : "Not available",
      source: "ads",
      definition: "Highest competitor impression share observed in auction insights.",
      updated_at: params.adsSnapshot?.updated_at ?? null,
    },
    "gsc-impressions": {
      label: "Search impressions (30d)",
      value: params.gscSnapshotUpdatedAt ? gscImpressions.toLocaleString() : "Not synced",
      source: "search_console",
      definition: "Total Search Console impressions for the latest sync window.",
      updated_at: params.gscSnapshotUpdatedAt,
    },
    "website-total-sessions": {
      label: "Website Sessions (30d)",
      value: ga4Kpi(params.ga4Snapshot, (t) => t.sessions, (v) => v.toLocaleString()),
      source: "ga4",
      definition: "Total GA4 sessions for the latest reporting window.",
      updated_at: params.ga4Snapshot?.updated_at ?? null,
    },
    "website-users": {
      label: "Website Users (30d)",
      value: ga4Kpi(params.ga4Snapshot, (t) => t.users, (v) => v.toLocaleString()),
      source: "ga4",
      definition: "Total GA4 users for the latest reporting window.",
      updated_at: params.ga4Snapshot?.updated_at ?? null,
    },
    "website-engagement-rate": {
      label: "Website Engagement Rate (30d)",
      value: ga4Kpi(params.ga4Snapshot, (t) => t.engagement_rate, (v) => `${(v * 100).toFixed(1)}%`),
      source: "ga4",
      definition: "GA4 engagement rate for the latest reporting window.",
      updated_at: params.ga4Snapshot?.updated_at ?? null,
    },
    "website-avg-engagement-time": {
      label: "Website Avg Engagement Time",
      value: ga4Kpi(params.ga4Snapshot, (t) => t.avg_engagement_time_seconds, (v) => formatEngagementTime(v)),
      source: "ga4",
      definition: "Average engagement time per session from GA4.",
      updated_at: params.ga4Snapshot?.updated_at ?? null,
    },
    "gbp-rating": {
      label: "GBP Rating",
      value:
        typeof params.gbpSnapshot?.rating === "number"
          ? `${params.gbpSnapshot.rating.toFixed(2)} / 5`
          : "Not synced",
      source: "gbp",
      definition: "Current Google Business Profile average review rating.",
      updated_at: params.gbpSnapshot?.updated_at ?? null,
    },
    "gbp-review-count": {
      label: "GBP Review Count",
      value:
        typeof params.gbpSnapshot?.user_ratings_total === "number"
          ? params.gbpSnapshot.user_ratings_total.toLocaleString()
          : "Not synced",
      source: "gbp",
      definition: "Total Google reviews on the connected Business Profile.",
      updated_at: params.gbpSnapshot?.updated_at ?? null,
    },
    "gbp-reviews-30d": {
      label: "GBP New Reviews (30d)",
      value: params.gbpSnapshot ? String(gbpRecentReviews.length) : "Not synced",
      source: "gbp",
      definition: "Reviews with publish time in the last 30 days.",
      updated_at: params.gbpSnapshot?.updated_at ?? null,
    },
    "gbp-review-sentiment-30d": {
      label: "GBP Review Sentiment (30d)",
      value:
        gbpRecentAvgRating == null ? "Not enough data" : `${gbpRecentAvgRating.toFixed(2)} / 5`,
      source: "gbp",
      definition: "Average star rating of recent reviews in the last 30 days.",
      updated_at: params.gbpSnapshot?.updated_at ?? null,
    },
  };
  const cards = REPORTING_METRIC_REGISTRY.map((item) => {
    const metric = byId[item.id];
    return {
      id: item.id,
      label: metric?.label ?? item.label,
      value: metric?.value ?? "N/A",
      source: metric?.source ?? item.source,
      definition: metric?.definition ?? "No metric definition available.",
      updated_at: metric?.updated_at ?? null,
    };
  });
  const periodLabel = params.periodLabel;
  const withSocial = periodSocial && params.socialConnected
    ? cards.map((card) => socialPeriodCard(card, periodSocial, params.socialPostCount, periodLabel ?? "the report period"))
    : cards;
  if (!periodLabel) return withSocial;
  return withSocial.map((card) => {
    if (!STORED_PERIOD_SOURCES.has(card.source) || NIGHTLY_ONLY_CARDS.has(card.id)) return card;
    const window = /\s*(in|over|for|from) (the )?(current|latest)( 30-day)?( synced| sync)?( Google Ads)? (snapshot|window|range)\.?$/;
    return {
      ...card,
      label: card.label.replace(/\s*\(30d\)$/, ""),
      definition: window.test(card.definition)
        ? card.definition.replace(window, ` for ${periodLabel}.`)
        : `${card.definition} Covers ${periodLabel}.`,
    };
  });
}

/**
 * A social card with the report period's number (Dec 14 2026). Reach has no
 * period number (Facebook gives none; Instagram's is a rolling 30 days), so
 * its card is left as is and the client report hides it.
 */
function socialPeriodCard(
  card: ReportingKpiCard,
  totals: ReturnType<typeof socialPeriodTotals>,
  postCount: number,
  periodLabel: string,
): ReportingKpiCard {
  const name = (p: string) => (p === "facebook" ? "Facebook" : "Instagram");
  const set = (label: string, total: SocialPeriodTotal | null, value: string | null, definition: string): ReportingKpiCard => {
    // A total missing a platform says so, so it doesn't read as complete.
    const note =
      total && total.value != null && total.missing.length > 0
        ? ` ${total.missing.map(name).join(" and ")} has none stored, so this is ${name(
            ["facebook", "instagram"].find((p) => !total.missing.includes(p as "facebook" | "instagram")) ?? "facebook",
          )} only.`
        : "";
    return {
      ...card,
      label,
      value: value ?? (total?.value == null ? "Not available" : total.value.toLocaleString()),
      definition: `${definition} for ${periodLabel}.${note}`,
    };
  };
  switch (card.id) {
    case "social-engagement":
      return set("Social engagement", totals.engagement, null, "Facebook and Instagram engagement added up");
    case "social-link-clicks-30d":
      return set("Social Link Clicks", totals.linkClicks, null, "Link clicks from social insights added up");
    case "social-follows-30d":
      return set(
        "Social Follows",
        totals.newFollowers,
        null,
        "Followers gained (Facebook: follower total at the end minus at the start; Instagram: daily new followers added up)",
      );
    case "social-impressions-30d":
      return set("Social Impressions", totals.impressions, null, "Social impressions added up");
    case "social-posts-tracked":
      return set("Social Posts", null, String(postCount), "Social posts published");
    default:
      return card;
  }
}

/** KPI sources whose numbers come from the stored period in a client report. */
const STORED_PERIOD_SOURCES = new Set<string>(["ads", "ga4", "search_console"]);
/** Cards of those sources that still read the nightly sync (alerts, not period numbers). */
const NIGHTLY_ONLY_CARDS = new Set<string>(["gsc-critical"]);

export function buildReportingFreshness(params: {
  adsUpdatedAt: string | null;
  gscUpdatedAt: string | null;
  socialUpdatedAt: string | null;
  lighthouseOrCrawlUpdatedAt: string | null;
  sitemapUpdatedAt: string | null;
  gbpUpdatedAt: string | null;
  hasGa4Property: boolean;
}): ReportingFreshnessItem[] {
  const now = Date.now();
  const getStatus = (value: string | null | undefined): ReportingFreshnessItem["status"] => {
    if (!value) return "missing";
    const ageDays = (now - new Date(value).getTime()) / (1000 * 60 * 60 * 24);
    if (!Number.isFinite(ageDays)) return "missing";
    return ageDays > 14 ? "stale" : "fresh";
  };
  return [
    { source: "ads", label: "Google Ads", updated_at: params.adsUpdatedAt, status: getStatus(params.adsUpdatedAt) },
    {
      source: "search_console",
      label: "Search Console",
      updated_at: params.gscUpdatedAt,
      status: getStatus(params.gscUpdatedAt),
    },
    { source: "social", label: "Social", updated_at: params.socialUpdatedAt, status: getStatus(params.socialUpdatedAt) },
    {
      source: "seo",
      label: "SEO (Lighthouse + Crawl)",
      updated_at: params.lighthouseOrCrawlUpdatedAt,
      status: getStatus(params.lighthouseOrCrawlUpdatedAt),
    },
    { source: "sitemaps", label: "Sitemaps", updated_at: params.sitemapUpdatedAt, status: getStatus(params.sitemapUpdatedAt) },
    {
      source: "gbp",
      label: "Google Business Profile",
      updated_at: params.gbpUpdatedAt,
      status: getStatus(params.gbpUpdatedAt),
    },
    { source: "ga4", label: "GA4", updated_at: null, status: params.hasGa4Property ? "fresh" : "missing" },
  ];
}

export function buildReportingAlerts(params: {
  technicalFindings: TechnicalReportingFinding[];
  gscSignals: GscSignal[];
  adsSignals: Array<{ id: number; title: string; severity: "critical" | "watch"; created_at: string }>;
  socialSignals: Array<{ id: number; title: string; severity: "critical" | "watch"; created_at: string }>;
}): ReportingAlertItem[] {
  const baseAlerts: ReportingAlertItem[] = params.technicalFindings.map((finding) => ({
    id: finding.id,
    source: finding.channel === "seo" ? "seo" : finding.channel === "ads" ? "ads" : finding.channel === "social" ? "social" : "sitemaps",
    title: finding.title,
    severity: finding.severity,
    detected_at: finding.detectedAt,
  }));
  const gscAlerts: ReportingAlertItem[] = params.gscSignals.map((signal) => ({
    id: `gsc-${signal.id}`,
    source: "search_console",
    title: signal.title,
    severity: signal.severity,
    detected_at: signal.created_at,
  }));
  const adsAlerts: ReportingAlertItem[] = params.adsSignals.map((signal) => ({
    id: `ads-${signal.id}`,
    source: "ads",
    title: signal.title,
    severity: signal.severity,
    detected_at: signal.created_at,
  }));
  const socialAlerts: ReportingAlertItem[] = params.socialSignals.map((signal) => ({
    id: `social-${signal.id}`,
    source: "social",
    title: signal.title,
    severity: signal.severity,
    detected_at: signal.created_at,
  }));
  return [...baseAlerts, ...gscAlerts, ...adsAlerts, ...socialAlerts]
    .sort((left, right) => {
      if (left.severity !== right.severity) return left.severity === "critical" ? -1 : 1;
      const leftTs = left.detected_at ? new Date(left.detected_at).getTime() : 0;
      const rightTs = right.detected_at ? new Date(right.detected_at).getTime() : 0;
      return rightTs - leftTs;
    })
    .slice(0, 20);
}

export function buildReportingActions(params: {
  client: ClientRow;
  freshness: ReportingFreshnessItem[];
  alerts: ReportingAlertItem[];
}): ReportingActionItem[] {
  const items: ReportingActionItem[] = [];
  if (params.client.needs_reply) {
    items.push({
      id: "reply-client",
      title: "Respond to latest client communication",
      detail: "Client-authored communication is the latest touchpoint.",
      owner: "strategist",
      priority: "high",
    });
  }
  if (!(params.client.sc_url ?? "").trim()) {
    items.push({
      id: "set-sc-url",
      title: "Set Search Console property URL",
      detail: "Search Console diagnostics are limited until this is configured.",
      owner: "strategist",
      priority: "high",
    });
  }
  if (!(params.client.ads_customer_id ?? "").trim()) {
    items.push({
      id: "set-ads-id",
      title: "Set Google Ads customer ID",
      detail: "Ads sync and campaign diagnostics need a valid customer ID.",
      owner: "strategist",
      priority: "high",
    });
  }
  for (const freshness of params.freshness) {
    if (freshness.source === "ga4") continue;
    if (freshness.status === "stale" || freshness.status === "missing") {
      items.push({
        id: `sync-${freshness.source}`,
        title: `Refresh ${freshness.label} data`,
        detail: freshness.updated_at ? `Last updated ${freshness.updated_at}.` : "No data has been synced yet.",
        owner: "ops",
        priority: freshness.status === "missing" ? "high" : "medium",
      });
    }
  }
  for (const alert of params.alerts) {
    if (alert.severity !== "critical") continue;
    items.push({
      id: `critical-${alert.id}`,
      title: `Address critical ${alert.source.replace("_", " ")} issue`,
      detail: alert.title,
      owner: alert.source === "seo" ? "help_desk" : "strategist",
      priority: "high",
    });
    if (items.length >= 8) break;
  }
  if (!(params.client.ga4_property_id ?? "").trim()) {
    items.push({
      id: "set-ga4-id",
      title: "Add GA4 property ID",
      detail: "Prepares this account for upcoming GA4 reporting sync.",
      owner: "strategist",
      priority: "low",
    });
  }
  const rank = (priority: ReportingActionItem["priority"]) => (priority === "high" ? 0 : priority === "medium" ? 1 : 2);
  return items
    .filter((item, index, all) => all.findIndex((x) => x.id === item.id) === index)
    .sort((a, b) => rank(a.priority) - rank(b.priority))
    .slice(0, 5);
}

function toPeriodMetric(
  label: string,
  current: number | null,
  previous: number | null,
  valueSuffix?: string,
  valuePrefix?: string,
): ReportPeriodMetric {
  const deltaAbsolute = current == null || previous == null ? null : current - previous;
  const deltaPercent =
    current == null || previous == null || previous === 0
      ? null
      : ((current - previous) / previous) * 100;
  return { label, current, previous, deltaAbsolute, deltaPercent, valueSuffix, valuePrefix };
}

/** Coerces a possibly-missing GA4 number (real snapshots can have undefined
 *  totals fields even though the type says number). */
function gaNum(v: number | null | undefined): number | null {
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}

/** Formats a GA4 KPI value, falling back to a clear status when not available. */
function ga4Kpi(
  snapshot: Ga4Snapshot | null | undefined,
  pick: (totals: Ga4Snapshot["totals"]) => number | null | undefined,
  fmt: (value: number) => string,
): string {
  if (!snapshot) return "Not synced";
  const value = gaNum(pick(snapshot.totals));
  return value == null ? "—" : fmt(value);
}

/** Seconds → "1m 23s" / "45s". */
function formatEngagementTime(seconds: number): string {
  const total = Math.round(seconds);
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  return mins > 0 ? `${mins}m ${secs}s` : `${secs}s`;
}

function buildGa4ChannelBlock(params: {
  hasGa4Property: boolean;
  ga4Snapshot?: Ga4Snapshot | null;
}): ReportChannelBlock {
  if (!params.hasGa4Property) {
    return {
      source: "ga4",
      title: "Google Analytics 4",
      connected: false,
      status: "not_connected",
      summary: "GA4 property is not configured for this client.",
      metrics: [],
    };
  }
  const snapshot = params.ga4Snapshot;
  if (!snapshot) {
    return {
      source: "ga4",
      title: "Google Analytics 4",
      connected: true,
      status: "no_data",
      summary: "GA4 property is configured but no snapshot has been synced for this window.",
      metrics: [],
    };
  }

  const t = snapshot.totals ?? ({} as Ga4Snapshot["totals"]);
  const prev = snapshot.previous_totals;
  const rate = (v: number | null | undefined) => {
    const n = gaNum(v);
    return n == null ? null : n * 100;
  };
  const metrics: ReportPeriodMetric[] = [
    toPeriodMetric("Sessions", gaNum(t.sessions), gaNum(prev?.sessions)),
    toPeriodMetric("Users", gaNum(t.users), gaNum(prev?.users)),
    toPeriodMetric("New Users", gaNum(t.new_users), gaNum(prev?.new_users)),
    toPeriodMetric("Engagement Rate", rate(t.engagement_rate), rate(prev?.engagement_rate), "%"),
    toPeriodMetric("Conversions", gaNum(t.conversions), gaNum(prev?.conversions)),
    toPeriodMetric("Engaged Sessions", gaNum(t.engaged_sessions), gaNum(prev?.engaged_sessions)),
    toPeriodMetric("Bounce Rate", rate(t.bounce_rate), rate(prev?.bounce_rate), "%"),
    toPeriodMetric(
      "Avg Session Duration",
      gaNum(t.avg_session_duration_seconds) == null ? null : Math.round(t.avg_session_duration_seconds!),
      gaNum(prev?.avg_session_duration_seconds) == null ? null : Math.round(prev!.avg_session_duration_seconds!),
      "s",
    ),
    toPeriodMetric("Views per Session", gaNum(t.views_per_session), gaNum(prev?.views_per_session)),
    toPeriodMetric("Events per Session", gaNum(t.events_per_session), gaNum(prev?.events_per_session)),
  ];

  return {
    source: "ga4",
    title: "Google Analytics 4",
    connected: true,
    status: "ready",
    summary: `GA4 snapshot ${snapshot.start_date} to ${snapshot.end_date}.`,
    metrics,
    channelBreakdown: (snapshot.channel_breakdown ?? []).map((row) => ({
      channel: row.channel,
      sessions: gaNum(row.sessions) ?? 0,
      users: gaNum(row.users) ?? 0,
      engagementRate: gaNum(row.engagement_rate) ?? 0,
    })),
    topPages: (snapshot.top_pages ?? []).map((row) => ({
      pagePath: row.page_path,
      sessions: gaNum(row.sessions) ?? 0,
      engagementRate: gaNum(row.engagement_rate) ?? 0,
    })),
    // Pass-through breakdowns for the new toggleable report sections.
    conversionsByEvent: snapshot.conversions_by_event ?? [],
    geoBreakdown: snapshot.geo_breakdown ?? [],
    deviceBreakdown: snapshot.device_breakdown ?? [],
    sourceMediumBreakdown: snapshot.source_medium_breakdown ?? [],
    newVsReturning: snapshot.new_vs_returning ?? [],
    sessionsTrend: snapshot.sessions_trend ?? [],
    landingPages: snapshot.landing_pages ?? [],
  };
}

function buildAdsChannelBlock(params: {
  adsSnapshot: AdsSnapshot | null;
  previousAdsSnapshot?: AdsSnapshot | null;
}): ReportChannelBlock {
  const snapshot = params.adsSnapshot;
  if (!snapshot) {
    return {
      source: "ads",
      title: "Google Ads",
      connected: false,
      status: "no_data",
      summary: "No Google Ads snapshot found for this report window.",
      metrics: [],
    };
  }
  const totals = snapshot.totals;
  const prev = params.previousAdsSnapshot?.totals ?? null;
  function safeN(v: number | null | undefined): number | null {
    if (v == null || Number.isNaN(v)) return null;
    return v;
  }
  return {
    source: "ads",
    title: "Google Ads",
    connected: true,
    status: "ready",
    summary: `Ads snapshot ${snapshot.start_date} to ${snapshot.end_date}.`,
    metrics: [
      toPeriodMetric("Ad Clicks", safeN(totals.clicks), safeN(prev?.clicks)),
      toPeriodMetric("Impressions", safeN(totals.impressions), safeN(prev?.impressions)),
      toPeriodMetric("Conversions", safeN(totals.conversions), safeN(prev?.conversions)),
      toPeriodMetric(
        "Click-Through Rate",
        safeN(totals.ctr) != null ? (totals.ctr as number) * 100 : null,
        safeN(prev?.ctr) != null ? (prev!.ctr as number) * 100 : null,
        "%",
      ),
      toPeriodMetric(
        "Avg Cost Per Click",
        safeN(totals.average_cpc) != null ? (totals.average_cpc as number) / 1_000_000 : null,
        safeN(prev?.average_cpc) != null ? (prev!.average_cpc as number) / 1_000_000 : null,
        undefined,
        "$",
      ),
      toPeriodMetric("Cost Per Conversion", safeN(totals.cost_per_conversion), safeN(prev?.cost_per_conversion), undefined, "$"),
      toPeriodMetric("ROAS", safeN(totals.roas), safeN(prev?.roas)),
      toPeriodMetric("Interactions", safeN(totals.interactions), safeN(prev?.interactions)),
      toPeriodMetric("All Conversions", safeN(totals.all_conversions), safeN(prev?.all_conversions)),
      toPeriodMetric("View-Through Conv.", safeN(totals.view_through_conversions), safeN(prev?.view_through_conversions)),
      toPeriodMetric("Conversion Value", safeN(totals.conversions_value), safeN(prev?.conversions_value), undefined, "$"),
      toPeriodMetric(
        "Conversion Rate",
        safeN(totals.conversion_rate) != null ? (totals.conversion_rate as number) * 100 : null,
        safeN(prev?.conversion_rate) != null ? (prev!.conversion_rate as number) * 100 : null,
        "%",
      ),
      // Impression share (and lost share) is kept in the stored pull but left off
      // the client report: Tom wants it for an internal strategist view only.
    ],
  };
}

function buildMetaAdsChannelBlock(params: {
  metaAdsSnapshot: MetaAdsSnapshot | null;
  previousMetaAdsSnapshot?: MetaAdsSnapshot | null;
}): ReportChannelBlock {
  const snapshot = params.metaAdsSnapshot;
  if (!snapshot) {
    return {
      source: "meta_ads",
      title: "Facebook/Instagram Ads",
      connected: false,
      status: "no_data",
      summary: "No Meta Ads snapshot found for this report window.",
      metrics: [],
    };
  }
  const totals = snapshot.totals;
  const prev = params.previousMetaAdsSnapshot?.totals ?? null;
  function safeN(v: number | null | undefined): number | null {
    if (v == null || Number.isNaN(v)) return null;
    return v;
  }
  // "Results" for the campaigns table: the best available conversion action.
  const bestResult = (
    t: MetaAdsSnapshot["campaigns"][number] | MetaAdsSnapshot["totals"],
  ): number | null =>
    safeN(t.leads) ?? safeN(t.messaging_conversations_started) ?? safeN(t.link_clicks);
  return {
    source: "meta_ads",
    title: "Facebook/Instagram Ads",
    connected: true,
    status: "ready",
    summary: `Meta Ads snapshot ${snapshot.start_date} to ${snapshot.end_date}.`,
    metrics: [
      toPeriodMetric("Ad Spend", safeN(totals.spend), safeN(prev?.spend), undefined, "$"),
      toPeriodMetric("Reach", safeN(totals.reach), safeN(prev?.reach)),
      toPeriodMetric("Impressions", safeN(totals.impressions), safeN(prev?.impressions)),
      toPeriodMetric("Frequency", safeN(totals.frequency), safeN(prev?.frequency)),
      toPeriodMetric("Clicks", safeN(totals.clicks), safeN(prev?.clicks)),
      toPeriodMetric("Click-Through Rate", safeN(totals.ctr), safeN(prev?.ctr), "%"),
      toPeriodMetric("Cost Per Click", safeN(totals.cpc), safeN(prev?.cpc), undefined, "$"),
      toPeriodMetric("Cost Per 1K (CPM)", safeN(totals.cpm), safeN(prev?.cpm), undefined, "$"),
      toPeriodMetric("Link Clicks", safeN(totals.link_clicks), safeN(prev?.link_clicks)),
      toPeriodMetric("Leads", safeN(totals.leads), safeN(prev?.leads)),
      toPeriodMetric("Messages Started", safeN(totals.messaging_conversations_started), safeN(prev?.messaging_conversations_started)),
      toPeriodMetric("Purchases", safeN(totals.purchases), safeN(prev?.purchases)),
      toPeriodMetric("ROAS", safeN(totals.purchase_roas), safeN(prev?.purchase_roas)),
    ],
    campaigns: snapshot.campaigns.slice(0, 8).map((c) => ({
      name: c.campaign_name,
      spend: c.spend,
      reach: c.reach,
      clicks: c.clicks,
      results: bestResult(c),
    })),
  };
}

type SiteSearchTotals = SearchTotals & { startDate: string | null; endDate: string | null; source: "daily" | "pages" };

function buildSearchConsoleChannelBlock(params: {
  gscCurrentPageMetrics: GscPageMetric[];
  gscPreviousPageMetrics: GscPageMetric[];
  /** Whole-site totals for the current and previous search periods, when known. */
  siteTotals?: { current: SiteSearchTotals | null; previous: SearchTotals | null } | null;
}): ReportChannelBlock {
  const current = params.siteTotals?.current ?? null;
  if (params.gscCurrentPageMetrics.length === 0 && !current) {
    return {
      source: "search_console",
      title: "Google Search Console",
      connected: false,
      status: "no_data",
      summary: "No Search Console page metrics found for this client.",
      metrics: [],
    };
  }
  // Whole-site totals when we have them; otherwise the listed pages added up.
  // A previous period that was never captured is null ("no earlier data"), not
  // zero, so it never shows as a 100% rise.
  const now = current ?? sumSearchRows(params.gscCurrentPageMetrics);
  const previous: SearchTotals | null =
    params.siteTotals !== undefined
      ? params.siteTotals?.previous ?? null
      : params.gscPreviousPageMetrics.length > 0
        ? sumSearchRows(params.gscPreviousPageMetrics)
        : null;
  return {
    source: "search_console",
    title: "Google Search Console",
    connected: true,
    status: "ready",
    summary:
      current?.source === "daily"
        ? "Whole-site Search Console totals for the latest captured period."
        : "Search Console totals added up from the pages it listed.",
    metrics: [
      toPeriodMetric("Clicks", now.clicks, previous ? previous.clicks : null),
      toPeriodMetric("Impressions", now.impressions, previous ? previous.impressions : null),
      toPeriodMetric("CTR", now.ctrPercent, previous ? previous.ctrPercent : null, "%"),
    ],
  };
}

type KeywordMetricInput = {
  query: string;
  clicks: number;
  impressions: number;
  position: number;
  /** Whether the row is the report's period or the one before it. */
  period: "current" | "previous";
};

/** What the keyword trend calls the two periods: "November 2026" and "October 2026". */
type PeriodNames = { current: string; previous: string };

/**
 * One row per tracked keyword: its current 28-day numbers against the 28 days
 * before. Never a sum across snapshots (each is already a 28-day total). A
 * keyword missing from a period (outside Google's top 100 queries, or the
 * period was not captured) is null, shown as "—", not zero.
 */
function buildKeywordRows(params: {
  managedKeywords: ManagedKeyword[];
  gscQueryMetrics: KeywordMetricInput[];
  periodNames?: PeriodNames;
}): ReportKeywordRow[] {
  const names = params.periodNames ?? { current: "This period", previous: "Previous period" };
  const byKey = new Map<string, { current?: KeywordMetricInput; previous?: KeywordMetricInput }>();
  for (const row of params.gscQueryMetrics) {
    const key = row.query.trim().toLowerCase();
    const entry = byKey.get(key) ?? {};
    entry[row.period] = row;
    byKey.set(key, entry);
  }
  return params.managedKeywords
    .filter((keyword) => keyword.isActive)
    .map((keyword) => {
      const entry = byKey.get(keyword.keyword.trim().toLowerCase()) ?? {};
      const current = entry.current ?? null;
      const previous = entry.previous ?? null;
      const currentPosition = current && Number.isFinite(current.position) ? current.position : null;
      const previousPosition = previous && Number.isFinite(previous.position) ? previous.position : null;
      const positionDelta =
        currentPosition == null || previousPosition == null ? null : currentPosition - previousPosition;
      const trend: ReportKeywordTrendPoint[] = [
        ...(current
          ? [{ snapshotLabel: names.current, clicks: current.clicks, impressions: current.impressions, position: currentPosition }]
          : []),
        ...(previous
          ? [{ snapshotLabel: names.previous, clicks: previous.clicks, impressions: previous.impressions, position: previousPosition }]
          : []),
      ];
      return {
        keyword: keyword.keyword,
        tag: keyword.tag,
        priority: keyword.priority,
        currentPosition,
        previousPosition,
        positionDelta,
        currentClicks: current ? current.clicks : null,
        previousClicks: previous ? previous.clicks : null,
        droppedBy3Plus: (positionDelta ?? 0) >= 3,
        trend,
      };
    });
}

export function buildKeywordSection(params: {
  managedKeywords: ManagedKeyword[];
  gscQueryMetrics: KeywordMetricInput[];
  periodNames?: PeriodNames;
}): ReportKeywordSection {
  const rows = buildKeywordRows(params);
  const dropped = rows.filter((row) => row.droppedBy3Plus).length;
  return {
    managedKeywords: params.managedKeywords,
    rows,
    summary:
      rows.length === 0
        ? "No managed keywords configured yet."
        : `${rows.length} tracked keyword(s), ${dropped} with position drops >= 3.`,
  };
}

export function buildClientReportModel(params: {
  client: ClientRow;
  generatedAt: string;
  reportingWindowLabel: string;
  /** What the numbers are compared with: "October 2026". */
  comparisonLabel?: string;
  /** When the sections that are not stored per period were last read. */
  latestAsOf?: { rankings: string | null; gbp: string | null };
  urgencyScore: number;
  kpis: ReportingKpiCard[];
  alerts: ReportingAlertItem[];
  freshness: ReportingFreshnessItem[];
  actions: ReportingActionItem[];
  keywordRows: KeywordHealthRow[];
  socialDailyRows: SocialDailySnapshot[];
  socialPeriodReach?: Array<{ platform: string; reach: number }>;
  /** The report period's social numbers (see load-report). */
  socialPeriod?: SocialPeriodSummary | null;
  organicRanks?: Array<{ keyword: string; position: number | null; delta: number | null; url: string | null; topDomain: string | null }>;
  adsSnapshot: AdsSnapshot | null;
  metaAdsSnapshot?: MetaAdsSnapshot | null;
  ga4Snapshot?: Ga4Snapshot | null;
  gbpSnapshot?: GbpSnapshot | null;
  gbpReviews?: GbpReviewRow[];
  previousAdsSnapshot?: AdsSnapshot | null;
  previousMetaAdsSnapshot?: MetaAdsSnapshot | null;
  gscPageMetrics?: GscPageMetric[];
  gscPreviousPageMetrics?: GscPageMetric[];
  /** Whole-site search totals for the current and previous periods (see load-report). */
  gscSiteTotals?: { current: SiteSearchTotals | null; previous: SearchTotals | null } | null;
  gscQueryMetrics?: KeywordMetricInput[];
  managedKeywords?: ManagedKeyword[];
  socialPostSnapshots?: SocialPostSnapshot[];
  strategistSummary: StrategistSummaryResult | null;
  basecampEvents?: Array<{
    id: number;
    kind: "message" | "comment";
    occurred_at: string;
    author_email: string | null;
    is_internal: boolean;
    thread_title: string | null;
    thread_excerpt: string | null;
    thread_url: string | null;
  }>;
  playbookChecklist?: Array<{
    id: number;
    title: string;
    category: string;
    tier_key: string;
    type: "checklist" | "deliverable" | "guideline";
    status: "pass" | "fail" | "manual";
    verify_label: string | null;
  }>;
}): ClientReportModel {
  const staleSources = params.freshness.filter(
    (item) => item.source !== "ga4" && (item.status === "stale" || item.status === "missing"),
  );
  const perfRows = buildWeeklyPerformanceRows({
    socialDailyRows: params.socialDailyRows,
    keywordRows: params.keywordRows,
    adsSnapshot: params.adsSnapshot,
  });
  const charts = buildDetailedBreakdownChartData({
    socialDailyRows: params.socialDailyRows,
    perfRows,
  });
  const criticalAlerts = params.alerts.filter((alert) => alert.severity === "critical");
  const watchAlerts = params.alerts.filter((alert) => alert.severity === "watch");
  const summaryText = buildWeeklySummaryText({
    clientName: params.client.account_name,
    website: params.client.website,
    urgencyScore: params.urgencyScore,
    staleSources,
    criticalAlerts,
    watchAlerts,
    actions: params.actions,
    kpis: params.kpis,
    keywordRows: params.keywordRows,
    socialDailyRows: params.socialDailyRows,
    adsSnapshot: params.adsSnapshot,
    strategistSummary: params.strategistSummary,
  });
  const recommendations = buildReportRecommendations({
    perfRows,
    adsSnapshot: params.adsSnapshot,
    criticalAlerts,
    strategistSummary: params.strategistSummary,
  });
  const executiveRows = perfRows.filter(
    (row) => row.deltaPercent != null && row.deltaAbsolute != null,
  );
  const executiveSorted = [...executiveRows].sort(
    (a, b) => (b.deltaPercent ?? -Infinity) - (a.deltaPercent ?? -Infinity),
  );
  const topGains = executiveSorted.filter((row) => (row.deltaPercent ?? 0) > 0).slice(0, 3);
  const topDips = [...executiveSorted]
    .reverse()
    .filter((row) => (row.deltaPercent ?? 0) < 0)
    .slice(0, 3);
  const overallDeltaPercent =
    executiveRows.length === 0
      ? null
      : executiveRows.reduce((sum, row) => sum + (row.deltaPercent ?? 0), 0) / executiveRows.length;
  const ga4 = buildGa4ChannelBlock({
    hasGa4Property: hasText(params.client.ga4_property_id),
    ga4Snapshot: params.ga4Snapshot ?? null,
  });
  const ads = buildAdsChannelBlock({
    adsSnapshot: params.adsSnapshot,
    previousAdsSnapshot: params.previousAdsSnapshot,
  });
  const metaAds = buildMetaAdsChannelBlock({
    metaAdsSnapshot: params.metaAdsSnapshot ?? null,
    previousMetaAdsSnapshot: params.previousMetaAdsSnapshot,
  });
  // A page reached through a tracking link (?rwg_token=…, ?utm_…) is the same
  // page: merge those rows before listing or adding anything up.
  const gscPages = mergePagesByAddress(params.gscPageMetrics ?? []);
  const searchConsole = buildSearchConsoleChannelBlock({
    gscCurrentPageMetrics: gscPages,
    gscPreviousPageMetrics: mergePagesByAddress(params.gscPreviousPageMetrics ?? []),
    siteTotals: params.gscSiteTotals,
  });
  const keywords = buildKeywordSection({
    managedKeywords: params.managedKeywords ?? [],
    gscQueryMetrics: params.gscQueryMetrics ?? [],
    periodNames: params.comparisonLabel
      ? { current: params.reportingWindowLabel, previous: params.comparisonLabel }
      : undefined,
  });
  // Split top pages into non-blog (Search Traffic) and blog (Blog Performance),
  // each a proper top-10 from the full metrics, so blog pages don't crowd out
  // the Search Traffic list (they get their own section below).
  const toTopPageRow = (row: NonNullable<typeof params.gscPageMetrics>[number]) => ({
    page_url: row.page_url,
    clicks: row.clicks,
    impressions: row.impressions,
    position: row.position,
    ctr: row.ctr,
  });
  const isBlogPage = (url: string) => url.includes("/blog/");
  const gscPagesByClicks = gscPages.slice().sort((a, b) => b.clicks - a.clicks);
  const gscTopPages = gscPagesByClicks
    .filter((row) => !isBlogPage(row.page_url))
    .slice(0, 10)
    .map(toTopPageRow);
  const gscBlogPages = gscPagesByClicks.filter((row) => isBlogPage(row.page_url));
  const gscTopBlogPages = gscBlogPages.slice(0, 10).map(toTopPageRow);
  const blogSum = sumSearchRows(gscBlogPages);
  const gscBlogTotals = {
    clicks: blogSum.clicks,
    impressions: blogSum.impressions,
    // Posts only: the blog's own home page is not a post.
    pagesOnPageOne: gscBlogPages.filter(
      (row) => row.position > 0 && row.position <= 10 && blogPostTitle(row.page_url) !== "Blog home page",
    ).length,
    pageCount: gscBlogPages.length,
  };
  const siteCurrent = params.gscSiteTotals?.current ?? null;
  const gscSiteTotals: ClientReportModel["gscSiteTotals"] = siteCurrent
    ? siteCurrent
    : gscPages.length > 0
      ? { ...sumSearchRows(gscPages), startDate: null, endDate: null, source: "pages" }
      : null;
  const windowLabel = (start: string | null | undefined, end: string | null | undefined) =>
    start && end ? formatDateRange(start, end) : null;
  const dataWindows = {
    search: windowLabel(siteCurrent?.startDate, siteCurrent?.endDate),
    ads: windowLabel(params.adsSnapshot?.start_date, params.adsSnapshot?.end_date),
    ga4: windowLabel(params.ga4Snapshot?.start_date, params.ga4Snapshot?.end_date),
  };

  // The shared Search KPI cards add up the stored pages. In the report they use
  // the whole-site totals instead (clicks, impressions, CTR), so they match the
  // rest of the report and Google's own Performance report.
  const kpis = siteCurrent
    ? params.kpis.map((card) => {
        if (card.id === "gsc-clicks") {
          return {
            ...card,
            value: siteCurrent.clicks.toLocaleString(),
            definition: "Total Search Console clicks for the whole site over the report's search period.",
          };
        }
        if (card.id === "gsc-impressions") {
          // Was left as the listed pages added up, so it disagreed with the
          // whole-site clicks and CTR beside it.
          return {
            ...card,
            value: siteCurrent.impressions.toLocaleString(),
            definition: "Total Search Console impressions for the whole site over the report's search period.",
          };
        }
        if (card.id === "gsc-ctr-30d" && siteCurrent.ctrPercent != null) {
          return {
            ...card,
            value: `${siteCurrent.ctrPercent.toFixed(2)}%`,
            definition: "Whole-site Search clicks divided by impressions over the report's search period.",
          };
        }
        return card;
      })
    : params.kpis;

  // With a report period, socialPostSnapshots are already that period's posts
  // (load-report). Otherwise the last 30 days.
  const cutoff = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString();
  const topSocialPosts = (params.socialPostSnapshots ?? [])
    .filter((p) => p.published_at && (params.socialPeriod ? true : p.published_at >= cutoff))
    .sort((a, b) => (b.impressions ?? 0) - (a.impressions ?? 0))
    .slice(0, 6);

  return {
    client: params.client,
    generatedAt: params.generatedAt,
    reportingWindowLabel: params.reportingWindowLabel,
    comparisonLabel: params.comparisonLabel ?? "the period before",
    latestAsOf: params.latestAsOf ?? { rankings: null, gbp: null },
    urgencyScore: params.urgencyScore,
    executiveSummary: {
      overallDeltaPercent,
      topGains,
      topDips,
    },
    kpis,
    alerts: params.alerts,
    freshness: params.freshness,
    staleSources,
    actions: params.actions,
    keywordRows: params.keywordRows,
    socialDailyRows: params.socialDailyRows,
    socialPeriodReach: params.socialPeriodReach ?? [],
    socialPeriod: params.socialPeriod ?? null,
    organicRanks: params.organicRanks ?? [],
    topSocialPosts,
    adsSnapshot: params.adsSnapshot,
    gbpSnapshot: params.gbpSnapshot ?? null,
    gbpReviews: params.gbpReviews ?? [],
    strategistSummary: params.strategistSummary,
    perfRows,
    charts,
    summaryText,
    recommendations,
    gscTopPages,
    gscTopBlogPages,
    gscBlogTotals,
    gscSiteTotals,
    dataWindows,
    basecampEvents: params.basecampEvents ?? [],
    playbookChecklist: params.playbookChecklist ?? [],
    channels: {
      ga4,
      ads,
      metaAds,
      searchConsole,
      keywords,
    },
  };
}

export function computeClientUrgencyScore(params: {
  needsReply: boolean;
  staleDays: number | null;
  hasCriticalTechnical: boolean;
  hasCriticalAds: boolean;
  hasCriticalGsc: boolean;
  missingScUrl: boolean;
  missingAdsCustomerId: boolean;
  staleSourceCount: number;
}) {
  let score = 0;
  if (params.needsReply) score += 30;
  if ((params.staleDays ?? 0) >= 15) score += 20;
  if (params.hasCriticalTechnical) score += 18;
  if (params.hasCriticalAds) score += 12;
  if (params.hasCriticalGsc) score += 12;
  if (params.missingScUrl) score += 6;
  if (params.missingAdsCustomerId) score += 5;
  score += Math.min(5, params.staleSourceCount) * 3;
  return Math.max(0, Math.min(100, score));
}

function hasText(value: string | null | undefined) {
  return Boolean((value ?? "").trim());
}

export function buildBaselineTechnicalFindings(client: ClientRow): TechnicalReportingFinding[] {
  const findings: TechnicalReportingFinding[] = [];
  const now = Date.now();
  const pushFinding = (
    channel: TechnicalReportingFinding["channel"],
    title: string,
    severity: TechnicalReportingFinding["severity"],
    offsetDays: number,
  ) => {
    findings.push({
      id: `${client.id}-${channel}-${findings.length}`,
      channel,
      title,
      severity,
      detectedAt: new Date(now - offsetDays * 24 * 60 * 60 * 1000).toISOString(),
    });
  };
  if (!hasText(client.sc_url)) pushFinding("seo", "Search Console URL missing", "watch", 1);
  if ((client.days_stale ?? 0) >= 30) {
    pushFinding("seo", "Organic channel has 30+ days of low communication", "critical", 2);
  }
  if (!hasText(client.ads_customer_id)) {
    pushFinding("ads", "Google Ads customer ID not set", "watch", 1);
  }
  if (!hasText(client.website)) {
    pushFinding("sitemaps", "Website URL missing for sitemap checks", "critical", 0);
  }
  if (!hasText(client.smm)) {
    pushFinding("social", "Social media ownership/details missing", "watch", 3);
  }
  return findings;
}
