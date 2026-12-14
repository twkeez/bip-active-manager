import { describe, expect, it } from "vitest";
import { monthPeriod, quarterPeriod } from "@/lib/reporting/periods/dates";
import type { AdsSnapshot, Ga4Snapshot, SocialDailySnapshot } from "@/lib/types/client";
import {
  adsSection,
  channelLabel,
  defaultSnapshotPeriod,
  pickPeriodEndCopy,
  publishBlocker,
  searchSection,
  socialSection,
  websiteSection,
  type ClientSnapshot,
} from "./load";

const ads = (totals: Partial<AdsSnapshot["totals"]>) => ({ totals }) as AdsSnapshot;

describe("snapshot period", () => {
  it("shows the newest month whose numbers have settled (the 5th)", () => {
    expect(defaultSnapshotPeriod("month", "2026-12-14")).toEqual(monthPeriod(2026, 11));
    expect(defaultSnapshotPeriod("month", "2026-12-04")).toEqual(monthPeriod(2026, 10));
    expect(defaultSnapshotPeriod("month", "2026-12-05")).toEqual(monthPeriod(2026, 11));
    expect(defaultSnapshotPeriod("month", "2027-01-10")).toEqual(monthPeriod(2026, 12));
  });

  it("shows a quarterly client the newest settled quarter", () => {
    expect(defaultSnapshotPeriod("quarter", "2026-12-14")).toEqual(quarterPeriod(2026, 3));
    expect(defaultSnapshotPeriod("quarter", "2027-01-04")).toEqual(quarterPeriod(2026, 3));
    expect(defaultSnapshotPeriod("quarter", "2027-01-05")).toEqual(quarterPeriod(2026, 4));
  });
});

describe("Google Ads section", () => {
  it("shows every call and the leads separately, compared with the period before", () => {
    const omitted: string[] = [];
    const section = adsSection(
      {
        title: "November 2026",
        adsSnapshot: ads({ cost_micros: 4_805_980_000, clicks: 416, phone_calls: 108, conversions: 43 }),
        previousAdsSnapshot: ads({ cost_micros: 4_908_000_000, clicks: 434, phone_calls: 100, conversions: 50 }),
      },
      omitted,
    )!;
    expect(section.period).toBe("November 2026");
    expect(section.metrics.map((m) => [m.label, Math.round(m.value * 100) / 100, m.previous && Math.round(m.previous * 100) / 100])).toEqual([
      ["Ad spend", 4805.98, 4908],
      ["Clicks to your site", 416, 434],
      ["All calls from your ads", 108, 100],
      ["Leads", 43, 50],
      ["Cost per lead", 111.77, 98.16],
    ]);
    expect(section.footnote).toMatch(/can be lower/);
    expect(section.footnote).not.toMatch(/seconds/);
  });

  it("leaves the section out with a reason when nothing was spent", () => {
    const omitted: string[] = [];
    expect(adsSection({ title: "November 2026", adsSnapshot: ads({ cost_micros: 0, clicks: 0 }), previousAdsSnapshot: null }, omitted)).toBeNull();
    expect(omitted[0]).toMatch(/no spend in November 2026/);
  });
});

describe("website section", () => {
  it("uses plain channel words, with unknown channels as Other", () => {
    expect(channelLabel("AI Assistant")).toBe("AI assistants (such as ChatGPT)");
    expect(channelLabel("Unassigned")).toBe("Other");
    const section = websiteSection(
      {
        title: "November 2026",
        sources: [],
        ga4Snapshot: {
          totals: { users: 1500, sessions: 2000 },
          previous_totals: { users: 1400, sessions: 1900 },
          channel_breakdown: [
            { channel: "Organic Search", users: 800, sessions: 0, engagement_rate: 0 },
            { channel: "Unassigned", users: 30, sessions: 0, engagement_rate: 0 },
            { channel: "Some New Channel", users: 20, sessions: 0, engagement_rate: 0 },
          ],
        } as unknown as Ga4Snapshot,
      },
      [],
    )!;
    expect(section.metrics[0]).toMatchObject({ label: "Visitors", value: 1500, previous: 1400 });
    expect(section.details).toEqual([
      { label: "Found you on Google and other search", value: "800 visitors" },
      { label: "Other", value: "50 visitors" },
    ]);
  });
});

