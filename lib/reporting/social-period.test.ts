import { describe, expect, it } from "vitest";
import { buildReportingKpis } from "@/lib/reporting/build-report";
import {
  buildSocialForPeriod,
  pacificDate,
  socialPeriodTotals,
  storedSocialDatesForPeriod,
} from "@/lib/reporting/social-metrics";
import type { SocialDailySnapshot } from "@/lib/types/client";

// The client report's social section covers its own month or quarter (Tom,
// Dec 14 2026: "Change it"). Meta stores each day under the next day's date
// (end_time), so November is stored under Nov 2 to Dec 1.

let nextId = 1;
function row(
  platform: "facebook" | "instagram",
  date: string,
  values: Partial<Pick<SocialDailySnapshot, "engagement" | "link_clicks" | "impressions" | "follows" | "reach">>,
): SocialDailySnapshot {
  return {
    id: nextId++,
    client_id: 1,
    connection_id: 1,
    platform,
    snapshot_date: date,
    reach: values.reach ?? null,
    impressions: values.impressions ?? null,
    engagement: values.engagement ?? null,
    profile_visits: null,
    follows: values.follows ?? null,
    link_clicks: values.link_clicks ?? null,
    created_at: "2026-12-02T07:40:00Z",
  };
}

function datesBetween(first: string, last: string): string[] {
  const out: string[] = [];
  for (let t = Date.parse(`${first}T00:00:00Z`); t <= Date.parse(`${last}T00:00:00Z`); t += 86_400_000) {
    out.push(new Date(t).toISOString().slice(0, 10));
  }
  return out;
}

const NOV = { start: "2026-11-01", end: "2026-11-30" };

describe("storedSocialDatesForPeriod", () => {
  it("reads November from the dates Meta stamps it with: Nov 2 to Dec 1", () => {
    expect(storedSocialDatesForPeriod(NOV)).toEqual({ baseline: "2026-11-01", first: "2026-11-02", last: "2026-12-01" });
  });
  it("crosses a year for a quarter ending in December", () => {
    expect(storedSocialDatesForPeriod({ start: "2026-10-01", end: "2026-12-31" })).toEqual({
      baseline: "2026-10-01",
      first: "2026-10-02",
      last: "2027-01-01",
    });
  });
});

describe("buildSocialForPeriod", () => {
  // Facebook: follows is the follower total at the end of each day. The total
  // at the end of Oct 31 is stored under Nov 1 (1,000); at the end of Nov 30
  // under Dec 1 (1,030). Each November day: 10 engagement, 2 link clicks, 100
  // impressions. Rows outside the period (Oct 31, Nov 1, Dec 2) must not count.
  const fb = [
    row("facebook", "2026-10-31", { engagement: 999, follows: 990, impressions: 999 }),
    row("facebook", "2026-11-01", { engagement: 999, follows: 1000, impressions: 999 }),
    ...datesBetween("2026-11-02", "2026-12-01").map((d, i) =>
      row("facebook", d, { engagement: 10, link_clicks: 2, impressions: 100, follows: 1001 + i }),
    ),
    row("facebook", "2026-12-02", { engagement: 999, follows: 2000, impressions: 999 }),
  ];
  // Instagram: follows is new followers that day (3 a day); reach is stored but
  // must not appear.
  const ig = [
    row("instagram", "2026-11-01", { engagement: 999, follows: 999, reach: 999 }),
    ...datesBetween("2026-11-02", "2026-12-01").map((d) =>
      row("instagram", d, { engagement: 5, link_clicks: 1, impressions: 50, follows: 3, reach: 400 }),
    ),
    row("instagram", "2026-12-02", { engagement: 999, follows: 999 }),
  ];

  it("adds up only the period's own days, per platform", () => {
    const summary = buildSocialForPeriod([...fb, ...ig], NOV);
    expect(summary.platforms).toEqual([
      { platform: "facebook", engagement: 300, linkClicks: 60, impressions: 3000, newFollowers: 30, daysStored: 30, daysInPeriod: 30 },
      { platform: "instagram", engagement: 150, linkClicks: 30, impressions: 1500, newFollowers: 90, daysStored: 30, daysInPeriod: 30 },
    ]);
  });

  it("has no reach at all", () => {
    const summary = buildSocialForPeriod([...fb, ...ig], NOV);
    for (const p of summary.platforms) expect(p).not.toHaveProperty("reach");
  });

  it("totals across platforms for the overview cards", () => {
    expect(socialPeriodTotals(buildSocialForPeriod([...fb, ...ig], NOV))).toEqual({
      engagement: { value: 450, missing: [] },
      linkClicks: { value: 90, missing: [] },
      impressions: { value: 4500, missing: [] },
      newFollowers: { value: 120, missing: [] },
    });
  });

  it("counts missing days instead of hiding them", () => {
    const short = fb.filter((r) => r.snapshot_date !== "2026-11-15" && r.snapshot_date !== "2026-11-16");
    const p = buildSocialForPeriod(short, NOV).platforms[0];
    expect(p.daysStored).toBe(28);
    expect(p.daysInPeriod).toBe(30);
  });

  it("leaves Facebook new followers unknown without the starting total", () => {
    const noBaseline = fb.filter((r) => r.snapshot_date !== "2026-11-01");
    const summary = buildSocialForPeriod([...noBaseline, ...ig], NOV);
    expect(summary.platforms[0].newFollowers).toBeNull();
    // The total is Instagram only, and says Facebook is missing.
    expect(socialPeriodTotals(summary).newFollowers).toEqual({ value: 90, missing: ["facebook"] });
  });

  it("leaves out a platform with no stored days in the period", () => {
    expect(buildSocialForPeriod(fb, NOV).platforms.map((p) => p.platform)).toEqual(["facebook"]);
    expect(buildSocialForPeriod([], NOV).platforms).toEqual([]);
  });
});

