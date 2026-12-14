import type { SocialPeriodSummary } from "@/lib/reporting/social-metrics";
import type {
  AdsSnapshot,
  ClientRow,
  Ga4ConversionRow,
  Ga4DeviceRow,
  Ga4GeoRow,
  Ga4LandingPageRow,
  Ga4NewVsReturningRow,
  Ga4SourceMediumRow,
  Ga4TrendPoint,
  GbpReviewRow,
  GbpSnapshot,
  KeywordHealthRow,
  ReportingAlertItem,
  ReportingFreshnessItem,
  ReportingKpiCard,
  SocialDailySnapshot,
  SocialPostSnapshot,
  StrategistSummaryResult,
} from "@/lib/types/client";

export type ReportingActionItem = {
  id: string;
  title: string;
  detail: string;
  owner: "strategist" | "help_desk" | "ops";
  priority: "high" | "medium" | "low";
};

export type WeeklyPerfRow = {
  label: string;
  current: number;
  previous: number | null;
  deltaAbsolute: number | null;
  deltaPercent: number | null;
  category: "channel" | "campaign";
};

export type DetailedBreakdownChartData = {
  trendData: Array<{ date: string; engagement: number; reach: number }>;
  channelData: Array<{ name: string; value: number }>;
  waterfallData: Array<{ name: "Gains" | "Dips"; value: number; fill: string }>;
};

export type ReportRecommendationItem = {
  priority: "high" | "medium" | "low";
  text: string;
};

export type ClientReportModel = {
  client: ClientRow;
  generatedAt: string;
  reportingWindowLabel: string;
  /** What the numbers are compared with: "October 2026", or "Q3 2026". */
  comparisonLabel: string;
  /**
   * When sections that are not stored per period were last read: organic
   * rankings (latest scan) and Google Business Profile. Null when never.
   */
  latestAsOf: { rankings: string | null; gbp: string | null };
  urgencyScore: number;
  executiveSummary: {
    overallDeltaPercent: number | null;
    topGains: WeeklyPerfRow[];
    topDips: WeeklyPerfRow[];
  };
  kpis: ReportingKpiCard[];
  alerts: ReportingAlertItem[];
  freshness: ReportingFreshnessItem[];
  staleSources: ReportingFreshnessItem[];
  actions: ReportingActionItem[];
  keywordRows: KeywordHealthRow[];
  socialDailyRows: SocialDailySnapshot[];
  socialPeriodReach: Array<{ platform: string; reach: number }>;
  /** The report period's social numbers, per platform; null outside the client report. */
  socialPeriod: SocialPeriodSummary | null;
  organicRanks: Array<{ keyword: string; position: number | null; delta: number | null; url: string | null; topDomain: string | null }>;
  topSocialPosts: SocialPostSnapshot[];
  adsSnapshot: AdsSnapshot | null;
  gbpSnapshot: GbpSnapshot | null;
  gbpReviews: GbpReviewRow[];
  strategistSummary: StrategistSummaryResult | null;
  perfRows: WeeklyPerfRow[];
  charts: DetailedBreakdownChartData;
  summaryText: string;
  recommendations: ReportRecommendationItem[];
  gscTopPages: Array<{ page_url: string; clicks: number; impressions: number; position: number; ctr: number }>;
  gscTopBlogPages: Array<{ page_url: string; clicks: number; impressions: number; position: number; ctr: number }>;
  /** Every blog page Search Console listed (not only the 10 shown), for the Blog section's totals. */
  gscBlogTotals: { clicks: number; impressions: number; pagesOnPageOne: number; pageCount: number };
  /**
   * Whole-site Search Console totals for the report's search period, with the
   * dates they cover. `source` says where they came from: "daily" is the site's
   * own day-by-day totals (what Google's Performance report shows); "pages" is
   * the sum of the pages Search Console listed, used only when the day-by-day
   * numbers weren't captured.
   */
  gscSiteTotals: {
    clicks: number;
    impressions: number;
    ctrPercent: number | null;
    position: number | null;
    startDate: string | null;
    endDate: string | null;
    source: "daily" | "pages";
  } | null;
  /** The dates each channel's numbers cover, for the report to say so. */
  dataWindows: { search: string | null; ads: string | null; ga4: string | null };
  basecampEvents: Array<{ id: number; kind: "message" | "comment"; occurred_at: string; author_email: string | null; is_internal: boolean; thread_title: string | null; thread_excerpt: string | null; thread_url: string | null }>;
  playbookChecklist: Array<{ id: number; title: string; category: string; tier_key: string; type: "checklist" | "deliverable" | "guideline"; status: "pass" | "fail" | "manual"; verify_label: string | null }>;
  channels: {
    ga4: ReportChannelBlock;
    ads: ReportChannelBlock;
    metaAds: ReportChannelBlock;
    searchConsole: ReportChannelBlock;
    keywords: ReportKeywordSection;
  };
};

