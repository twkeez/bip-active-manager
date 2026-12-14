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

  it("pulls an older Google Ads pull once more, complete or partial", () => {
    // Stored by step 1 (no version) or with auction insights (version 2).
    expect(needsUpgrade({ status: "completed", attempts: 1, source: "google_ads", version: null })).toBe(true);
    expect(needsUpgrade({ status: "completed", attempts: 1, source: "google_ads", version: 2 })).toBe(true);
    // Version 3 pulls that came back partial because call details used a date filter Google refuses.
    expect(needsUpgrade({ status: "partial", attempts: 2, source: "google_ads", version: 3 })).toBe(true);
    // The Dec 14 pulls that came back partial only because Google refused auction insights.
    expect(needsUpgrade({ status: "partial", attempts: 1, source: "google_ads", version: null })).toBe(true);
    expect(needsPull({ status: "partial", attempts: MAX_ATTEMPTS, source: "google_ads", version: 2 })).toBe(true);
    // Already current, or not Ads, or refused or failed: no upgrade.
    expect(ADS_DATA_VERSION).toBe(4);
    expect(needsPull({ status: "completed", attempts: 1, source: "google_ads", version: ADS_DATA_VERSION })).toBe(false);
    expect(needsUpgrade({ status: "completed", attempts: 1, source: "ga4", version: null })).toBe(false);
    expect(needsUpgrade({ status: "blocked", attempts: 1, source: "google_ads", version: null })).toBe(false);
    expect(needsUpgrade({ status: "failed", attempts: 1, source: "google_ads", version: null })).toBe(false);
    // A current partial pull gets the usual retries only.
    expect(needsPull({ status: "partial", attempts: MAX_ATTEMPTS, source: "google_ads", version: ADS_DATA_VERSION })).toBe(false);
    // An upgrade that keeps failing stops.
    expect(needsUpgrade({ status: "completed", attempts: MAX_ATTEMPTS * 2, source: "google_ads", version: null })).toBe(false);
    expect(needsUpgrade({ status: "partial", attempts: MAX_ATTEMPTS * 2, source: "google_ads", version: null })).toBe(false);
  });
});
