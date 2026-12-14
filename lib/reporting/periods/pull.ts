import type { SupabaseClient } from "@supabase/supabase-js";
import { describePartErrors, runGoogleAdsSync } from "@/lib/ads/google-ads";
import { isSyncableAdsCustomerId, normalizeCustomerId } from "@/lib/ads/customer-id";
import { fetchAllRows } from "@/lib/data-integrity/fetch-all";
import { clientGa4Property } from "@/lib/ga4/property-id";
import { runGa4WithFallback } from "@/lib/ga4/sync-client";
import { sumSearchRows } from "@/lib/reporting/search-totals";
import { runSearchConsoleSync } from "@/lib/seo/search-console";
import { DEADLINE_MS, isBlocked } from "@/lib/sync/nightly";
import { runInBatches, summarise, type ClientSyncResult, type ClientSyncSummary } from "@/lib/sync/run-in-batches";
import { periodsDue, previousPeriod, todayEastern, type ReportPeriod } from "./dates";

/**
 * The stored report pull: every settled calendar month and quarter, once.
 *
 * Runs every morning. Most mornings there is nothing to do; on the 5th of each
 * month last month (and, after a quarter ends, that quarter) is pulled for
 * every client. The first run also fills the back history (the last three
 * months and two quarters), so the first reports have a period to compare
 * against. A pull that fails, or that comes back with a part missing, is tried
 * again on the next mornings, up to MAX_ATTEMPTS; one refused for lack of
 * access is left for a person to fix. Nothing here changes the nightly copies
 * the screens read today.
 */

export type ReportSource = "ga4" | "search_console" | "google_ads";
export const SOURCES: ReportSource[] = ["ga4", "search_console", "google_ads"];
const SOURCE_LABEL: Record<ReportSource, string> = {
  ga4: "Google Analytics",
  search_console: "Search Console",
  google_ads: "Google Ads",
};

/** Tries per period and source before it is left for a person to look at. */
export const MAX_ATTEMPTS = 3;
/** Pulls at a time: Search Console allows a modest rate per property. */
const BATCH_SIZE = 4;
const UPSERT_CHUNK = 500;

export type PullClient = {
  id: number;
  account_name: string;
  ga4_property_id?: string | null;
  ga4_id?: string | null;
  sc_url?: string | null;
  website?: string | null;
  is_website_only?: boolean | null;
  ads_customer_id?: string | null;
};

const present = (value: string | null | undefined) => Boolean((value ?? "").trim());

/**
 * Which sources a client's reports draw on: the same rules as the nightly
 * syncs, so a period is "ready" only when everything the client is set up for
 * has been read.
 */
export function eligibleSources(client: PullClient): ReportSource[] {
  const sources: ReportSource[] = [];
  if (clientGa4Property(client) !== null) sources.push("ga4");
  // Website-only clients get no marketing reporting (Tom, 2026-10-29).
  if (!client.is_website_only && (present(client.sc_url) || present(client.website))) sources.push("search_console");
  if (isSyncableAdsCustomerId(client.ads_customer_id)) sources.push("google_ads");
  return sources;
}

type SourceStatus = "completed" | "partial" | "failed" | "blocked";
type ExistingSource = {
  id: number;
  period_id: number;
  source: ReportSource;
  status: SourceStatus;
  attempts: number;
  /** The stored data's version (data->version); null before versions were kept. */
  version?: number | null;
};

/**
 * Google Ads data version. 2 (Dec 14 2026): also kept auction insights and
 * keyword quality. 3 (Dec 14 2026): auction insights are no longer asked for,
 * because Google refuses them for every account (Tom: "Yes, drop it"). 4 (Dec
 * 14 2026): call details are read by the call's start time, as Google refused
 * the date filter. An Ads pull stored under an older version, complete or
 * not, is pulled once more.
 */
export const ADS_DATA_VERSION = 4;

/** Whether an Ads pull is from before the current data version and should be pulled again. */
export function needsUpgrade(
  existing: Pick<ExistingSource, "status" | "attempts" | "source" | "version"> | undefined,
): boolean {
  if (!existing || existing.source !== "google_ads") return false;
  if (existing.status !== "completed" && existing.status !== "partial") return false;
  // Bounded: an upgrade that keeps failing stops after MAX_ATTEMPTS more tries.
  return Number(existing.version ?? 1) < ADS_DATA_VERSION && existing.attempts < MAX_ATTEMPTS * 2;
}

