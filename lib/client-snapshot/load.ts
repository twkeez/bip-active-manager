import type { SupabaseClient } from "@supabase/supabase-js";
import { fetchAllRows } from "@/lib/data-integrity/fetch-all";
import { withIntegrityScope } from "@/lib/data-integrity/server";
import { isReputationClient } from "@/lib/gbp/reputation-only";
import { loadBasecampActivity } from "@/lib/poobah/basecamp";
import { PoobahError } from "@/lib/poobah/validate";
import type { MonthKey } from "@/lib/reporting/monthly";
import { monthPeriod, previousPeriod, settleDate, todayEastern, type ReportPeriod } from "@/lib/reporting/periods/dates";
import type { PullClient } from "@/lib/reporting/periods/pull";
import { parseCadence, periodForMonth, shortCalendarDate, type ReportCadence } from "@/lib/reporting/periods/report-period";
import { loadStoredReportInputs, type StoredReportInputs } from "@/lib/reporting/periods/stored-report";
import { buildSocialForPeriod, shiftDate, storedSocialDatesForPeriod } from "@/lib/reporting/social-metrics";
import { readWorkPicks } from "./work-picks";
import type { SocialDailySnapshot } from "@/lib/types/client";

/**
 * A client's Monthly Snapshot: a few basic numbers and the work we did, in
 * plain words, meant to replace the AgencyAnalytics dashboards (Tom,
 * 2026-10-08: "most don't look; I just want to give them some basic metrics",
 * goals "saving money and showing our work").
 *
 * Self-contained on purpose: it takes a client id and returns only what is
 * safe to show that client. The BIP Control preview renders it; the client
 * portal renders the published copy.
 *
 * Step 1 of the snapshot plan (Tom, Dec 14 2026: "Build step 1"): the numbers
 * are the monthly report's own, the stored calendar month (or quarter for a
 * quarterly client), pulled once after it settled and compared with the period
 * before (lib/reporting/periods/stored-report.ts). Nothing falls back to the
 * rolling nightly copies. Reviews show only for reputation (ORM) clients
 * ("Reputation only"), from their nightly listing copies at the period's end.
 *
 * A number we cannot stand behind is left out with a reason, never shown
 * wrong. When the period's numbers are not all stored, `problems` says why and
 * the snapshot cannot be published; if any read behind the page was cut
 * short, the whole snapshot is marked incomplete.
 */

export type SnapshotMetric = {
  label: string;
  value: number;
  previous: number | null;
  format: "count" | "money" | "percent" | "rating";
  /** True when a rise is bad news (cost per lead). */
  lowerIsBetter?: boolean;
  note?: string;
};

export type SnapshotSection = {
  key: "website" | "search" | "ads" | "social" | "listing";
  title: string;
  period: string;
  metrics: SnapshotMetric[];
  /** Plain-language breakdown lines, e.g. where visitors came from. */
  details?: { label: string; value: string }[];
  /** A plain sentence under the numbers, for the client. */
  footnote?: string;
};

export type SnapshotWorkItem = { date: string; author: string; thread: string; excerpt: string; url: string | null };

/** One of our posts in the period, for the strategist to tick (step 2). Never shown to the client. */
export type SnapshotWorkChoice = SnapshotWorkItem & { recordingId: number; picked: boolean };

/** The stored period a snapshot covers. Published copies from before Dec 2026 have none. */
export type SnapshotPeriod = {
  kind: "month" | "quarter";
  start: string;
  end: string;
  /** "November 2026" or "Q3 2026 (July to September)". */
  title: string;
  /** "October 2026" or "Q2 2026": what every change is compared with. */
  comparisonTitle: string;
  /** The month this snapshot counts toward on Monthly reports: the period's last month. */
  reportMonth: MonthKey;
};