describe("engagement with nothing stored", () => {
  it("is unknown, not 0, and the total names the platform it lacks", () => {
    const summary = buildSocialForPeriod(
      [
        row("facebook", "2026-11-02", { engagement: 37 }),
        row("instagram", "2026-11-02", { follows: 2 }),
      ],
      NOV,
    );
    expect(summary.platforms.find((p) => p.platform === "instagram")?.engagement).toBeNull();
    expect(socialPeriodTotals(summary).engagement).toEqual({ value: 37, missing: ["instagram"] });
  });
});

describe("pacificDate", () => {
  it("puts a post in the Pacific day Meta counts it in", () => {
    // 2026-12-01 05:00 UTC is Nov 30, 9 PM Pacific.
    expect(pacificDate("2026-12-01T05:00:00Z")).toBe("2026-11-30");
    expect(pacificDate("2026-12-01T09:00:00Z")).toBe("2026-12-01");
  });
});

describe("social cards with a report period", () => {
  const summary = buildSocialForPeriod(
    [
      row("facebook", "2026-11-01", { follows: 500 }),
      ...datesBetween("2026-11-02", "2026-12-01").map((d, i) =>
        row("facebook", d, { engagement: 4, link_clicks: 1, impressions: 20, follows: 501 + i }),
      ),
    ],
    NOV,
  );
  const cards = buildReportingKpis({
    adsSnapshot: null,
    gscPageMetrics: [],
    gscSignals: [],
    gscSnapshotUpdatedAt: null,
    // Rolling rows that must NOT be used when a period is given.
    socialDailyRows: [row("facebook", new Date().toISOString().slice(0, 10), { engagement: 7777 })],
    socialPeriod: summary,
    socialPostCount: 12,
    socialConnected: true,
    crawlIssueCount: 0,
    technicalFindingCount: 0,
    sitemapSnapshot: null,
    gbpSnapshot: null,
    gbpReviews: [],
    lighthouseFetchedAt: null,
    crawlUpdatedAt: null,
    periodLabel: "November 2026",
  });
  const card = (id: string) => cards.find((c) => c.id === id)!;

  it("shows the period's numbers with no (30d) label", () => {
    expect(card("social-engagement")).toMatchObject({ label: "Social engagement", value: "120" });
    expect(card("social-link-clicks-30d")).toMatchObject({ label: "Social Link Clicks", value: "30" });
    expect(card("social-impressions-30d")).toMatchObject({ label: "Social Impressions", value: "600" });
    expect(card("social-follows-30d")).toMatchObject({ label: "Social Follows", value: "30" });
    expect(card("social-posts-tracked")).toMatchObject({ label: "Social Posts", value: "12" });
  });

  it("says when a total is one platform only", () => {
    const partial = buildReportingKpis({
      adsSnapshot: null,
      gscPageMetrics: [],
      gscSignals: [],
      gscSnapshotUpdatedAt: null,
      socialDailyRows: [],
      socialPeriod: buildSocialForPeriod(
        [row("facebook", "2026-11-02", { engagement: 37 }), row("instagram", "2026-11-02", { follows: 2 })],
        NOV,
      ),
      socialPostCount: 0,
      socialConnected: true,
      crawlIssueCount: 0,
      technicalFindingCount: 0,
      sitemapSnapshot: null,
      gbpSnapshot: null,
      gbpReviews: [],
      lighthouseFetchedAt: null,
      crawlUpdatedAt: null,
      periodLabel: "November 2026",
    }).find((c) => c.id === "social-engagement")!;
    expect(partial.value).toBe("37");
    expect(partial.definition).toBe(
      "Facebook and Instagram engagement added up for November 2026. Instagram has none stored, so this is Facebook only.",
    );
  });

  it("says the period in each social definition", () => {
    for (const id of ["social-engagement", "social-link-clicks-30d", "social-impressions-30d", "social-follows-30d", "social-posts-tracked"]) {
      expect(card(id).definition).toMatch(/for November 2026\.$/);
      expect(card(id).definition).not.toMatch(/30 days/);
    }
  });
});
