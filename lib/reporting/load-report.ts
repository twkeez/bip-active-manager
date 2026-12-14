import type { KeywordPeriodRow } from "@/lib/reporting/keyword-periods";
import { parseReportMonth } from "@/lib/reporting/monthly";
import { todayEastern } from "@/lib/reporting/periods/dates";
import type { PullClient } from "@/lib/reporting/periods/pull";
import { parseCadence, periodForMonth, type ReportCadence } from "@/lib/reporting/periods/report-period";
import {
  buildStoredReportInputs,
  loadStoredReportInputs,
  type StoredReportInputs,
} from "@/lib/reporting/periods/stored-report";
import { fetchAllRows } from "@/lib/data-integrity/fetch-all";
import { noteReadProblems } from "@/lib/data-integrity/server";
import type { createClient } from "@/lib/supabase/server";
import { loadClientWorkspaceData } from "@/lib/dashboard/load-client-workspace-data";
import type {
  ClientKeywordTarget,
  KeywordHealthRow,
  StrategistSummaryResult,
} from "@/lib/types/client";
import {
  buildBaselineTechnicalFindings,
  buildClientReportModel,
  buildReportingActions,
  buildReportingAlerts,
  buildReportingFreshness,
  buildReportingKpis,
  computeClientUrgencyScore,
} from "@/lib/reporting/build-report";
import { loadPlaybookChecklist } from "@/lib/reporting/playbook-checklist";
import { DEFAULT_REPORT_CONFIG, mergeReportConfig, type ReportConfig } from "@/lib/reporting/report-config-types";
import type { ClientReportModel } from "@/lib/reporting/types";
import {
  buildSocialForPeriod,
  pacificDate,
  shiftDate,
  storedSocialDatesForPeriod,
  type SocialPeriodSummary,
} from "@/lib/reporting/social-metrics";
import type { SocialDailySnapshot, SocialPostSnapshot } from "@/lib/types/client";
import type { ManagedKeyword } from "@/lib/reporting/types";

type ServerClient = Awaited<ReturnType<typeof createClient>>;
type Workspace = NonNullable<Awaited<ReturnType<typeof loadClientWorkspaceData>>>;


/**
 * KPI cards left off the client report. Impression share is still stored;
 * Tom (Dec 14): "These data points don't belong on the client-facing report,
 * but more an internal report for the strategist."
 */
const CLIENT_HIDDEN_KPIS = new Set([
  // No social reach for a month: Facebook gives none, Instagram's is a
  // rolling 30 days (Dec 14 2026).
  "social-reach",
  "ads-search-impression-share",
  "ads-rank-lost-is",
  "ads-budget-lost-is",
]);

export type LoadedReport = {
  report: ClientReportModel;
  config: ReportConfig;
  managedKeywords: ManagedKeyword[];
  workspace: Workspace;
  /** What could not be read in full; the exports refuse while any is listed. */
  readProblems: string[];
  /** The stored period the Google numbers come from, and what is missing. */
  stored: StoredReportInputs;
  cadence: ReportCadence;
};