export type ClientSnapshot = {
  clientId: number;
  clientName: string;
  generatedAt: string;
  /** Missing on snapshots published before the stored periods (they show "the 30 days before"). */
  period?: SnapshotPeriod;
  sections: SnapshotSection[];
  /** Our Basecamp posts from the period that a strategist ticked to show. Nothing shows unless ticked. */
  work: SnapshotWorkItem[];
  /**
   * Every post of ours in the period, ticked or not, for the preview's picker.
   * Internal: stripped before a snapshot is published.
   */
  workChoices?: SnapshotWorkChoice[];
  /** Who last saved the ticks for this period, and when; null when nobody has yet. Internal. */
  workPicks?: { updatedAt: string; updatedBy: string } | null;
  /** Why a section is missing, in words for us, not the client. */
  omitted: string[];
  /**
   * Why this snapshot can't be published yet, in words for us (a source not
   * stored, the period not settled). Missing on older published copies.
   */
  problems?: string[];
  /** A read behind this page was cut short: do not show it to a client. */
  incomplete: boolean;
};

const EXCERPT_CHARS = 280;

/** Google Analytics channel names, in words a practice owner uses. */
export const CHANNEL_LABEL: Record<string, string> = {
  Direct: "Typed your address or used a bookmark",
  "Organic Search": "Found you on Google and other search",
  "Paid Search": "Your search ads",
  Display: "Your display ads",
  "Cross-network": "Your Google Ads (other placements)",
  "Organic Social": "Social media",
  "Paid Social": "Your social ads",
  "Paid Video": "Your video ads",
  "Organic Video": "Videos (such as YouTube)",
  Referral: "Links on other websites",
  Email: "Email",
  "Organic Maps": "Google Maps",
  "Organic Shopping": "Shopping listings",
  "AI Assistant": "AI assistants (such as ChatGPT)",
  SMS: "Text messages",
  Affiliates: "Partner websites",
  Audio: "Audio ads",
  "Mobile Push Notifications": "Phone notifications",
};

/** The client-facing words for a Google Analytics channel; anything unknown reads "Other". */
export function channelLabel(channel: string): string {
  return CHANNEL_LABEL[channel] ?? "Other";
}

function excerpt(text: string | null): string {
  const flat = (text ?? "").replace(/\s+/g, " ").trim();
  return flat.length > EXCERPT_CHARS ? `${flat.slice(0, EXCERPT_CHARS).replace(/\s\S*$/, "")}…` : flat;
}

const monthKeyOf = (date: string) => date.slice(0, 7) as MonthKey;

/**
 * The period a snapshot shows by default: the newest whole month (or quarter)
 * whose numbers have settled and been pulled (the 5th of the month after it
 * ends). On Dec 3 that is October; from Dec 5 it is November.
 */
export function defaultSnapshotPeriod(cadence: ReportCadence, today: string): ReportPeriod {
  const year = Number(today.slice(0, 4));
  const month1 = Number(today.slice(5, 7));
  for (let back = 1; back < 24; back += 1) {
    const period = periodForMonth(monthKeyOf(monthPeriod(year, month1 - back).start), cadence);
    if (settleDate(period) <= today) return period;
  }
  return periodForMonth(monthKeyOf(monthPeriod(year, month1 - 1).start), cadence);
}

/** "Nov 1" from a YYYY-MM-DD date or an ISO time. */
function shortDay(value: string): string {
  return shortCalendarDate(value.slice(0, 10)).replace(/, \d{4}$/, "");
}