/** Whether a stored pull should be tried (again) this morning. */
export function needsPull(
  existing: Pick<ExistingSource, "status" | "attempts" | "source" | "version"> | undefined,
): boolean {
  if (!existing) return true;
  if (needsUpgrade(existing)) return true;
  if (existing.status === "completed" || existing.status === "blocked") return false;
  return existing.attempts < MAX_ATTEMPTS;
}

type PullOutcome = { status: Exclude<SourceStatus, "failed" | "blocked">; account: string; data: unknown; error: string | null };

async function pullGa4(client: PullClient, period: ReportPeriod, admin: SupabaseClient): Promise<PullOutcome> {
  const propertyId = clientGa4Property(client) ?? "";
  const previous = previousPeriod(period);
  // The previous period comes back alongside as a check: it should match that
  // period's own stored pull.
  const sync = await runGa4WithFallback(admin, propertyId, {
    startDate: period.start,
    endDate: period.end,
    prevStartDate: previous.start,
    prevEndDate: previous.end,
  });
  return {
    status: sync.failedReports.length ? "partial" : "completed",
    account: propertyId,
    error: sync.failedReports.length ? `Some reports could not be read: ${sync.failedReports.join(" | ")}`.slice(0, 1000) : null,
    data: {
      startDate: sync.startDate,
      endDate: sync.endDate,
      totals: sync.totals,
      previousTotals: sync.previousTotals,
      channelBreakdown: sync.channelBreakdown,
      topPages: sync.topPages,
      conversionsByEvent: sync.conversionsByEvent,
      geoBreakdown: sync.geoBreakdown,
      deviceBreakdown: sync.deviceBreakdown,
      sourceMediumBreakdown: sync.sourceMediumBreakdown,
      newVsReturning: sync.newVsReturning,
      sessionsTrend: sync.sessionsTrend,
      landingPages: sync.landingPages,
    },
  };
}

async function pullSearchConsole(client: PullClient, period: ReportPeriod): Promise<PullOutcome> {
  const sync = await runSearchConsoleSync(client.sc_url ?? "", client.website ?? "", period.start, period.end, undefined, {
    sitemaps: false,
  });
  // Whole-site totals are Search Console's day-by-day numbers, as Google's
  // Performance report shows them; without them the period is not complete.
  const daily = sync.dailyRows;
  const problems = [...sync.failedParts];
  if (daily === null && !problems.length) problems.push("daily totals could not be read");
  return {
    status: daily === null || problems.length ? "partial" : "completed",
    account: sync.propertyUrl,
    error: problems.length ? `Could not read: ${problems.join(" | ")}`.slice(0, 1000) : null,
    data: {
      startDate: sync.startDate,
      endDate: sync.endDate,
      totals: daily ? sumSearchRows(daily) : null,
      // Days Google had numbers for. A day with no searches has no row.
      daysWithData: daily?.length ?? null,
      dailyRows: daily,
      // Every page and every search, not a top list.
      pageRows: sync.pageRows,
      queryRows: sync.queryRows,
    },
  };
}

async function pullGoogleAds(client: PullClient, period: ReportPeriod): Promise<PullOutcome> {
  const customerId = normalizeCustomerId(client.ads_customer_id ?? "");
  const sync = await runGoogleAdsSync(customerId, period.start, period.end, { auctionInsights: false });
  const partial = describePartErrors(sync.partErrors);
  return {
    status: partial ? "partial" : "completed",
    account: sync.customerId,
    error: partial,
    data: {
      startDate: sync.startDate,
      endDate: sync.endDate,
      version: ADS_DATA_VERSION,
      totals: sync.totals,
      campaigns: sync.campaigns,
      keywordQuality: sync.keywordQuality,
      calls: sync.calls,
      // Google keeps crediting conversions to the day of the click, so these
      // are as of the moment they were pulled (pulled_at).
    },
  };
}