// Assembles the full report model + layout config for a client. Shared by the
// report page and the Word export route so both render identical data.
//
// Every read here either succeeds or is named: a failed read, or a list read
// only in part, is passed to noteReadProblems, so the page shows it and the
// print and Word exports refuse (lib/data-integrity/server.ts). Until Nov 2026
// most errors here were ignored and the section showed 0 or nothing.
export async function loadReportForClient(
  supabase: ServerClient,
  userId: string,
  clientId: number,
  // The report month (?month=YYYY-MM). A quarterly client's report shows the
  // quarter this month falls in. Anything else is the usual report month.
  month: string | null | undefined,
): Promise<LoadedReport | null> {
  const reportMonth = parseReportMonth(month);
  // Numbers come from the last sync that finished, never a running or failed one.
  const workspace = await loadClientWorkspaceData(supabase, clientId, { completedOnly: true });
  if (!workspace) return null;
  const { client } = workspace;
  const problems: string[] = [...workspace.readProblems];
  const note = (label: string, error: { message: string } | null | undefined) => {
    if (error) problems.push(`${label} could not be read: ${error.message}`);
  };

  const [{ data: clientConfigRaw, error: clientConfigError }, { data: masterConfigRaw, error: masterConfigError }] =
    await Promise.all([
      supabase.from("client_report_configs").select("config").eq("client_id", clientId).maybeSingle(),
      supabase.from("report_template_config").select("config").eq("key", "master").maybeSingle(),
    ]);
  note("This client's report layout", clientConfigError);
  note("The master report layout", masterConfigError);
  const config: ReportConfig = mergeReportConfig(
    (clientConfigRaw?.config as ReportConfig | null) ??
      (masterConfigRaw?.config as ReportConfig | null) ??
      DEFAULT_REPORT_CONFIG,
  );

  const { data: keywordsRaw, error: keywordsError } = await supabase
    .from("client_keyword_targets")
    .select("*")
    .eq("client_id", clientId)
    .order("priority", { ascending: false })
    .order("created_at", { ascending: false });
  note("Tracked keywords", keywordsError);
  const managedKeywordsRaw = (keywordsRaw ?? []) as ClientKeywordTarget[];
  const managedKeywords: ManagedKeyword[] = managedKeywordsRaw.map((row) => ({
    id: row.id,
    keyword: row.keyword,
    tag: row.tag,
    priority: row.priority,
    isActive: row.is_active,
  }));

  const playbookChecklist = await loadPlaybookChecklist(supabase, client);

  const {
    adsSnapshot: nightlyAdsSnapshot,
    adsSignals,
    metaAdsSnapshot,
    gscSignals,
    socialDailySnapshots: socialDailyRows,
    socialSignals,
    seoCrawlIssues: crawlIssues,
    seoCrawlSnapshot: crawlSnapshot,
    lighthouseSnapshot: lighthouse,
    sitemapSnapshot,
    gbpSnapshot,
    gbpReviews,
    threadEvents,
  } = workspace;

  const { data: periodReachRaw, error: periodReachError } = await supabase
    .from("client_social_period_metrics")
    .select("platform, reach")
    .eq("client_id", clientId);
  note("Social reach", periodReachError);
  const socialPeriodReach = (periodReachRaw ?? [])
    .filter((r) => typeof r.reach === "number")
    .map((r) => ({ platform: r.platform as string, reach: r.reach as number }));

  // Organic (blue-link) rank per keyword at the practice baseline (the report
  // shows one location; multi-location detail lives in the cockpit). Latest two
  // snapshots → current + movement.
  // Read in full: this stopped at 1000 rows across every location and scan,
  // which dropped the previous scan (and its movement) for bigger clients.
  type OrganicRow = {
    keyword: string;
    position: number | null;
    url: string | null;
    top_domain: string | null;
    location_label: string | null;
    created_at: string;
  };
  let organicSnaps: OrganicRow[] = [];
  try {
    organicSnaps = await fetchAllRows<OrganicRow>(
      (from, to) =>
        supabase
          .from("client_organic_rank_snapshots")
          .select("id, keyword, position, url, top_domain, location_label, created_at")
          .eq("client_id", clientId)
          .order("created_at", { ascending: false })
          .order("id", { ascending: false })
          .range(from, to),
      "Organic rankings",
    );
  } catch (error) {
    problems.push(error instanceof Error ? error.message : "Organic rankings could not be read");
  }
  const organicByKw = new Map<string, Array<{ position: number | null; url: string | null; top_domain: string | null }>>();
  for (const row of organicSnaps) {
    // Only the practice baseline (null on rows predating locations, or "Practice").
    if (row.location_label != null && row.location_label !== "Practice") continue;
    const arr = organicByKw.get(row.keyword) ?? [];
    if (arr.length < 2) {
      arr.push(row);
      organicByKw.set(row.keyword, arr);
    }
  }
  const organicRanks = [...organicByKw.entries()].map(([keyword, r]) => {
    const cur = r[0];
    const prev = r[1] ?? null;
    const delta = cur.position != null && prev?.position != null ? prev.position - cur.position : null;
    return { keyword, position: cur.position, url: cur.url, topDomain: cur.top_domain, delta };
  });

  const technicalFindings = buildBaselineTechnicalFindings(client);
  const freshness = buildReportingFreshness({
    // Sync health, from the nightly copies: not the report's numbers.
    adsUpdatedAt: nightlyAdsSnapshot?.updated_at ?? null,
    gscUpdatedAt: workspace.gscSnapshot?.updated_at ?? gscSignals[0]?.created_at ?? null,
    socialUpdatedAt: socialDailyRows[0]?.created_at ?? null,
    lighthouseOrCrawlUpdatedAt: lighthouse?.fetched_at ?? crawlSnapshot?.updated_at ?? null,
    sitemapUpdatedAt: sitemapSnapshot?.updated_at ?? null,
    gbpUpdatedAt: gbpSnapshot?.updated_at ?? null,
    hasGa4Property: Boolean((client.ga4_property_id ?? "").trim()),
  });
  const alerts = buildReportingAlerts({ technicalFindings, gscSignals, adsSignals, socialSignals });
  const { count: socialPostCount30d, error: socialPostCountError } = await supabase
    .from("client_social_post_snapshots")
    .select("id", { count: "exact", head: true })
    .eq("client_id", clientId)
    .gte("published_at", new Date(Date.now() - 30 * 86_400_000).toISOString());
  note("The count of social posts", socialPostCountError);

  const actions = buildReportingActions({ client, freshness, alerts });
  const staleSourceCount = freshness.filter((item) => item.source !== "ga4" && item.status !== "fresh").length;
  const urgencyScore = computeClientUrgencyScore({
    needsReply: client.needs_reply,
    staleDays: client.days_stale,
    hasCriticalTechnical: technicalFindings.some((f) => f.severity === "critical"),
    hasCriticalAds: adsSignals.some((s) => s.severity === "critical"),
    hasCriticalGsc: gscSignals.some((s) => s.severity === "critical"),
    missingScUrl: !(client.sc_url ?? "").trim(),
    missingAdsCustomerId: !(client.ads_customer_id ?? "").trim(),
    staleSourceCount,
  });

  // The report's Google numbers (Analytics, Search Console, Ads) come from the
  // stored period: the whole calendar month, or quarter for a quarterly client,
  // pulled once after it settled, compared with the period before. They never
  // fall back to the rolling nightly copies: what is not stored is named, and
  // the exports refuse (see lib/reporting/periods/stored-report.ts).
  const hasCadence = Object.prototype.hasOwnProperty.call(client, "report_cadence");
  if (!hasCadence) {
    problems.push(
      "Monthly or quarterly reporting isn't set up in the database yet (bip-control/database-step-reports-step2.sql), so this report is treated as monthly.",
    );
  }
  const cadence = parseCadence((client as { report_cadence?: unknown }).report_cadence);
  const period = periodForMonth(reportMonth, cadence);
  const today = todayEastern();
  let stored: StoredReportInputs;
  try {
    stored = await loadStoredReportInputs(supabase, client as PullClient, period, today);
  } catch (error) {
    problems.push(error instanceof Error ? error.message : "The stored report numbers could not be read");
    stored = buildStoredReportInputs({ client: client as PullClient, period, current: [], previous: [], today });
  }
  problems.push(...stored.problems);

  // Social for the report's own period (Tom, Dec 14 2026: "Change it"), read
  // in full from the stored days, not the newest 500 the workspace loads.
  // Meta stores each day under the next day's date (social-metrics.ts).
  let socialPeriod: SocialPeriodSummary | null = null;
  let socialPeriodPosts: SocialPostSnapshot[] = [];
  if (workspace.socialConnections.length > 0) {
    const dates = storedSocialDatesForPeriod(period);
    try {
      const rows = await fetchAllRows<SocialDailySnapshot>(
        (from, to) =>
          supabase
            .from("client_social_daily_snapshots")
            .select("*")
            .eq("client_id", clientId)
            .gte("snapshot_date", dates.baseline)
            .lte("snapshot_date", dates.last)
            .order("snapshot_date", { ascending: true })
            .order("id", { ascending: true })
            .range(from, to),
        "Social for the report period",
      );
      socialPeriod = buildSocialForPeriod(rows, period);
      for (const p of socialPeriod.platforms) {
        if (p.daysStored < p.daysInPeriod) {
          problems.push(
            `${p.platform === "facebook" ? "Facebook" : "Instagram"} has ${p.daysStored} of ${p.daysInPeriod} days stored for ${stored.title}, so its social numbers are short.`,
          );
        }
      }
    } catch (error) {
      problems.push(error instanceof Error ? error.message : "Social for the report period could not be read");
    }
    try {
      const posts = await fetchAllRows<SocialPostSnapshot>(
        (from, to) =>
          supabase
            .from("client_social_post_snapshots")
            .select("*")
            .eq("client_id", clientId)
            .gte("published_at", `${shiftDate(period.start, -1)}T00:00:00Z`)
            .lt("published_at", `${shiftDate(period.end, 2)}T00:00:00Z`)
            .order("published_at", { ascending: false })
            .order("id", { ascending: false })
            .range(from, to),
        "Social posts for the report period",
      );
      socialPeriodPosts = posts.filter((p) => {
        if (!p.published_at) return false;
        const day = pacificDate(p.published_at);
        return day >= period.start && day <= period.end;
      });
    } catch (error) {
      problems.push(error instanceof Error ? error.message : "Social posts for the report period could not be read");
    }
  }

  const queryRows: KeywordPeriodRow[] = stored.gscQueryRows;
  const previousAvailable = stored.gscPreviousAvailable;
  const keywordRows: KeywordHealthRow[] = managedKeywords
    .map((target) => {
      const key = target.keyword.trim().toLowerCase();
      const current = queryRows.find((row) => row.period === "current" && row.query.trim().toLowerCase() === key);
      const previous = queryRows.find((row) => row.period === "previous" && row.query.trim().toLowerCase() === key);
      const positionDelta = current && previous ? current.position - previous.position : 0;
      return {
        keyword: target.keyword,
        page_url: null,
        current_position: current?.position ?? null,
        previous_position: previous?.position ?? null,
        position_delta: positionDelta,
        current_clicks: current?.clicks ?? 0,
        previous_clicks: previous?.clicks ?? 0,
        current_impressions: current?.impressions ?? 0,
        previous_impressions: previous?.impressions ?? 0,
        dropped_by_3_plus: positionDelta >= 3,
        // Stored pulls keep every search, so a keyword missing from a stored
        // period had no impressions; with no stored earlier period it is unknown.
        previous_available: previousAvailable,
      } satisfies KeywordHealthRow;
    })
    .sort((a, b) => b.current_impressions - a.current_impressions);

  const currentPages = stored.gscCurrentPages;
  const previousPages = stored.gscPreviousPages;
  const gscSiteTotals = stored.gscSiteTotals;
  const adsSnapshot = stored.adsSnapshot;
  const previousAdsSnapshot = stored.previousAdsSnapshot;
  const ga4Snapshot = stored.ga4Snapshot;

  // Competitor (auction insights) numbers are not stored: Google refuses them
  // for every account, and Tom dropped them (Dec 14 2026). Their cards would
  // only read "Not available", so the client report leaves them out.
  const kpis = buildReportingKpis({
    adsSnapshot,
    metaAdsSnapshot,
    ga4Snapshot,
    // Every page of the report's Search period, not the workspace's top 250.
    gscPageMetrics: currentPages,
    gscSignals,
    gscSnapshotUpdatedAt: workspace.gscSnapshot?.updated_at ?? gscSignals[0]?.created_at ?? null,
    socialDailyRows,
    socialPeriodReach,
    socialPeriod,
    // The report period's posts. (Before Dec 14 2026: posts in the last 30
    // days, and before Sep 28 the number of posts loaded, capped at 500.)
    socialPostCount: socialPeriod ? socialPeriodPosts.length : (socialPostCount30d ?? 0),
    socialConnected: workspace.socialConnections.length > 0,
    crawlIssueCount: crawlIssues.length,
    technicalFindingCount: technicalFindings.length,
    technicalCriticalCount: technicalFindings.filter((f) => f.severity === "critical").length,
    sitemapSnapshot,
    gbpSnapshot,
    gbpReviews,
    lighthouseFetchedAt: lighthouse?.fetched_at ?? null,
    crawlUpdatedAt: crawlSnapshot?.updated_at ?? null,
    periodLabel: stored.title,
  }).filter((card) => !card.id.startsWith("ads-auction-") && !CLIENT_HIDDEN_KPIS.has(card.id));
  const report = buildClientReportModel({
    client,
    generatedAt: new Date().toISOString(),
    // The stored period's own name: "November 2026" or "Q4 2026 (October to December)".
    reportingWindowLabel: stored.title,
    comparisonLabel: stored.comparisonTitle,
    // Not stored per period: shown with the date they were last read.
    latestAsOf: {
      rankings:
        organicSnaps.find((row) => row.location_label == null || row.location_label === "Practice")?.created_at ?? null,
      gbp: gbpSnapshot?.updated_at ?? null,
    },
    urgencyScore,
    kpis,
    alerts,
    freshness,
    actions,
    keywordRows,
    socialDailyRows,
    socialPeriodReach,
    socialPeriod,
    organicRanks,
    socialPostSnapshots: socialPeriod ? socialPeriodPosts : workspace.socialPostSnapshots,
    adsSnapshot,
    metaAdsSnapshot,
    ga4Snapshot,
    gbpSnapshot,
    gbpReviews,
    previousAdsSnapshot,
    gscPageMetrics: currentPages,
    gscPreviousPageMetrics: previousPages,
    gscSiteTotals,
    gscQueryMetrics: queryRows,
    managedKeywords,
    strategistSummary: null as StrategistSummaryResult | null,
    playbookChecklist,
    basecampEvents: threadEvents.map((e) => ({
      id: e.id,
      kind: e.kind,
      occurred_at: e.occurred_at,
      author_email: e.author_email,
      is_internal: e.is_internal,
      thread_title: e.thread_title,
      thread_excerpt: e.thread_excerpt,
      thread_url: e.thread_url,
    })),
  });

  noteReadProblems("Client report", problems);
  return { report, config, managedKeywords, workspace, readProblems: problems, stored, cadence };
}
