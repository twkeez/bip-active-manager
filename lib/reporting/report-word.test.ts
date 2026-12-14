import { describe, expect, it } from "vitest";
import { buildClientReportModel } from "@/lib/reporting/build-report";
import { DEFAULT_REPORT_CONFIG } from "@/lib/reporting/report-config-types";
import { renderReportWord } from "@/lib/reporting/report-word";
import type { ClientRow, ReportingKpiCard } from "@/lib/types/client";

const card = (id: string, label: string, value: string, source: ReportingKpiCard["source"]): ReportingKpiCard =>
  ({ id, label, value, source, definition: "", updated_at: null }) as ReportingKpiCard;

// Internal dashboard cards that used to fill the Word "Performance overview".
const internalCards = [
  card("ads-clicks-30d", "Ads clicks", "Not synced", "ads"),
  card("seo-open-issues", "SEO open issues", "1", "seo"),
  card("sitemap-stale-urls", "Stale sitemap URLs", "131", "sitemaps"),
  card("website-avg-engagement-time", "Website Avg Engagement Time", "22s", "ga4"),
  card("meta-ads-reach-30d", "Meta Ads Reach (30d)", "Not synced", "meta_ads"),
];

function render(withSearch: boolean) {
  const report = buildClientReportModel({
    client: { id: 37, account_name: "Test Vet", website: "testvet.com" } as unknown as ClientRow,
    generatedAt: "2026-12-14T12:00:00Z",
    reportingWindowLabel: "November 2026",
    comparisonLabel: "October 2026",
    urgencyScore: 0,
    kpis: internalCards,
    alerts: [],
    freshness: [],
    actions: [],
    keywordRows: [],
    socialDailyRows: [],
    adsSnapshot: null,
    strategistSummary: null,
    gscSiteTotals: withSearch
      ? {
          current: { clicks: 649, impressions: 90656, ctrPercent: 0.7159, position: 10.9, startDate: "2026-11-01", endDate: "2026-11-30", source: "daily" },
          previous: { clicks: 746, impressions: 91480, ctrPercent: 0.8155, position: 11 },
        }
      : null,
  });
  return renderReportWord(report, DEFAULT_REPORT_CONFIG);
}

describe("Word export Performance overview", () => {
  it("shows the Organic Search numbers the screen shows, not internal cards", () => {
    const html = render(true);
    expect(html).toContain("Performance overview");
    expect(html).toContain("649");
    expect(html).toContain("90,656");
    expect(html).toContain("0.72%");
    for (const c of internalCards) expect(html).not.toContain(c.label);
  });

  it("leaves the section out when there are no search numbers", () => {
    const html = render(false);
    expect(html).not.toContain("Performance overview");
    for (const c of internalCards) expect(html).not.toContain(c.label);
  });
});
