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
