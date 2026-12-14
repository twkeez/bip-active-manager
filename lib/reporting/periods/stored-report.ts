import type { SupabaseClient } from "@supabase/supabase-js";
import type { KeywordPeriodRow } from "@/lib/reporting/keyword-periods";
import { sumSearchRows, type SearchTotals } from "@/lib/reporting/search-totals";
import type { AdsSnapshot, Ga4Snapshot, GscPageMetric } from "@/lib/types/client";
import { previousPeriod, type ReportPeriod } from "./dates";
import { eligibleSources, type PullClient, type ReportSource } from "./pull";
import { periodTiming, periodTitle, previousTitle, shortCalendarDate } from "./report-period";

/**
 * The report's Google numbers from the stored periods (step 1), not from the
 * rolling nightly copies.
 *
 * A report for November reads November's stored pull for each source the
 * client is set up for (Google Analytics, Search Console, Google Ads) and
 * compares it with October's. Every number then covers the same whole
 * calendar month (or quarter), pulled once after it settled. Nothing here falls
 * back to the nightly numbers: a source that is not stored, or came back
 * incomplete, is named as a problem, its section shows no numbers, and the
 * exports refuse until it is stored.
 *
 * The stored data keeps the shapes the nightly syncs write, so this only turns
 * it into the rows the report builder already reads.
 */

export const SOURCE_LABEL: Record<ReportSource, string> = {
  ga4: "Google Analytics",
  search_console: "Search Console",
  google_ads: "Google Ads",
};

export type StoredSourceRow = {
  id: number;
  period_id: number;
  source: ReportSource;
  status: "completed" | "partial" | "failed" | "blocked";
  error: string | null;
  account: string | null;
  data: unknown;
  pulled_at: string;
};

type GscMetricRow = { key: string; clicks: number; impressions: number; ctr: number; position: number };
type GscDailyRow = { date: string; clicks: number; impressions: number; ctr: number; position: number };

type StoredGa4 = {
  startDate: string;
  endDate: string;
  totals: Ga4Snapshot["totals"];
  previousTotals: Ga4Snapshot["previous_totals"];
  channelBreakdown: Ga4Snapshot["channel_breakdown"];
  topPages: Ga4Snapshot["top_pages"];
  conversionsByEvent?: Ga4Snapshot["conversions_by_event"];
  geoBreakdown?: Ga4Snapshot["geo_breakdown"];
  deviceBreakdown?: Ga4Snapshot["device_breakdown"];
  sourceMediumBreakdown?: Ga4Snapshot["source_medium_breakdown"];
  newVsReturning?: Ga4Snapshot["new_vs_returning"];
  sessionsTrend?: Ga4Snapshot["sessions_trend"];
  landingPages?: Ga4Snapshot["landing_pages"];
};

type StoredSearch = {
  startDate: string;
  endDate: string;
  dailyRows: GscDailyRow[] | null;
  pageRows: GscMetricRow[];
  queryRows: GscMetricRow[];
};

type StoredAds = {
  startDate: string;
  endDate: string;
  totals: AdsSnapshot["totals"];
  campaigns: AdsSnapshot["campaigns"];
  auctionInsights?: AdsSnapshot["auction_insights"];
  keywordQuality?: AdsSnapshot["keyword_quality"];
  calls?: AdsSnapshot["calls"];
};

export type SourceState = {
  source: ReportSource;
  label: string;
  /** "stored" means a complete pull this report uses. */
  state: "stored" | "partial" | "failed" | "blocked" | "missing";
  pulledAt: string | null;
  detail: string | null;
};

