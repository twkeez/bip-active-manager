import { describe, expect, it } from "vitest";
import { monthPeriod, quarterPeriod } from "./dates";
import { buildStoredReportInputs, describeStoredSources, type StoredSourceRow } from "./stored-report";

const client = {
  id: 7,
  account_name: "Test Vet",
  ga4_property_id: "123456789",
  sc_url: "sc-domain:testvet.com",
  ads_customer_id: "123-456-7890",
};
const november = monthPeriod(2026, 11);
const october = monthPeriod(2026, 10);
const settled = "2026-12-14";

let nextId = 1;
function row(
  source: StoredSourceRow["source"],
  period: { start: string; end: string },
  data: Record<string, unknown>,
  status: StoredSourceRow["status"] = "completed",
  error: string | null = null,
): StoredSourceRow {
  return {
    id: nextId++,
    period_id: 1,
    source,
    status,
    error,
    account: source === "ga4" ? "123456789" : source === "google_ads" ? "1234567890" : "sc-domain:testvet.com",
    data: { startDate: period.start, endDate: period.end, ...data },
    pulled_at: "2026-12-15T11:31:00Z",
  };
}

const ga4 = (period: { start: string; end: string }, previousTotals: unknown = { sessions: 90 }) =>
  row("ga4", period, { totals: { sessions: 100 }, previousTotals, channelBreakdown: [], topPages: [] });
const search = (period: { start: string; end: string }, clicks: number[]) =>
  row("search_console", period, {
    totals: {},
    daysWithData: clicks.length,
    dailyRows: clicks.map((c, i) => ({ date: `${period.start.slice(0, 8)}${String(i + 1).padStart(2, "0")}`, clicks: c, impressions: c * 10, ctr: 0.1, position: 5 })),
    pageRows: [{ key: "https://testvet.com/", clicks: 40, impressions: 400, ctr: 0.1, position: 4 }],
    queryRows: [{ key: "vet near me", clicks: 12, impressions: 100, ctr: 0.12, position: 3 }],
  });
const ads = (period: { start: string; end: string }, extra: Record<string, unknown> = { auctionInsights: [] }) =>
  row("google_ads", period, { totals: { clicks: 50, cost: 200 }, campaigns: [], calls: [], version: 2, ...extra });