/** What the snapshot needs from the stored period, apart from blocked sources. */
function periodProblems(stored: StoredReportInputs, omitted: string[]): string[] {
  const problems: string[] = [];
  for (const source of stored.sources) {
    if (source.state === "stored") continue;
    if (source.state === "blocked") {
      // Google refused access (48 Search Console sites, Dec 14 2026): the
      // section is left out and the rest can still go to the client.
      omitted.push(`${source.label}: Google refused access for ${stored.title}${source.detail ? ` (${source.detail})` : ""}, so the section is left out.`);
      continue;
    }
    problems.push(
      source.state === "missing"
        ? `${source.label} for ${stored.title} isn't stored yet.`
        : `${source.label} for ${stored.title} came back incomplete${source.detail ? ` (${source.detail})` : ""}.`,
    );
  }
  // The period-wide lines (not over yet, still settling) name no single source.
  for (const line of stored.problems) {
    if (/isn't over yet|still settling/.test(line)) problems.unshift(line);
  }
  return problems;
}

/** Pure: the website section from the stored Google Analytics pull. */
export function websiteSection(stored: Pick<StoredReportInputs, "ga4Snapshot" | "title" | "sources">, omitted: string[]): SnapshotSection | null {
  const snapshot = stored.ga4Snapshot;
  if (!snapshot?.totals) {
    if (!stored.sources.some((s) => s.source === "ga4")) omitted.push("Website: no Google Analytics property is set up for this client.");
    return null;
  }
  const t = snapshot.totals;
  const p = snapshot.previous_totals ?? null;
  // Channels the client would recognise, merged when two land on the same
  // words (several unknown channels all read "Other").
  const merged = new Map<string, number>();
  for (const c of snapshot.channel_breakdown ?? []) {
    if (!(c.users > 0)) continue;
    const label = channelLabel(c.channel);
    merged.set(label, (merged.get(label) ?? 0) + c.users);
  }
  const channels = [...merged.entries()].sort((a, b) => b[1] - a[1]).slice(0, 4);
  return {
    key: "website",
    title: "Your website",
    period: stored.title,
    metrics: [
      { label: "Visitors", value: t.users ?? 0, previous: p?.users ?? null, format: "count" },
      { label: "Visits", value: t.sessions ?? 0, previous: p?.sessions ?? null, format: "count" },
    ],
    details: channels.length ? channels.map(([label, users]) => ({ label, value: `${users.toLocaleString("en-US")} visitors` })) : undefined,
  };
}

/** Pure: the Search Console section from the stored day-by-day totals. */
export function searchSection(
  stored: Pick<StoredReportInputs, "gscSiteTotals" | "title" | "sources">,
  problems: string[],
): SnapshotSection | null {
  const totals = stored.gscSiteTotals;
  if (!totals) {
    const state = stored.sources.find((s) => s.source === "search_console");
    if (state?.state === "stored") problems.push(`Search Console for ${stored.title} has no day-by-day totals stored.`);
    return null;
  }
  return {
    key: "search",
    title: "Google search",
    period: stored.title,
    metrics: [
      { label: "Clicks from Google search", value: totals.current.clicks, previous: totals.previous?.clicks ?? null, format: "count" },
      {
        label: "Times you showed up in Google search",
        value: totals.current.impressions,
        previous: totals.previous?.impressions ?? null,
        format: "count",
      },
    ],
  };
}

/** Pure: the Google Ads section from the stored period and the one before. */
export function adsSection(
  stored: Pick<StoredReportInputs, "adsSnapshot" | "previousAdsSnapshot" | "title">,
  omitted: string[],
): SnapshotSection | null {
  const current = stored.adsSnapshot;
  if (!current?.totals) return null;
  const t = current.totals;
  const p = stored.previousAdsSnapshot?.totals ?? null;
  const spend = (t.cost_micros ?? 0) / 1e6;
  if (spend <= 0 && !(t.clicks ?? 0)) {
    omitted.push(`Google Ads: the account had no spend in ${stored.title}, so the section is left out.`);
    return null;
  }
  const prevSpend = p ? (p.cost_micros ?? 0) / 1e6 : null;
  const leads = t.conversions ?? 0;
  const prevLeads = p ? (p.conversions ?? 0) : null;
  const metrics: SnapshotMetric[] = [
    { label: "Ad spend", value: spend, previous: prevSpend, format: "money" },
    { label: "Clicks to your site", value: t.clicks ?? 0, previous: p?.clicks ?? null, format: "count" },
  ];
  const calls = t.phone_calls ?? 0;
  if (calls > 0 || (p?.phone_calls ?? 0) > 0) {
    // Every call from the ads' call buttons, however short. Leads count only
    // what the account counts as conversions, so calls can be higher.
    metrics.push({ label: "All calls from your ads", value: calls, previous: p?.phone_calls ?? null, format: "count" });
  }
  if (leads > 0) {
    metrics.push({ label: "Leads", value: Math.round(leads), previous: prevLeads == null ? null : Math.round(prevLeads), format: "count" });
    metrics.push({
      label: "Cost per lead",
      value: spend / leads,
      previous: prevSpend != null && prevLeads ? prevSpend / prevLeads : null,
      format: "money",
      lowerIsBetter: true,
    });
  }
  return {
    key: "ads",
    title: "Google Ads",
    period: stored.title,
    metrics,
    footnote:
      leads > 0 && calls > 0
        ? "All calls counts every call from your ads. Leads counts the calls and other actions Google Ads records as conversions, so it can be lower."
        : undefined,
  };
}

/** Pure: followers for the period from the stored social days. */
export function socialSection(
  rows: SocialDailySnapshot[],
  period: ReportPeriod,
  title: string,
  problems: string[],
  omitted: string[],
): SnapshotSection | null {
  const current = buildSocialForPeriod(rows, period);
  const before = buildSocialForPeriod(rows, previousPeriod(period));
  const { baseline, last } = storedSocialDatesForPeriod(period);
  const metrics: SnapshotMetric[] = [];
  for (const platform of current.platforms) {
    const name = platform.platform === "facebook" ? "Facebook" : "Instagram";
    if (platform.daysStored < platform.daysInPeriod) {
      problems.push(`${name} has ${platform.daysStored} of ${platform.daysInPeriod} days stored for ${title}, so its follower numbers are short.`);
    }
    if (platform.platform === "facebook") {
      // Facebook's daily value is the running follower total, stored under
      // the next day's date: the total at the period's end against its start.
      const own = rows.filter((r) => r.platform === "facebook" && r.follows != null);
      const end = own
        .filter((r) => r.snapshot_date.slice(0, 10) <= last)
        .sort((a, b) => b.snapshot_date.localeCompare(a.snapshot_date))[0];
      const start = own.find((r) => r.snapshot_date.slice(0, 10) === baseline);
      if (!end?.follows) continue;
      metrics.push({ label: "Facebook followers", value: end.follows, previous: start?.follows ?? null, format: "count" });
    } else {
      // Instagram's daily value is new followers that day, so it is added up.
      if (platform.newFollowers == null) continue;
      const previous = before.platforms.find((p) => p.platform === "instagram");
      metrics.push({
        label: "New Instagram followers",
        value: platform.newFollowers,
        previous: previous && previous.daysStored === previous.daysInPeriod ? previous.newFollowers : null,
        format: "count",
      });
    }
  }
  if (!metrics.length) {
    omitted.push(`Social: no follower numbers stored for ${title}.`);
    return null;
  }
  return { key: "social", title: "Social media", period: title, metrics };
}

export type ListingRow = { created_at: string; rating: number | null; user_ratings_total: number | null };

/**
 * The listing copy that stands for the end of a period: the first nightly copy
 * taken after the period's last day (the refresh runs about 5 AM Eastern),
 * within three days; failing that, the last copy in the two days before.
 */
export function pickPeriodEndCopy(rows: ListingRow[], periodEnd: string): ListingRow | null {
  const after = `${shiftDate(periodEnd, 1)}T04:00:00Z`;
  const latestAfter = `${shiftDate(periodEnd, 4)}T04:00:00Z`;
  const earliestBefore = `${shiftDate(periodEnd, -2)}T04:00:00Z`;
  const usable = rows.filter((r) => r.rating != null && r.user_ratings_total != null);
  const next = usable
    .filter((r) => r.created_at >= after && r.created_at < latestAfter)
    .sort((a, b) => a.created_at.localeCompare(b.created_at))[0];
  if (next) return next;
  return (
    usable
      .filter((r) => r.created_at >= earliestBefore && r.created_at < after)
      .sort((a, b) => b.created_at.localeCompare(a.created_at))[0] ?? null
  );
}

async function listing(
  admin: SupabaseClient,
  clientId: number,
  orm: string | null,
  period: ReportPeriod,
  title: string,
  comparisonTitle: string,
  omitted: string[],
): Promise<SnapshotSection | null> {
  // Reviews only for reputation (ORM) clients (Tom, Dec 14 2026: "Reputation
  // only"): only their listings are refreshed nightly, so only they have a
  // count at each month's end without a paid pull.
  if (!isReputationClient(orm)) {
    omitted.push("Reviews: not a reputation (ORM) client, so there is no reviews section.");
    return null;
  }
  const before = previousPeriod(period);
  // Every refresh in the few days around each period's end, read whole.
  const read = async (end: string) => {
    const rows = await fetchAllRows<ListingRow>(
      (from, to) =>
        admin
          .from("client_gbp_snapshots")
          .select("created_at,rating,user_ratings_total")
          .eq("client_id", clientId)
          .eq("run_status", "completed")
          .gte("created_at", `${shiftDate(end, -2)}T04:00:00Z`)
          .lt("created_at", `${shiftDate(end, 4)}T04:00:00Z`)
          .order("created_at", { ascending: true })
          .order("id", { ascending: true })
          .range(from, to),
      "Google listing at the period's end",
    );
    return pickPeriodEndCopy(rows, end);
  };
  const [now, then] = await Promise.all([read(period.end), read(before.end)]);
  if (!now?.rating) {
    omitted.push(`Reviews: no listing refresh near the end of ${title}, so the section is left out.`);
    return null;
  }
  if (!then) omitted.push(`Reviews: no listing refresh near the end of ${comparisonTitle}, so reviews show no comparison.`);
  return {
    key: "listing",
    title: "Your Google reviews",
    period: `As of ${shortDay(easternDay(now.created_at))}`,
    metrics: [
      { label: "Star rating", value: now.rating, previous: null, format: "rating" },
      { label: "Google reviews", value: now.user_ratings_total ?? 0, previous: then?.user_ratings_total ?? null, format: "count" },
    ],
  };
}

/** The Eastern calendar day of a timestamp. */
function easternDay(iso: string): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" }).format(
    new Date(iso),
  );
}