export type StoredReportInputs = {
  period: ReportPeriod;
  /** "November 2026" or "Q4 2026 (October to December)". */
  title: string;
  /** "October 2026" or "Q3 2026". */
  comparisonTitle: string;
  /** True when every source the client is set up for is stored complete. */
  ready: boolean;
  sources: SourceState[];
  /** Why the report is not complete. Each one blocks the exports. */
  problems: string[];
  /** Worth knowing but not wrong: a comparison period that is not stored. */
  notes: string[];
  ga4Snapshot: Ga4Snapshot | null;
  adsSnapshot: AdsSnapshot | null;
  previousAdsSnapshot: AdsSnapshot | null;
  gscCurrentPages: GscPageMetric[];
  gscPreviousPages: GscPageMetric[];
  gscQueryRows: KeywordPeriodRow[];
  gscSiteTotals:
    | {
        current: SearchTotals & { startDate: string; endDate: string; source: "daily" };
        previous: SearchTotals | null;
      }
    | undefined;
  /** False when the earlier period's Search Console pull is not stored complete. */
  gscPreviousAvailable: boolean;
};

const num = (value: unknown) => Number(value) || 0;

function pagesFrom(rows: GscMetricRow[] | undefined, clientId: number, pulledAt: string): GscPageMetric[] {
  return (rows ?? []).map((row, index) => ({
    id: index + 1,
    client_id: clientId,
    snapshot_id: 0,
    page_url: row.key,
    clicks: num(row.clicks),
    impressions: num(row.impressions),
    ctr: num(row.ctr),
    position: num(row.position),
    created_at: pulledAt,
  }));
}

function queriesFrom(rows: GscMetricRow[] | undefined, period: "current" | "previous"): KeywordPeriodRow[] {
  return (rows ?? []).map((row) => ({
    query: row.key,
    clicks: num(row.clicks),
    impressions: num(row.impressions),
    position: num(row.position),
    period,
  }));
}

function dailyTotals(data: StoredSearch): SearchTotals | null {
  if (!Array.isArray(data.dailyRows)) return null;
  // A whole period with no searches at all is a real zero, not missing.
  return sumSearchRows(
    data.dailyRows.map((row) => ({ clicks: num(row.clicks), impressions: num(row.impressions), position: num(row.position) })),
  );
}

function adsSnapshotFrom(row: StoredSourceRow, clientId: number): AdsSnapshot {
  const data = row.data as StoredAds;
  return {
    id: row.id,
    client_id: clientId,
    customer_id: row.account ?? "",
    start_date: data.startDate,
    end_date: data.endDate,
    run_status: "completed",
    error_message: null,
    totals: data.totals,
    campaigns: data.campaigns ?? [],
    auction_insights: data.auctionInsights,
    keyword_quality: data.keywordQuality,
    calls: data.calls,
    created_at: row.pulled_at,
    updated_at: row.pulled_at,
  };
}

function ga4SnapshotFrom(row: StoredSourceRow, clientId: number): Ga4Snapshot {
  const data = row.data as StoredGa4;
  return {
    id: row.id,
    client_id: clientId,
    property_id: row.account ?? "",
    start_date: data.startDate,
    end_date: data.endDate,
    run_status: "completed",
    error_message: null,
    totals: data.totals,
    previous_totals: data.previousTotals ?? null,
    channel_breakdown: data.channelBreakdown,
    top_pages: data.topPages,
    conversions_by_event: data.conversionsByEvent,
    geo_breakdown: data.geoBreakdown,
    device_breakdown: data.deviceBreakdown,
    source_medium_breakdown: data.sourceMediumBreakdown,
    new_vs_returning: data.newVsReturning,
    sessions_trend: data.sessionsTrend,
    landing_pages: data.landingPages,
    created_at: row.pulled_at,
    updated_at: row.pulled_at,
  };
}

/** A complete stored pull whose dates are the period's own. */
function usable(row: StoredSourceRow | undefined, period: ReportPeriod): boolean {
  if (!row || row.status !== "completed" || row.data == null) return false;
  const data = row.data as { startDate?: string; endDate?: string };
  return data.startDate === period.start && data.endDate === period.end;
}

const pulledOn = (iso: string) =>
  new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "America/New_York" });

/**
 * Pure: puts the stored rows for a period and the one before it into the
 * report builder's shapes, and says plainly what is missing.
 */