describe("buildStoredReportInputs", () => {
  it("is ready when every source the client has is stored for the period", () => {
    const result = buildStoredReportInputs({
      client,
      period: november,
      current: [ga4(november), search(november, [10, 20, 30]), ads(november)],
      previous: [search(october, [5, 5]), ads(october)],
      today: settled,
    });
    expect(result.ready).toBe(true);
    expect(result.problems).toEqual([]);
    expect(result.notes).toEqual([]);
    expect(result.title).toBe("November 2026");
    expect(result.comparisonTitle).toBe("October 2026");
    expect(result.ga4Snapshot).toMatchObject({ start_date: "2026-11-01", end_date: "2026-11-30", totals: { sessions: 100 } });
    expect(result.adsSnapshot).toMatchObject({ start_date: "2026-11-01", end_date: "2026-11-30", customer_id: "1234567890" });
    expect(result.previousAdsSnapshot).toMatchObject({ start_date: "2026-10-01", end_date: "2026-10-31" });
  });

  it("adds Search Console totals up from the day-by-day numbers, labelled with the period's own dates", () => {
    const result = buildStoredReportInputs({
      client,
      period: november,
      current: [ga4(november), search(november, [10, 20, 30]), ads(november)],
      previous: [search(october, [5, 5])],
      today: settled,
    });
    expect(result.gscSiteTotals?.current).toMatchObject({
      clicks: 60,
      impressions: 600,
      startDate: "2026-11-01",
      endDate: "2026-11-30",
      source: "daily",
    });
    expect(result.gscSiteTotals?.previous).toMatchObject({ clicks: 10, impressions: 100 });
    expect(result.gscPreviousAvailable).toBe(true);
    expect(result.gscCurrentPages).toHaveLength(1);
    expect(result.gscCurrentPages[0]).toMatchObject({ page_url: "https://testvet.com/", clicks: 40 });
    expect(result.gscPreviousPages).toHaveLength(1);
    expect(result.gscQueryRows.map((r) => r.period)).toEqual(["current", "previous"]);
  });

  it("counts a period with no searches at all as zero, not missing", () => {
    const result = buildStoredReportInputs({
      client: { ...client, ga4_property_id: null, ads_customer_id: null },
      period: november,
      current: [search(november, [])],
      previous: [],
      today: settled,
    });
    expect(result.ready).toBe(true);
    expect(result.gscSiteTotals?.current).toMatchObject({ clicks: 0, impressions: 0 });
  });

  it("names a source that hasn't been pulled and doesn't report it as ready", () => {
    const result = buildStoredReportInputs({
      client,
      period: november,
      current: [ga4(november), search(november, [1])],
      previous: [],
      today: settled,
    });
    expect(result.ready).toBe(false);
    expect(result.adsSnapshot).toBeNull();
    expect(result.problems).toEqual([
      "Google Ads for November 2026 hasn't been pulled yet. The morning job (6:30 AM Eastern) pulls it; only periods from September 2026 on are kept.",
    ]);
  });

  it("uses no numbers from an incomplete or blocked pull", () => {
    const result = buildStoredReportInputs({
      client,
      period: november,
      current: [
        { ...ga4(november), status: "partial", error: "Timed out" },
        { ...search(november, [1]), status: "blocked", error: "User does not have sufficient permission" },
        ads(november),
      ],
      previous: [],
      today: settled,
    });
    expect(result.ready).toBe(false);
    expect(result.ga4Snapshot).toBeNull();
    expect(result.gscSiteTotals).toBeUndefined();
    expect(result.gscCurrentPages).toEqual([]);
    expect(result.gscQueryRows).toEqual([]);
    expect(result.problems[0]).toContain("Google Analytics for November 2026 came back incomplete (Timed out)");
    expect(result.problems[1]).toContain("Search Console for November 2026 couldn't be pulled: Google refused access");
    expect(result.sources.map((s) => s.state)).toEqual(["partial", "blocked", "stored"]);
  });

  it("refuses a pull stored for the wrong dates", () => {
    const result = buildStoredReportInputs({
      client: { ...client, ga4_property_id: null, ads_customer_id: null },
      period: november,
      current: [search({ start: "2026-11-01", end: "2026-11-29" }, [1])],
      previous: [],
      today: settled,
    });
    expect(result.ready).toBe(false);
    expect(result.gscSiteTotals).toBeUndefined();
    expect(result.problems).toEqual(["Search Console for November 2026 was stored for the wrong dates, so it isn't used."]);
  });

  it("doesn't compare with an earlier period that isn't stored complete", () => {
    const result = buildStoredReportInputs({
      client,
      period: november,
      current: [ga4(november, null), search(november, [3]), ads(november)],
      previous: [{ ...ads(october), status: "partial", error: "x" }, search({ start: "2026-10-01", end: "2026-10-30" }, [9])],
      today: settled,
    });
    expect(result.ready).toBe(true);
    expect(result.previousAdsSnapshot).toBeNull();
    expect(result.gscSiteTotals?.previous).toBeNull();
    expect(result.gscPreviousAvailable).toBe(false);
    expect(result.gscPreviousPages).toEqual([]);
    expect(result.notes).toEqual([
      "Google Analytics has no October 2026 numbers to compare with.",
      "Google Ads for October 2026 isn't stored, so Ads shows no comparison.",
      "Search Console for October 2026 isn't stored, so Search shows no comparison.",
    ]);
  });

  it("notes an Ads pull stored before competitor numbers were kept", () => {
    const result = buildStoredReportInputs({
      client: { ...client, ga4_property_id: null, sc_url: null },
      period: november,
      current: [ads(november, {})],
      previous: [ads(october)],
      today: settled,
    });
    expect(result.ready).toBe(true);
    expect(result.notes).toEqual([
      "This Google Ads pull was stored before competitor (auction) numbers were kept, so they show as not available.",
    ]);
  });

  it("says a month that isn't over, or is still settling, has no numbers yet", () => {
    const open = buildStoredReportInputs({ client, period: monthPeriod(2026, 12), current: [], previous: [], today: settled });
    expect(open.ready).toBe(false);
    expect(open.problems).toEqual([
      "December 2026 isn't over yet. Its numbers are pulled from Google on Jan 5, 2027, once they have settled.",
    ]);
    const settling = buildStoredReportInputs({ client, period: november, current: [], previous: [], today: "2026-12-03" });
    expect(settling.problems).toEqual([
      "November 2026 has ended, but Google's numbers are still settling. They are pulled on Dec 5, 2026.",
    ]);
  });

  it("reports a quarter against the quarter before it", () => {
    const q3 = quarterPeriod(2026, 3);
    const q2 = quarterPeriod(2026, 2);
    const result = buildStoredReportInputs({
      client: { ...client, ga4_property_id: null, sc_url: null },
      period: q3,
      current: [ads(q3)],
      previous: [ads(q2)],
      today: settled,
    });
    expect(result.ready).toBe(true);
    expect(result.title).toBe("Q3 2026 (July to September)");
    expect(result.comparisonTitle).toBe("Q2 2026");
    expect(result.adsSnapshot).toMatchObject({ start_date: "2026-07-01", end_date: "2026-09-30" });
    expect(result.previousAdsSnapshot).toMatchObject({ start_date: "2026-04-01", end_date: "2026-06-30" });
  });

  it("names a client with no Google sources set up", () => {
    const result = buildStoredReportInputs({
      client: { id: 1, account_name: "None" },
      period: november,
      current: [],
      previous: [],
      today: settled,
    });
    expect(result.ready).toBe(false);
    expect(result.problems[0]).toContain("no Google Analytics property, Search Console site or Google Ads account");
  });

  it("leaves out a stored source the client is no longer set up for", () => {
    const result = buildStoredReportInputs({
      client: { ...client, ads_customer_id: null },
      period: november,
      current: [ga4(november), search(november, [1]), ads(november)],
      previous: [],
      today: settled,
    });
    expect(result.adsSnapshot).toBeNull();
    expect(result.sources.map((s) => s.source)).toEqual(["ga4", "search_console"]);
  });
});

describe("describeStoredSources", () => {
  it("says what the numbers cover and when they were pulled", () => {
    const result = buildStoredReportInputs({
      client,
      period: november,
      current: [ga4(november), search(november, [1]), ads(november)],
      previous: [],
      today: settled,
    });
    expect(describeStoredSources(result)).toBe(
      "Google Analytics, Search Console, Google Ads for November 2026, compared with October 2026. Pulled from Google Dec 15, 2026.",
    );
  });

  it("says plainly when nothing is stored", () => {
    const result = buildStoredReportInputs({ client, period: november, current: [], previous: [], today: settled });
    expect(describeStoredSources(result)).toBe("No Google numbers for November 2026 are stored yet.");
  });
});