export type ReportSection =
  | "cover"
  | "executive-summary"
  | "kpi-snapshot"
  | "gains-and-dips"
  | "detailed-breakdown"
  | "recommendations"
  | "action-queue";

export type ChartSeries = {
  id: "trend" | "channel-comparison" | "gains-vs-dips";
  title: string;
  points: Array<Record<string, string | number>>;
};

export type RecommendationItem = ReportRecommendationItem;

export type ActionQueueItem = ReportingActionItem;

export type ReportPeriodMetric = {
  label: string;
  current: number | null;
  previous: number | null;
  deltaAbsolute: number | null;
  deltaPercent: number | null;
  valueSuffix?: string;
  valuePrefix?: string;
};

export type ReportChannelBreakdownRow = {
  channel: string;
  sessions: number;
  users: number;
  engagementRate: number; // 0–1 fraction
};

export type ReportTopPageRow = {
  pagePath: string;
  sessions: number;
  engagementRate: number; // 0–1 fraction
};

export type ReportMetaAdsCampaignRow = {
  name: string;
  spend: number;
  reach: number;
  clicks: number;
  results: number | null; // link clicks / leads / messages (best available)
};

export type ReportChannelBlock = {
  source: "ga4" | "ads" | "meta_ads" | "search_console";
  title: string;
  connected: boolean;
  status: "ready" | "not_connected" | "no_data";
  summary: string;
  metrics: ReportPeriodMetric[];
  // Meta Ads-only: top campaigns for the campaigns table.
  campaigns?: ReportMetaAdsCampaignRow[];
  // GA4-only enrichments (full-depth website analytics)
  channelBreakdown?: ReportChannelBreakdownRow[];
  topPages?: ReportTopPageRow[];
  conversionsByEvent?: Ga4ConversionRow[];
  geoBreakdown?: Ga4GeoRow[];
  deviceBreakdown?: Ga4DeviceRow[];
  sourceMediumBreakdown?: Ga4SourceMediumRow[];
  newVsReturning?: Ga4NewVsReturningRow[];
  sessionsTrend?: Ga4TrendPoint[];
  landingPages?: Ga4LandingPageRow[];
};

export type ManagedKeyword = {
  id: number;
  keyword: string;
  tag: string | null;
  priority: number;
  isActive: boolean;
};

export type ReportKeywordTrendPoint = {
  snapshotLabel: string;
  clicks: number;
  impressions: number;
  position: number | null;
};

export type ReportKeywordRow = {
  keyword: string;
  tag: string | null;
  priority: number;
  currentPosition: number | null;
  previousPosition: number | null;
  positionDelta: number | null;
  /** Null when Google has no row for the keyword in that period: shown as "—", not 0. */
  currentClicks: number | null;
  previousClicks: number | null;
  droppedBy3Plus: boolean;
  trend: ReportKeywordTrendPoint[];
};

export type ReportKeywordSection = {
  managedKeywords: ManagedKeyword[];
  rows: ReportKeywordRow[];
  summary: string;
};