export function buildStoredReportInputs(input: {
  client: PullClient;
  period: ReportPeriod;
  /** The stored rows for the period itself. */
  current: StoredSourceRow[];
  /** The stored rows for the period before it. */
  previous: StoredSourceRow[];
  /** Today's calendar date in Eastern time. */
  today: string;
}): StoredReportInputs {
  const { client, period } = input;
  const before = previousPeriod(period);
  const title = periodTitle(period);
  const comparisonTitle = previousTitle(period);
  const wanted = eligibleSources(client);
  const timing = periodTiming(period, input.today);
  const problems: string[] = [];
  const notes: string[] = [];
  const sources: SourceState[] = [];
  const byCurrent = new Map(input.current.map((row) => [row.source, row]));
  const byPrevious = new Map(input.previous.map((row) => [row.source, row]));

  if (wanted.length === 0) {
    problems.push(
      "This client has no Google Analytics property, Search Console site or Google Ads account set up, so there are no Google numbers to report.",
    );
  } else if (timing.state === "open") {
    problems.push(
      `${title} isn't over yet. Its numbers are pulled from Google on ${shortCalendarDate(timing.settles)}, once they have settled.`,
    );
  } else if (timing.state === "settling") {
    problems.push(
      `${title} has ended, but Google's numbers are still settling. They are pulled on ${shortCalendarDate(timing.settles)}.`,
    );
  }

  for (const source of wanted) {
    const row = byCurrent.get(source);
    const label = SOURCE_LABEL[source];
    if (row && usable(row, period)) {
      sources.push({ source, label, state: "stored", pulledAt: row.pulled_at, detail: null });
      continue;
    }
    if (!row) {
      sources.push({ source, label, state: "missing", pulledAt: null, detail: null });
      // Before it settles the period-wide line above says why.
      if (timing.state === "settled") {
        problems.push(
          `${label} for ${title} hasn't been pulled yet. The morning job (6:30 AM Eastern) pulls it; only periods from September 2026 on are kept.`,
        );
      }
      continue;
    }
    const state = row.status === "completed" ? "partial" : row.status;
    const detail = row.status === "completed" ? "The stored dates don't match the period." : row.error;
    sources.push({ source, label, state, pulledAt: row.pulled_at, detail });
    problems.push(
      row.status === "blocked"
        ? `${label} for ${title} couldn't be pulled: Google refused access (${row.error ?? "no detail"}). Someone needs to fix the access; it isn't retried on its own.`
        : row.status === "completed"
          ? `${label} for ${title} was stored for the wrong dates, so it isn't used.`
          : `${label} for ${title} came back incomplete (${row.error ?? "no detail"}). The morning job tries again, up to 3 times.`,
    );
  }

  const stored = (source: ReportSource) => {
    const row = byCurrent.get(source);
    return row && wanted.includes(source) && usable(row, period) ? row : null;
  };
  const storedBefore = (source: ReportSource) => {
    const row = byPrevious.get(source);
    return row && usable(row, before) ? row : null;
  };

  // Google Analytics: its own pull carries the period before as a check.
  const ga4Row = stored("ga4");
  const ga4Snapshot = ga4Row ? ga4SnapshotFrom(ga4Row, client.id) : null;
  if (ga4Snapshot && ga4Snapshot.previous_totals == null) {
    notes.push(`Google Analytics has no ${comparisonTitle} numbers to compare with.`);
  }

  // Google Ads: compare with the period before's own stored pull.
  const adsRow = stored("google_ads");
  const adsSnapshot = adsRow ? adsSnapshotFrom(adsRow, client.id) : null;
  const adsBeforeRow = adsSnapshot ? storedBefore("google_ads") : null;
  const previousAdsSnapshot = adsBeforeRow ? adsSnapshotFrom(adsBeforeRow, client.id) : null;
  if (adsSnapshot && !previousAdsSnapshot) {
    notes.push(`Google Ads for ${comparisonTitle} isn't stored, so Ads shows no comparison.`);
  }
  if (adsRow && adsSnapshot && (adsRow.data as StoredAds).auctionInsights === undefined) {
    notes.push("This Google Ads pull was stored before competitor (auction) numbers were kept, so they show as not available.");
  }

  // Search Console: whole-site totals from the day-by-day numbers, as
  // Google's Performance report shows them; every page and search listed.
  const searchRow = stored("search_console");
  const searchBeforeRow = searchRow ? storedBefore("search_console") : null;
  const searchData = searchRow ? (searchRow.data as StoredSearch) : null;
  const searchBefore = searchBeforeRow ? (searchBeforeRow.data as StoredSearch) : null;
  const currentTotals = searchData ? dailyTotals(searchData) : null;
  if (searchRow && !currentTotals) {
    problems.push(`Search Console for ${title} has no day-by-day totals stored.`);
  }
  if (searchRow && !searchBefore) {
    notes.push(`Search Console for ${comparisonTitle} isn't stored, so Search shows no comparison.`);
  }
  const gscSiteTotals =
    searchData && currentTotals
      ? {
          // The period's own dates: pulled after it settled, every day is final,
          // and a day with no searches simply has no row.
          current: { ...currentTotals, startDate: period.start, endDate: period.end, source: "daily" as const },
          previous: searchBefore ? dailyTotals(searchBefore) : null,
        }
      : undefined;

  return {
    period,
    title,
    comparisonTitle,
    ready: wanted.length > 0 && sources.every((s) => s.state === "stored"),
    sources,
    problems,
    notes,
    ga4Snapshot,
    adsSnapshot,
    previousAdsSnapshot,
    gscCurrentPages: searchRow ? pagesFrom(searchData?.pageRows, client.id, searchRow.pulled_at) : [],
    gscPreviousPages: searchBeforeRow ? pagesFrom(searchBefore?.pageRows, client.id, searchBeforeRow.pulled_at) : [],
    gscQueryRows: [
      ...queriesFrom(searchData?.queryRows, "current"),
      ...(searchBefore ? queriesFrom(searchBefore.queryRows, "previous") : []),
    ],
    gscSiteTotals,
    gscPreviousAvailable: searchBefore != null,
  };
}