/** Only the ticked posts, newest first, in the shape the client sees. */
export function pickedWork(choices: SnapshotWorkChoice[]): SnapshotWorkItem[] {
  return choices.filter((choice) => choice.picked).map(({ date, author, thread, excerpt, url }) => ({ date, author, thread, excerpt, url }));
}

type WorkCandidate = SnapshotWorkItem & { recordingId: number };

async function work(admin: SupabaseClient, clientId: number, period: ReportPeriod, omitted: string[]): Promise<WorkCandidate[]> {
  // Our posts dated inside the period. The read goes back from today far
  // enough to reach the period's first day, then is trimmed to the period.
  const days = Math.min(365, Math.ceil((Date.now() - Date.parse(`${period.start}T00:00:00Z`)) / 86_400_000) + 2);
  try {
    const activity = await loadBasecampActivity(admin, clientId, days);
    return activity.threads
      .filter((thread) => !/^\s*internal\b/i.test(thread.title))
      .flatMap((thread) =>
        thread.posts
          .filter((post) => post.side === "Beyond Indigo" && post.text)
          .filter((post) => {
            const day = easternDay(post.at);
            return day >= period.start && day <= period.end;
          })
          .map((post) => ({
            recordingId: post.recording_id,
            date: post.at,
            author: post.author.split("|")[0].trim().split(/\s+/)[0],
            thread: thread.title,
            excerpt: excerpt(post.text),
            url: thread.url,
          })),
      )
      .sort((a, b) => b.date.localeCompare(a.date) || b.recordingId - a.recordingId);
  } catch (error) {
    if (error instanceof PoobahError && error.status === 404) {
      omitted.push("Our work: no Basecamp project is linked to this client.");
      return [];
    }
    throw error;
  }
}

