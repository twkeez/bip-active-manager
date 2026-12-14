import { describe, expect, it } from "vitest";
import { clientConnections, connectionSummary, isMissingValue } from "./connections-needed";

const base = {
  website: "allcreatures.example.com",
  sc_url: "",
  ga4_property_id: "123456789",
  ga4_id: null as string | null,
  google_place_id: "ChIJabcdefghijklmnop",
  ads_customer_id: "N",
  basecamp_project_id: "12345678",
  seo: "Premium",
  ppc: "N",
  orm: "N",
  tier: null,
  is_low_contact: false,
  is_website_only: false,
};

const byKey = (client: typeof base, options?: { searchConsoleRefused?: boolean }) =>
  Object.fromEntries(clientConnections(client, options).map((c) => [c.key, c]));

describe("isMissingValue", () => {
  it("treats blanks, N, 0, dashes and notes as missing", () => {
    for (const value of [null, "", "  ", "N", "n", "No", "0", "-", "—", "N/A", "TBD", "Needs added", "verify account"]) {
      expect(isMissingValue(value)).toBe(true);
    }
  });
  it("keeps real IDs", () => {
    for (const value of ["123-456-7890", "123456789", "ChIJabcdefghijklmnop", "ChIJabcdefghijklmNA", "https://example.com/", "sc-domain:example.com"]) {
      expect(isMissingValue(value)).toBe(false);
    }
  });
});

describe("clientConnections", () => {
  it("does not count an Ads ID of N, and does not need Ads without paid ads service", () => {
    const c = byKey(base);
    expect(c.google_ads.needed).toBe(false);
    expect(c.google_ads.connected).toBe(false);
    expect(c.google_ads.notNeededReason).toBe("No paid ads service");
  });

  it("needs a 10-digit Ads ID for a paid ads client", () => {
    expect(byKey({ ...base, ppc: "Premium" }).google_ads).toMatchObject({ needed: true, connected: false });
    expect(byKey({ ...base, ppc: "Premium", ads_customer_id: "123-456-7890" }).google_ads).toMatchObject({
      needed: true,
      connected: true,
    });
    expect(byKey({ ...base, ppc: "Premium", ads_customer_id: "Needs added" }).google_ads.connected).toBe(false);
  });

  it("needs Search Console and GA4 for SEO, with the website as the Search Console fallback", () => {
    const c = byKey(base);
    expect(c.search_console).toMatchObject({ needed: true, connected: true });
    expect(c.ga4).toMatchObject({ needed: true, connected: true });
    expect(byKey(base, { searchConsoleRefused: true }).search_console.connected).toBe(false);
    expect(byKey({ ...base, ga4_property_id: "G-ABC123" }).ga4.connected).toBe(false);
    expect(byKey({ ...base, ga4_property_id: "", ga4_id: "properties/987654321" }).ga4.connected).toBe(true);
  });

  it("needs the Business Profile only for reputation clients", () => {
    expect(byKey(base).business_profile).toMatchObject({ needed: false, notNeededReason: "Refreshed for reputation clients only" });
    expect(byKey({ ...base, orm: "Premium", google_place_id: "N" }).business_profile).toMatchObject({
      needed: true,
      connected: false,
    });
  });

  it("does not need Basecamp for a low-contact account", () => {
    expect(byKey({ ...base, is_low_contact: true, basecamp_project_id: "" }).basecamp.needed).toBe(false);
    expect(byKey({ ...base, basecamp_project_id: "0" }).basecamp).toMatchObject({ needed: true, connected: false });
  });

  it("a website-only client needs only the website", () => {
    const needed = clientConnections({ ...base, is_website_only: true, ppc: "Premium", orm: "Premium" })
      .filter((c) => c.needed)
      .map((c) => c.key);
    expect(needed).toEqual(["website"]);
    expect(
      clientConnections({ ...base, is_website_only: true, basecamp_project_id: "" }).find((c) => c.key === "basecamp"),
    ).toMatchObject({ needed: false, notNeededReason: "Website-only client" });
  });

  it("counts only what is needed", () => {
    // SEO only: website, Search Console, GA4, Basecamp.
    expect(connectionSummary(clientConnections(base))).toMatchObject({ connected: 4, total: 4 });
    const noGa4 = connectionSummary(clientConnections({ ...base, ga4_property_id: "N" }));
    expect(noGa4).toMatchObject({ connected: 3, total: 4 });
    expect(noGa4.missing.map((m) => m.label)).toEqual(["GA4"]);
  });
});