/** One line for the report page: what the numbers are and when they were pulled. */
export function describeStoredSources(inputs: StoredReportInputs): string {
  const stored = inputs.sources.filter((s) => s.state === "stored");
  if (!stored.length) return `No Google numbers for ${inputs.title} are stored yet.`;
  const days = [...new Set(stored.map((s) => pulledOn(s.pulledAt!)))];
  return `${stored.map((s) => s.label).join(", ")} for ${inputs.title}, compared with ${inputs.comparisonTitle}. Pulled from Google ${days.join(" and ")}.`;
}

/**
 * Reads the stored rows for a period and the one before it. Uses the signed-in
 * person's own session, so a strategist reads only their own clients' rows.
 */
export async function loadStoredReportInputs(
  supabase: SupabaseClient,
  client: PullClient,
  period: ReportPeriod,
  today: string,
): Promise<StoredReportInputs> {
  const before = previousPeriod(period);
  const { data: headers, error: headerError } = await supabase
    .from("report_periods")
    .select("id, start_date")
    .eq("client_id", client.id)
    .eq("kind", period.kind)
    .in("start_date", [period.start, before.start]);
  if (headerError) throw new Error(`The stored report periods could not be read: ${headerError.message}`);
  const idFor = (start: string) =>
    (headers ?? []).find((row) => String(row.start_date).slice(0, 10) === start)?.id as number | undefined;
  const currentId = idFor(period.start);
  const previousId = idFor(before.start);
  const ids = [currentId, previousId].filter((id): id is number => id != null);
  let rows: StoredSourceRow[] = [];
  if (ids.length) {
    // At most six rows (three sources, two periods), each read whole.
    const { data, error } = await supabase
      .from("report_period_sources")
      .select("id, period_id, source, status, error, account, data, pulled_at")
      .in("period_id", ids);
    if (error) throw new Error(`The stored report numbers could not be read: ${error.message}`);
    rows = (data ?? []) as StoredSourceRow[];
  }
  return buildStoredReportInputs({
    client,
    period,
    current: rows.filter((row) => row.period_id === currentId),
    previous: rows.filter((row) => row.period_id === previousId),
    today,
  });
}
