import { describe, expect, it } from "vitest";
import {
  DEFAULT_REPORT_CONFIG,
  METRIC_LABELS,
  REMOVED_METRICS,
  mergeReportConfig,
  type ReportConfig,
} from "./report-config-types";

const IS_KEYS = REMOVED_METRICS.google_ads;

function adsMetrics(config: ReportConfig): Record<string, boolean> {
  const kpis = config.sections.find((s) => s.key === "kpis");
  if (!kpis || kpis.key !== "kpis") throw new Error("no kpis section");
  const ads = kpis.subsections.find((s) => s.key === "google_ads");
  if (!ads) throw new Error("no google_ads subsection");
  return ads.metrics;
}

describe("impression share is off the client report", () => {
  it("has no impression share toggle or label by default", () => {
    const metrics = adsMetrics(DEFAULT_REPORT_CONFIG);
    for (const key of IS_KEYS) {
      expect(metrics).not.toHaveProperty(key);
      expect(METRIC_LABELS.google_ads).not.toHaveProperty(key);
    }
  });

  it("drops impression share a strategist had switched on in a saved config", () => {
    const saved = structuredClone(DEFAULT_REPORT_CONFIG) as ReportConfig;
    const metrics = adsMetrics(saved);
    for (const key of IS_KEYS) metrics[key] = true;
    metrics.ctr = false;

    const merged = adsMetrics(mergeReportConfig(saved));
    for (const key of IS_KEYS) expect(merged).not.toHaveProperty(key);
    expect(merged.ctr).toBe(false);
    expect(merged.ad_clicks).toBe(true);
  });
});

describe("average engagement time is off the client report", () => {
  function ga4Metrics(config: ReportConfig): Record<string, boolean> {
    const kpis = config.sections.find((s) => s.key === "kpis");
    if (!kpis || kpis.key !== "kpis") throw new Error("no kpis section");
    const ga4 = kpis.subsections.find((s) => s.key === "ga4");
    if (!ga4) throw new Error("no ga4 subsection");
    return ga4.metrics;
  }

  it("has no toggle or label by default", () => {
    expect(ga4Metrics(DEFAULT_REPORT_CONFIG)).not.toHaveProperty("avg_engagement_time");
    expect(METRIC_LABELS.ga4).not.toHaveProperty("avg_engagement_time");
  });

  it("drops it from a saved config that had it on", () => {
    const saved = structuredClone(DEFAULT_REPORT_CONFIG) as ReportConfig;
    ga4Metrics(saved).avg_engagement_time = true;
    const merged = ga4Metrics(mergeReportConfig(saved));
    expect(merged).not.toHaveProperty("avg_engagement_time");
    expect(merged.sessions).toBe(true);
  });
});

describe("website conversion rate is off the client report", () => {
  it("has no GA4 toggle or label, and a saved one is dropped", () => {
    const kpis = (c: ReportConfig) => {
      const k = c.sections.find((s) => s.key === "kpis");
      if (!k || k.key !== "kpis") throw new Error("no kpis section");
      return k;
    };
    const ga4Of = (c: ReportConfig) => kpis(c).subsections.find((s) => s.key === "ga4")!.metrics;
    expect(ga4Of(DEFAULT_REPORT_CONFIG)).not.toHaveProperty("conversion_rate");
    expect(METRIC_LABELS.ga4).not.toHaveProperty("conversion_rate");
    const saved = structuredClone(DEFAULT_REPORT_CONFIG) as ReportConfig;
    ga4Of(saved).conversion_rate = true;
    expect(ga4Of(mergeReportConfig(saved))).not.toHaveProperty("conversion_rate");
  });

  it("keeps the Google Ads conversion rate toggle and label", () => {
    expect(adsMetrics(DEFAULT_REPORT_CONFIG)).toHaveProperty("conversion_rate");
    expect(METRIC_LABELS.google_ads).toHaveProperty("conversion_rate");
  });
});