function pull(source: ReportSource, client: PullClient, period: ReportPeriod, admin: SupabaseClient) {
  if (source === "ga4") return pullGa4(client, period, admin);
  if (source === "search_console") return pullSearchConsole(client, period);
  return pullGoogleAds(client, period);
}

type PeriodRow = { id: number; client_id: number; kind: string; start_date: string; ready_at: string | null };

export type ReportPeriodPullSummary = ClientSyncSummary & {
  periods: string[];
  /** Periods that became ready on this run (every connected source complete). */
  newlyReady: number;
};

export async function runReportPeriodPull(
  admin: SupabaseClient,
  {
    startedAt = Date.now(),
    today = todayEastern(),
    onlySources,
  }: {
    startedAt?: number;
    today?: string;
    /** Pull only these sources (an admin's pull of Google Ads alone); all when left out. */
    onlySources?: readonly ReportSource[];
  } = {},
): Promise<ReportPeriodPullSummary> {
  const periods = periodsDue(today);
  const { data: clientRows, error: clientsError } = await admin
    .from("clients")
    .select("id, account_name, ga4_property_id, ga4_id, sc_url, website, is_website_only, ads_customer_id")
    .is("hidden_at", null)
    .order("account_name", { ascending: true });
  if (clientsError) throw new Error(clientsError.message);
  const clients = ((clientRows ?? []) as PullClient[]).map((client) => ({ client, sources: eligibleSources(client) }));
  const withSources = clients.filter((entry) => entry.sources.length > 0);

  // One stored row per client and period (created once, never changed here
  // except ready_at).
  const headers: PeriodRow[] = [];
  const headerRows = withSources.flatMap(({ client }) =>
    periods.map((period) => ({
      client_id: client.id,
      kind: period.kind,
      start_date: period.start,
      end_date: period.end,
      label: period.label,
    })),
  );
  for (let index = 0; index < headerRows.length; index += UPSERT_CHUNK) {
    const { data, error } = await admin
      .from("report_periods")
      .upsert(headerRows.slice(index, index + UPSERT_CHUNK), { onConflict: "client_id,kind,start_date" })
      .select("id, client_id, kind, start_date, ready_at");
    if (error) throw new Error(`Report periods could not be saved: ${error.message}`);
    headers.push(...((data ?? []) as PeriodRow[]));
  }
  const headerFor = (clientId: number, period: ReportPeriod) =>
    headers.find((row) => row.client_id === clientId && row.kind === period.kind && String(row.start_date).slice(0, 10) === period.start);

  // What is already stored. Every pull of these periods happened after the
  // oldest one started, so reading from then covers them all.
  const oldestStart = periods.reduce((min, period) => (period.start < min ? period.start : min), periods[0]?.start ?? today);
  const existing = await fetchAllRows<ExistingSource>(
    (from, to) =>
      admin
        .from("report_period_sources")
        .select("id, period_id, source, status, attempts, version:data->version")
        .gte("pulled_at", `${oldestStart}T00:00:00Z`)
        .order("id", { ascending: true })
        .range(from, to),
    "Stored report pulls",
  );
  const existingKey = (periodId: number, source: ReportSource) => `${periodId}:${source}`;
  const stored = new Map(existing.map((row) => [existingKey(row.period_id, row.source), row]));

  type WorkItem = { client: PullClient; period: ReportPeriod; periodId: number; source: ReportSource };
  // Newest periods first, so a deadline leaves the oldest back history for
  // the next morning rather than last month.
  const work: WorkItem[] = [];
  for (const period of periods) {
    for (const { client, sources } of withSources) {
      const header = headerFor(client.id, period);
      if (!header) continue;
      for (const source of sources) {
        if (onlySources && !onlySources.includes(source)) continue;
        if (needsPull(stored.get(existingKey(header.id, source)))) {
          work.push({ client, period, periodId: header.id, source });
        }
      }
    }
  }

  const { results, deferred } = await runInBatches(
    work,
    BATCH_SIZE,
    async (item): Promise<ClientSyncResult> => {
      const name = `${item.client.account_name} · ${item.period.label} · ${SOURCE_LABEL[item.source]}`;
      const before = stored.get(existingKey(item.periodId, item.source));
      const attempts = (before?.attempts ?? 0) + 1;
      // A complete pull being pulled again only to add newer parts: it is
      // never replaced by anything less than complete.
      const upgrading = before?.status === "completed";
      try {
        const outcome = await pull(item.source, item.client, item.period, admin);
        if (upgrading && outcome.status !== "completed") {
          const { error: keepError } = await admin
            .from("report_period_sources")
            .update({ attempts, error: `Pulled again to add newer parts, but: ${outcome.error ?? "incomplete"}`.slice(0, 1000) })
            .eq("period_id", item.periodId)
            .eq("source", item.source);
          stored.set(existingKey(item.periodId, item.source), { ...before!, attempts });
          return {
            clientId: item.client.id,
            accountName: name,
            status: "failed",
            error: `Kept the earlier complete pull. ${(outcome.error ?? "").slice(0, 150)}${keepError ? ` (and could not be recorded: ${keepError.message})` : ""}`,
          };
        }
        const { error } = await admin.from("report_period_sources").upsert(
          {
            period_id: item.periodId,
            client_id: item.client.id,
            source: item.source,
            status: outcome.status,
            attempts,
            error: outcome.error,
            account: outcome.account,
            data: outcome.data,
            pulled_at: new Date().toISOString(),
          },
          { onConflict: "period_id,source" },
        );
        if (error) throw new Error(`Pulled, but could not be saved: ${error.message}`);
        stored.set(existingKey(item.periodId, item.source), {
          id: before?.id ?? 0,
          period_id: item.periodId,
          source: item.source,
          status: outcome.status,
          attempts,
          version: item.source === "google_ads" ? ADS_DATA_VERSION : null,
        });
        if (outcome.status === "partial") {
          return { clientId: item.client.id, accountName: name, status: "failed", error: (outcome.error ?? "").slice(0, 200) };
        }
        return { clientId: item.client.id, accountName: name, status: "ok" };
      } catch (pullError) {
        const message = (pullError instanceof Error ? pullError.message : "Pull failed").replace(/\s+/g, " ");
        // An upgrade that fails keeps the earlier complete pull as it was.
        const status: SourceStatus = upgrading ? "completed" : isBlocked(message) ? "blocked" : "failed";
        // A failed retry keeps whatever an earlier partial pull stored.
        const record = before
          ? admin
              .from("report_period_sources")
              .update({ status: before.status === "partial" && status === "failed" ? "partial" : status, attempts, error: message.slice(0, 1000) })
              .eq("period_id", item.periodId)
              .eq("source", item.source)
          : admin.from("report_period_sources").insert({
              period_id: item.periodId,
              client_id: item.client.id,
              source: item.source,
              status,
              attempts,
              error: message.slice(0, 1000),
            });
        const { error: recordError } = await record;
        stored.set(existingKey(item.periodId, item.source), {
          id: before?.id ?? 0,
          period_id: item.periodId,
          source: item.source,
          status,
          attempts,
          version: before?.version ?? null,
        });
        return {
          clientId: item.client.id,
          accountName: name,
          status: status === "completed" ? "failed" : status,
          error: `${upgrading ? "Kept the earlier complete pull. " : ""}${message.slice(0, 180)}${recordError ? ` (and could not be recorded: ${recordError.message})` : ""}`,
        };
      }
    },
    { deadline: startedAt + DEADLINE_MS },
  );

  // A period is ready once every source the client is set up for is complete.
  let newlyReady = 0;
  const now = new Date().toISOString();
  for (const { client, sources } of withSources) {
    for (const period of periods) {
      const header = headerFor(client.id, period);
      if (!header || header.ready_at) continue;
      const complete = sources.every((source) => stored.get(existingKey(header.id, source))?.status === "completed");
      if (!complete) continue;
      const { error } = await admin
        .from("report_periods")
        .update({ ready_at: now, updated_at: now })
        .eq("id", header.id)
        .is("ready_at", null);
      if (error) throw new Error(`Could not mark a report period ready: ${error.message}`);
      newlyReady += 1;
    }
  }

  return {
    ...summarise(results, { skipped: clients.length - withSources.length, deferred: deferred.length }),
    periods: periods.map((period) => period.label),
    newlyReady,
  };
}
