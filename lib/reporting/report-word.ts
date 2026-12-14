import type { ClientReportModel, ReportChannelBlock, ReportPeriodMetric, ReportRecommendationItem } from "@/lib/reporting/types";
import type { ReportConfig } from "@/lib/reporting/report-config-types";
import { buildSocialByPlatform } from "@/lib/reporting/social-metrics";
import { channelColor } from "@/lib/reporting/channel-colors";
import { blogPostTitle } from "@/lib/reporting/search-totals";
import { geographyNote, reportGeography } from "@/lib/reporting/geography";

// Brand palette mirrors lib/site-audit/seo-audit-word.ts so report and audit
// deliverables look consistent. All colors inline-hex (Word can't read CSS vars).
const INDIGO = "#3350a2";
const INDIGO_DEEP = "#23376e";
const PINK = "#ce2084";
const INK = "#374151";
const MUTED = "#6c7488";
const HAIRLINE = "#e0e3ec";
const HEAD_BG = "#f3f5fa";

function esc(value: string | number | null | undefined): string {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function block(title: string, body: string): string {
  if (!body.trim()) return "";
  return `<h2 style="color:${INDIGO_DEEP};font-size:15px;margin:22px 0 6px;">${esc(title)}</h2>${body}`;
}

function paragraph(text: string): string {
  if (!text.trim()) return "";
  return `<p style="font-size:12px;color:${INK};line-height:1.5;margin:0 0 8px;white-space:pre-wrap;">${esc(text)}</p>`;
}

// Renders a data table; returns "" when there are no rows so empty sections drop out.
function table(headers: string[], rows: Array<Array<string | number>>): string {
  if (rows.length === 0) return "";
  const th = headers
    .map((h, i) => `<th style="border:1px solid ${HAIRLINE};background:${HEAD_BG};padding:6px 8px;text-align:${i === 0 ? "left" : "right"};font-size:11px;color:${INDIGO_DEEP};">${esc(h)}</th>`)
    .join("");
  const trs = rows
    .map(
      (r) =>
        `<tr>${r
          .map((c, i) => `<td style="border:1px solid ${HAIRLINE};padding:6px 8px;text-align:${i === 0 ? "left" : "right"};font-size:12px;color:${INK};">${esc(c)}</td>`)
          .join("")}</tr>`,
    )
    .join("");
  return `<table style="border-collapse:collapse;width:100%;margin:0 0 8px;"><tr>${th}</tr>${trs}</table>`;
}

function sectionOn(config: ReportConfig, key: string): boolean {
  const s = config.sections.find((x) => x.key === key);
  return s ? s.visible : true;
}

function fmtNum(v: number): string {
  return Number.isInteger(v) ? v.toLocaleString() : v.toLocaleString(undefined, { maximumFractionDigits: 1 });
}

function fmtMetricValue(m: ReportPeriodMetric): string {
  if (m.current == null) return "—";
  return `${m.valuePrefix ?? ""}${fmtNum(m.current)}${m.valueSuffix ?? ""}`;
}

// As the screen's metric cards show it: up to two decimals (CTR 0.72%).
function fmtScreenValue(m: ReportPeriodMetric): string {
  if (m.current == null) return "—";
  return `${m.valuePrefix ?? ""}${m.current.toLocaleString(undefined, { maximumFractionDigits: 2 })}${m.valueSuffix ?? ""}`;
}

// "No earlier data yet" when the period before was never captured, so a missing
// comparison doesn't read as no change.
function fmtChange(m: ReportPeriodMetric): string {
  return m.previous == null ? "No earlier data yet" : fmtDelta(m.deltaPercent);
}

function fmtDelta(deltaPercent: number | null): string {
  if (deltaPercent == null) return "—";
  return `${deltaPercent >= 0 ? "+" : ""}${deltaPercent.toFixed(1)}%`;
}

function pct(fraction: number): string {
  return `${(fraction * 100).toFixed(1)}%`;
}

// Traffic-mix visual for Word. Word can't render CSS-width bars reliably, so the
// bar is drawn with colored block glyphs (█) scaled to each channel's share of
// total sessions — which converts to docx exactly as authored.
function channelMixHtml(rows: Array<{ channel: string; sessions: number }>): string {
  const sorted = [...rows].sort((a, b) => b.sessions - a.sessions).slice(0, 8);
  const total = sorted.reduce((sum, r) => sum + r.sessions, 0);
  if (total <= 0) return "";
  const trs = sorted
    .map((r, i) => {
      const share = (r.sessions / total) * 100;
      const glyphs = Math.max(1, Math.round(share / 2)); // 50 glyphs == 100%
      const color = channelColor(r.channel, i);
      return `<tr>` +
        `<td style="padding:1px 8px 1px 0;font-size:12px;color:${INK};white-space:nowrap;">${esc(r.channel)}</td>` +
        `<td style="padding:1px 8px;font-size:12px;color:${color};line-height:1;">${"█".repeat(glyphs)}</td>` +
        `<td style="padding:1px 0;font-size:12px;color:${INK};text-align:right;white-space:nowrap;">${share.toFixed(1)}%</td>` +
        `</tr>`;
    })
    .join("");
  return `<table style="border-collapse:collapse;width:100%;margin:0 0 8px;">${trs}</table>`;
}

function pagePath(url: string): string {
  return url.replace(/^https?:\/\/[^/]+/, "") || "/";
}

// GA4 (Website Traffic) — metrics plus the enabled breakdown sub-sections.
function ga4Html(ga4: ReportChannelBlock, config: ReportConfig, clientState: string | null | undefined): string {
  const metrics = ga4.metrics.filter((m) => m.current != null && m.current !== 0);
  let html = table(
    ["Metric", "This period", "Change"],
    metrics.map((m) => [m.label, fmtMetricValue(m), fmtChange(m)]),
  );
  if (ga4.channelBreakdown?.length) {
    html += block(
      "Traffic by channel",
      channelMixHtml(ga4.channelBreakdown) +
        table(["Channel", "Sessions", "Engagement"], ga4.channelBreakdown.map((r) => [r.channel, r.sessions.toLocaleString(), pct(r.engagementRate)])),
    );
  }
  if (ga4.topPages?.length) {
    html += block(
      "Top pages",
      table(["Page", "Sessions", "Engagement"], ga4.topPages.slice(0, 10).map((r) => [pagePath(r.pagePath), r.sessions.toLocaleString(), pct(r.engagementRate)])),
    );
  }
  if (sectionOn(config, "ga4_source_medium") && ga4.sourceMediumBreakdown?.length) {
    html += block(
      "Source / medium",
      table(["Source / medium", "Sessions", "Conversions"], ga4.sourceMediumBreakdown.slice(0, 12).map((r) => [r.source_medium || "(not set)", r.sessions.toLocaleString(), Math.round(r.conversions).toLocaleString()])),
    );
  }
  if (sectionOn(config, "ga4_landing") && ga4.landingPages?.length) {
    html += block(
      "Landing pages",
      table(["Landing page", "Sessions", "Engagement"], ga4.landingPages.slice(0, 12).map((r) => [pagePath(r.landing_page), r.sessions.toLocaleString(), pct(r.engagement_rate)])),
    );
  }
  if (sectionOn(config, "ga4_conversions") && ga4.conversionsByEvent?.length) {
    html += block(
      "Conversions by event",
      table(["Event", "Conversions"], ga4.conversionsByEvent.slice(0, 12).map((r) => [r.event_name, Math.round(r.conversions).toLocaleString()])),
    );
  }
  const geography = reportGeography(ga4.geoBreakdown ?? [], clientState);
  if (sectionOn(config, "ga4_geography") && geography.rows.length > 0) {
    const note = geographyNote(geography);
    html += block(
      "Geography",
      table(["Location", "Sessions", "Users"], geography.rows.slice(0, 12).map((r) => [r.location, r.sessions.toLocaleString(), r.users.toLocaleString()])) +
        (note ? `<p style="font-size:11px;color:${MUTED};margin:0 0 6px;">${esc(note)}</p>` : ""),
    );
  }
  if (sectionOn(config, "ga4_device") && ga4.deviceBreakdown?.length) {
    html += block(
      "Device",
      table(["Device", "Sessions", "Engagement"], ga4.deviceBreakdown.map((r) => [r.device || "(unknown)", r.sessions.toLocaleString(), pct(r.engagement_rate)])),
    );
  }
  if (sectionOn(config, "ga4_new_vs_returning") && ga4.newVsReturning?.length) {
    html += block(
      "New vs returning",
      table(["Cohort", "Sessions", "Users"], ga4.newVsReturning.map((r) => [r.cohort, r.sessions.toLocaleString(), r.users.toLocaleString()])),
    );
  }
  return html;
}

// The summary line is given totals (whole site, or every blog page) rather than
// adding up the rows listed, which are only the top 10.
function topPagesTable(
  pages: ClientReportModel["gscTopPages"],
  totals: { clicks: number; impressions: number; position?: number | null; pagesOnPageOne?: number } | null,
  pageLabel: (url: string) => string = pagePath,
): string {
  if (pages.length === 0) return "";
  const parts = totals
    ? [
        `${totals.clicks.toLocaleString()} clicks`,
        `${totals.impressions.toLocaleString()} impressions`,
        totals.position != null ? `avg position ${totals.position.toFixed(1)}` : null,
        totals.pagesOnPageOne != null ? `${totals.pagesOnPageOne} on page 1` : null,
      ].filter(Boolean)
    : [];
  const summary = parts.length
    ? `<p style="font-size:12px;color:${MUTED};margin:0 0 6px;">${esc(parts.join(" · "))}</p>`
    : "";
  return summary + table(
    ["Page", "Clicks", "Impressions", "Position"],
    pages.map((p) => [pageLabel(p.page_url), p.clicks.toLocaleString(), p.impressions.toLocaleString(), p.position.toFixed(1)]),
  );
}

function socialHtml(report: ClientReportModel): string {
  if (report.socialPeriod) {
    // The report period, with no reach (Dec 14 2026): matches the preview.
    return report.socialPeriod.platforms
      .map((p) => {
        const rows: Array<[string, string]> = [
          ["Engagements", p.engagement != null ? p.engagement.toLocaleString() : "Not available"],
        ];
        if (p.impressions != null) rows.push(["Impressions", p.impressions.toLocaleString()]);
        if (p.linkClicks > 0) rows.push(["Link clicks", p.linkClicks.toLocaleString()]);
        rows.push(["New followers", p.newFollowers != null ? p.newFollowers.toLocaleString() : "Not available"]);
        const title = p.platform === "facebook" ? "Facebook" : "Instagram";
        return `<h3 style="color:${INDIGO_DEEP};font-size:13px;margin:12px 0 4px;">${title}</h3>` + table(["Metric", "Value"], rows);
      })
      .join("");
  }
  const platforms = buildSocialByPlatform(report.socialDailyRows, report.socialPeriodReach);
  if (platforms.length === 0) return "";
  return platforms
    .map((p) => {
      const rows: Array<[string, string]> = [];
      rows.push(["Reach", p.reach != null ? p.reach.toLocaleString() : p.platform === "facebook" ? "Not available" : "—"]);
      if (p.engagement > 0) rows.push(["Engagements", p.engagement.toLocaleString()]);
      if (p.impressions != null && p.impressions > 0) rows.push(["Impressions", p.impressions.toLocaleString()]);
      if (p.linkClicks > 0) rows.push(["Link clicks", p.linkClicks.toLocaleString()]);
      rows.push(["New followers", p.newFollowers.toLocaleString()]);
      const title = p.platform === "facebook" ? "Facebook" : "Instagram";
      return `<h3 style="color:${INDIGO_DEEP};font-size:13px;margin:12px 0 4px;">${title}</h3>` + table(["Metric", "Value"], rows);
    })
    .join("");
}

/**
 * The Word export. `approved` is the month's strategist-approved summary and
 * next steps (lib/reporting/month-summary.ts clientSummary), or null: only
 * approved text goes in, never a draft or anything machine-written unreviewed.
 */
export function renderReportWord(
  report: ClientReportModel,
  config: ReportConfig,
  approved: { summary: string; recommendations: ReportRecommendationItem[] } | null = null,
): string {
  const client = report.client;
  const generated = new Date(report.generatedAt).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" });

  // Only the strategist's approved summary. An "Overall performance up X%"
  // line used to open it: an average of last week's social changes and the
  // keyword clicks' change, which matched nothing else in the report and
  // wasn't in the PDF (removed Dec 14 2026, reports step 2).
  const execBody = paragraph(approved?.summary ?? "");

  // The same Organic Search numbers the screen and PDF show under Performance
  // overview. It used to list every internal dashboard card (SEO issue counts,
  // sitemap counts, Meta Ads, average engagement time, "Not synced" Ads cards
  // for clients without Ads), which the client report doesn't show (Dec 14 2026).
  const gscOverview = report.gscSiteTotals
    ? report.channels.searchConsole.metrics.filter((m) => m.current != null && !Number.isNaN(m.current))
    : [];
  const kpiBody = gscOverview.length
    ? table(["Metric", "This period", "Change"], gscOverview.map((m) => [m.label, fmtScreenValue(m), fmtChange(m)]))
    : "";

  const ga4 = report.channels.ga4;
  const ads = report.channels.ads;
  const windowsLine = [
    report.dataWindows.search ? `Search: ${report.dataWindows.search}` : null,
    report.dataWindows.ads ? `Ads: ${report.dataWindows.ads}` : null,
    report.dataWindows.ga4 ? `Website: ${report.dataWindows.ga4}` : null,
  ].filter(Boolean).join(" · ");
  const keywords = report.channels.keywords;

  const adsMetrics = ads.metrics.filter((m) => m.current != null && m.current !== 0);
  const adsBody = table(["Metric", "This period", "Change"], adsMetrics.map((m) => [m.label, fmtMetricValue(m), fmtChange(m)]));

  const metaAds = report.channels.metaAds;
  const metaAdsMetrics = metaAds.metrics.filter((m) => m.current != null && m.current !== 0);
  const metaAdsCampaigns = metaAds.campaigns ?? [];
  const metaAdsBody =
    table(["Metric", "This period", "Change"], metaAdsMetrics.map((m) => [m.label, fmtMetricValue(m), fmtChange(m)])) +
    (metaAdsCampaigns.length
      ? table(
          ["Campaign", "Spend", "Reach", "Clicks", "Results"],
          metaAdsCampaigns.map((c) => [
            c.name,
            `$${c.spend.toFixed(2)}`,
            Math.round(c.reach).toLocaleString(),
            Math.round(c.clicks).toLocaleString(),
            c.results == null ? "—" : Math.round(c.results).toLocaleString(),
          ]),
        )
      : "");

  const keywordBody = table(
    ["Keyword", "Position", "Change", `Clicks (${report.reportingWindowLabel})`],
    keywords.rows.map((r) => [
      r.keyword,
      r.currentPosition != null ? r.currentPosition.toFixed(1) : "—",
      r.positionDelta != null ? `${r.positionDelta <= 0 ? "" : "+"}${r.positionDelta.toFixed(1)}` : "—",
      r.currentClicks == null ? "—" : r.currentClicks.toLocaleString(),
    ]),
  );

  const organicBody = report.organicRanks.length
    ? table(
        ["Keyword", "Organic position", "Change"],
        report.organicRanks.map((r) => [
          r.keyword,
          r.position == null ? "Not in top 100" : `#${r.position}`,
          r.delta == null || r.delta === 0 ? "—" : `${r.delta > 0 ? "▲" : "▼"}${Math.abs(r.delta)}`,
        ]),
      )
    : "";

  const gbp = report.gbpSnapshot;
  const gbpBody = gbp
    ? table(
        ["Metric", "Value"],
        [
          ["Rating", gbp.rating != null ? `${gbp.rating.toFixed(1)} ★` : "—"],
          ["Reviews", (gbp.user_ratings_total ?? 0).toLocaleString()],
        ],
      )
    : "";

  const recBody = approved?.recommendations.length
    ? `<ul style="font-size:12px;color:${INK};line-height:1.5;margin:0 0 8px;padding-left:18px;">${approved.recommendations
        .map((r) => `<li>${esc(r.text)}</li>`)
        .join("")}</ul>`
    : "";

  const body = `
    <div style="font-family:'Segoe UI',Arial,sans-serif;color:${INK};max-width:760px;">
      <p style="color:${PINK};font-size:12px;font-weight:700;letter-spacing:1px;margin:0;text-transform:uppercase;">Beyond Indigo Pets</p>
      <h1 style="color:${INDIGO};font-size:24px;margin:2px 0 2px;">Marketing Report</h1>
      <p style="color:${MUTED};font-size:12px;margin:0 0 ${windowsLine ? 2 : 14}px;">${esc(report.reportingWindowLabel)} · generated ${esc(generated)}</p>
      ${windowsLine ? `<p style="color:${MUTED};font-size:11px;margin:0 0 14px;">${esc(windowsLine)}</p>` : ""}
      <table style="margin-bottom:10px;">
        <tr><td style="font-size:12px;color:${MUTED};padding:2px 12px 2px 0;">Client</td><td style="font-size:12px;color:${INK};font-weight:600;">${esc(client.account_name)}</td></tr>
        ${client.contact_name ? `<tr><td style="font-size:12px;color:${MUTED};padding:2px 12px 2px 0;">Prepared for</td><td style="font-size:12px;color:${INK};">${esc(client.contact_name)}</td></tr>` : ""}
        ${client.website ? `<tr><td style="font-size:12px;color:${MUTED};padding:2px 12px 2px 0;">Website</td><td style="font-size:12px;color:${INK};">${esc(client.website)}</td></tr>` : ""}
      </table>

      ${block("Executive summary", execBody)}
      ${sectionOn(config, "kpis") && kpiBody ? block("Performance overview", kpiBody) : ""}
      ${block("Website traffic (GA4)", ga4Html(ga4, config, client.state))}
      ${sectionOn(config, "gsc_top_pages") ? block("Search traffic", topPagesTable(report.gscTopPages, report.gscSiteTotals)) : ""}
      ${sectionOn(config, "blog") ? block("Blog performance", topPagesTable(report.gscTopBlogPages.slice(0, 10), report.gscBlogTotals, blogPostTitle)) : ""}
      ${sectionOn(config, "keywords") ? block("Keyword rankings", keywordBody) : ""}
      ${sectionOn(config, "keywords") ? block("Organic search rankings", organicBody) : ""}
      ${block("Google Ads", adsBody)}
      ${block("Facebook/Instagram Ads", metaAdsBody)}
      ${sectionOn(config, "gbp") ? block("Google Business Profile", gbpBody) : ""}
      ${sectionOn(config, "social") ? block("Social media", socialHtml(report)) : ""}
      ${block("Next steps", recBody)}
    </div>`;

  return `<!DOCTYPE html>
<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word" xmlns="http://www.w3.org/TR/REC-html40">
<head>
  <meta charset="utf-8">
  <title>Marketing Report - ${esc(client.account_name)}</title>
  <!--[if gte mso 9]><xml><w:WordDocument><w:View>Print</w:View></w:WordDocument></xml><![endif]-->
</head>
<body>${body}</body>
</html>`;
}

export function reportWordFilename(report: ClientReportModel): string {
  const slug = (report.client.account_name || "client").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "client";
  const date = new Date(report.generatedAt).toISOString().slice(0, 10);
  return `${slug}-marketing-report-${date}.doc`;
}