type ClientRow = PullClient & { public_name: string | null; orm: string | null; report_cadence?: string | null };

/** The period a snapshot shows: the picked month (or its quarter), else the newest settled one. */
export function snapshotPeriodFor(reportCadence: string | null | undefined, month: MonthKey | undefined, today: string): ReportPeriod {
  const cadence = parseCadence(reportCadence);
  return month ? periodForMonth(month, cadence) : defaultSnapshotPeriod(cadence, today);
}

/**
 * The posts of ours a strategist can tick for a client's period: the same list
 * the snapshot is built from, so a save can be checked against it.
 */
export async function loadWorkCandidates(
  admin: SupabaseClient,
  clientId: number,
  options: { month?: MonthKey } = {},
): Promise<{ period: ReportPeriod; recordingIds: number[] }> {
  const { data: client, error } = await admin.from("clients").select("id,report_cadence").eq("id", clientId).maybeSingle();
  if (error) throw new Error(`Client: ${error.message}`);
  if (!client) throw new PoobahError(`No client with id ${clientId}.`, 404);
  const period = snapshotPeriodFor(client.report_cadence as string | null, options.month, todayEastern());
  const candidates = await work(admin, clientId, period, []);
  return { period, recordingIds: candidates.map((candidate) => candidate.recordingId) };
}

