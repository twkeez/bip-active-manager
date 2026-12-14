import { describe, expect, it } from "vitest";
import { MAX_ATTEMPTS, eligibleSources, needsPull } from "./pull";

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
    expect(needsPull({ status: "completed", attempts: 1 })).toBe(false);
    expect(needsPull({ status: "blocked", attempts: 1 })).toBe(false);
    expect(needsPull({ status: "failed", attempts: 1 })).toBe(true);
    expect(needsPull({ status: "partial", attempts: MAX_ATTEMPTS - 1 })).toBe(true);
    expect(needsPull({ status: "partial", attempts: MAX_ATTEMPTS })).toBe(false);
  });
});
