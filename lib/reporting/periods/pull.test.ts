import { describe, expect, it } from "vitest";
import { ADS_DATA_VERSION, MAX_ATTEMPTS, eligibleSources, needsPull, needsUpgrade } from "./pull";

const base = { id: 1, account_name: "Test Vet" };

describe("stored report pulls", () => {
  it("reads only the sources a client is set up for", () => {
    expect(eligibleSources({ ...base })).toEqual([]);
    expect(eligibleSources({ ...base, ga4_property_id: "123456789", website: "https://vet.example", ads_customer_id: "123-456-7890" })).toEqual([
      "ga4",
      "search_console",
      "google_ads",
    ]);
    // A measurement ID is not a property ID; a short Ads ID is not syncable.
    expect(eligibleSources({ ...base, ga4_id: "G-ABC123", ads_customer_id: "12345" })).toEqual([]);
    // Website-only clients get no marketing reporting.
    expect(eligibleSources({ ...base, website: "https://vet.example", is_website_only: true })).toEqual([]);
  });

  it("pulls what is missing, retries failures a few times, and leaves refusals to a person", () => {
    expect(needsPull(undefined)).toBe(true);
    expect(needsPull({ status: "completed", attempts: 1, source: "ga4" })).toBe(false);
    expect(needsPull({ status: "blocked", attempts: 1, source: "ga4" })).toBe(false);
    expect(needsPull({ status: "failed", attempts: 1, source: "ga4" })).toBe(true);
    expect(needsPull({ status: "partial", attempts: MAX_ATTEMPTS - 1, source: "search_console" })).toBe(true);
    expect(needsPull({ status: "partial", attempts: MAX_ATTEMPTS, source: "search_console" })).toBe(false);
  });

  it("pulls a complete Google Ads pull once more when it predates the competitor numbers", () => {
    // Stored by step 1 (no version): pulled again to add auction insights.
    expect(needsUpgrade({ status: "completed", attempts: 1, source: "google_ads", version: null })).toBe(true);
    expect(needsPull({ status: "completed", attempts: 1, source: "google_ads", version: null })).toBe(true);
    // Already current, or not Ads, or not complete: no upgrade.
    expect(needsPull({ status: "completed", attempts: 1, source: "google_ads", version: ADS_DATA_VERSION })).toBe(false);
    expect(needsUpgrade({ status: "completed", attempts: 1, source: "ga4", version: null })).toBe(false);
    expect(needsUpgrade({ status: "partial", attempts: 1, source: "google_ads", version: null })).toBe(false);
    // An upgrade that keeps failing stops.
    expect(needsUpgrade({ status: "completed", attempts: MAX_ATTEMPTS * 2, source: "google_ads", version: null })).toBe(false);
  });
});