/**
 * The snapshot for a client's stored period: `month` picks the month (or, for
 * a quarterly client, the quarter that month is in); without it, the newest
 * settled period.
 */
export async function loadClientSnapshot(
  admin: SupabaseClient,
  clientId: number,
  options: { month?: MonthKey } = {},
): Promise<ClientSnapshot> {
  const { result, truncated } = await withIntegrityScope(async () => {
    const { data: client, error } = await admin
      .from("clients")
      .select("id,account_name,public_name,orm,report_cadence,ga4_property_id,ga4_id,sc_url,website,is_website_only,ads_customer_id")
      .eq("id", clientId)
      .maybeSingle<ClientRow>();
    if (error) throw new Error(`Client: ${error.message}`);
    if (!client) throw new PoobahError(`No client with id ${clientId}.`, 404);

    const today = todayEastern();
    const period = snapshotPeriodFor(client.report_cadence, options.month, today);
    const stored = await loadStoredReportInputs(admin, client, period, today);
    const omitted: string[] = [];
    const problems = periodProblems(stored, omitted);

    // Social: every stored day from the period before's start to this period's last.
    const socialStart = storedSocialDatesForPeriod(previousPeriod(period)).baseline;
    const socialEnd = storedSocialDatesForPeriod(period).last;
    const [socialRows, l, candidates, picks] = await Promise.all([
      fetchAllRows<SocialDailySnapshot>(
        (from, to) =>
          admin
            .from("client_social_daily_snapshots")
            .select("*")
            .eq("client_id", clientId)
            .gte("snapshot_date", socialStart)
            .lte("snapshot_date", socialEnd)
            .order("snapshot_date", { ascending: true })
            .order("id", { ascending: true })
            .range(from, to),
        "Social for the snapshot period",
      ),
      listing(admin, clientId, client.orm, period, stored.title, stored.comparisonTitle, omitted),
      work(admin, clientId, period, omitted),
      // A failed read of the ticks blocks publishing rather than showing an empty "What we did".
      readWorkPicks(admin, clientId, period).catch((error: unknown) => {
        problems.push(error instanceof Error ? error.message : "Could not read the ticked posts.");
        return null;
      }),
    ]);
    const ticked = new Set(picks?.recordingIds ?? []);
    const workChoices: SnapshotWorkChoice[] = candidates.map((candidate) => ({ ...candidate, picked: ticked.has(candidate.recordingId) }));
    const w = websiteSection(stored, omitted);
    const s = searchSection(stored, problems);
    const a = adsSection(stored, omitted);
    const so = socialSection(socialRows, period, stored.title, problems, omitted);
    omitted.push(...stored.notes);

    return {
      clientId,
      clientName: client.public_name?.trim() || client.account_name,
      generatedAt: new Date().toISOString(),
      period: {
        kind: period.kind,
        start: period.start,
        end: period.end,
        title: stored.title,
        comparisonTitle: stored.comparisonTitle,
        reportMonth: monthKeyOf(period.end),
      },
      sections: [w, s, a, so, l].filter((section): section is SnapshotSection => Boolean(section)),
      work: pickedWork(workChoices),
      workChoices,
      workPicks: picks ? { updatedAt: picks.updatedAt, updatedBy: picks.updatedBy } : null,
      omitted,
      problems,
    };
  });
  return { ...result, incomplete: truncated.length > 0 };
}

/** Why a snapshot can't go to the client, or null when it can. */
export function publishBlocker(snapshot: ClientSnapshot): string | null {
  if (snapshot.incomplete) return "some data behind this snapshot was cut short (see Data health)";
  if (snapshot.problems?.length) return snapshot.problems.join(" ");
  return null;
}