describe("search section", () => {
  it("shows Search Console clicks and impressions against the period before", () => {
    const section = searchSection(
      {
        title: "November 2026",
        sources: [],
        gscSiteTotals: {
          current: { clicks: 120, impressions: 9000, ctrPercent: 1.3, position: 10, startDate: "2026-11-01", endDate: "2026-11-30", source: "daily" },
          previous: { clicks: 100, impressions: 8000, ctrPercent: 1.25, position: 11 },
        },
      },
      [],
    )!;
    expect(section.metrics.map((m) => [m.label, m.value, m.previous])).toEqual([
      ["Clicks from Google search", 120, 100],
      ["Times you showed up in Google search", 9000, 8000],
    ]);
  });

  it("names a stored pull with no totals as a problem", () => {
    const problems: string[] = [];
    searchSection(
      { title: "November 2026", gscSiteTotals: undefined, sources: [{ source: "search_console", label: "Search Console", state: "stored", pulledAt: "x", detail: null }] },
      problems,
    );
    expect(problems).toHaveLength(1);
  });
});

describe("social section", () => {
  const day = (platform: "facebook" | "instagram", date: string, follows: number) =>
    ({ platform, snapshot_date: date, follows, engagement: null, impressions: null, link_clicks: 0 }) as unknown as SocialDailySnapshot;
  const november = monthPeriod(2026, 11);
  // Meta stores each day under the next day's date: November is Nov 2 to Dec 1,
  // and the total at the start of November is stored under Nov 1.
  const days = (from: string, to: string) => {
    const out: string[] = [];
    for (let t = Date.parse(`${from}T00:00:00Z`); t <= Date.parse(`${to}T00:00:00Z`); t += 86_400_000) out.push(new Date(t).toISOString().slice(0, 10));
    return out;
  };

  it("compares Facebook's total at the month's end with its start, and adds up Instagram's new followers", () => {
    const rows = [
      ...days("2026-10-01", "2026-12-01").map((d, i) => day("facebook", d, 800 + i)),
      ...days("2026-10-02", "2026-12-01").map((d) => day("instagram", d, 2)),
    ];
    const problems: string[] = [];
    const section = socialSection(rows, november, "November 2026", problems, [])!;
    const fbStart = 800 + days("2026-10-01", "2026-11-01").length - 1;
    const fbEnd = 800 + days("2026-10-01", "2026-12-01").length - 1;
    expect(section.metrics).toEqual([
      { label: "Facebook followers", value: fbEnd, previous: fbStart, format: "count" },
      { label: "New Instagram followers", value: 60, previous: 62, format: "count" },
    ]);
    expect(problems).toEqual([]);
  });

  it("says when days are missing", () => {
    const problems: string[] = [];
    socialSection(days("2026-11-01", "2026-11-20").map((d) => day("facebook", d, 900)), november, "November 2026", problems, []);
    expect(problems[0]).toMatch(/Facebook has 19 of 30 days stored/);
  });
});

describe("reviews at the period's end", () => {
  const row = (created_at: string, total: number) => ({ created_at, rating: 4.9, user_ratings_total: total });

  it("takes the first refresh after the last day, within three days", () => {
    const rows = [row("2026-11-29T09:12:00Z", 400), row("2026-12-01T09:12:00Z", 405), row("2026-12-02T09:12:00Z", 406)];
    expect(pickPeriodEndCopy(rows, "2026-11-30")?.user_ratings_total).toBe(405);
  });

  it("falls back to the last refresh just before, and to nothing beyond that", () => {
    expect(pickPeriodEndCopy([row("2026-11-29T09:12:00Z", 400)], "2026-11-30")?.user_ratings_total).toBe(400);
    expect(pickPeriodEndCopy([row("2026-10-02T09:12:00Z", 380)], "2026-11-30")).toBeNull();
  });
});

describe("publishing", () => {
  const base = { clientId: 1, clientName: "x", generatedAt: "", sections: [], work: [], omitted: [], incomplete: false } as ClientSnapshot;
  it("refuses while numbers are missing or a read was cut short", () => {
    expect(publishBlocker(base)).toBeNull();
    expect(publishBlocker({ ...base, problems: ["Google Ads for November 2026 isn't stored yet."] })).toMatch(/isn't stored/);
    expect(publishBlocker({ ...base, incomplete: true })).toMatch(/cut short/);
  });
});
