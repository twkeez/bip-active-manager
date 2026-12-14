import { describe, expect, it } from "vitest";
import { chooseGroup, matchingProperties, readPageFacts, type SiteCheckResult } from "./access-check";

const base: Omit<SiteCheckResult, "group"> = {
  clientId: 1,
  accountName: "Test",
  propertyUrl: "https://www.vet.com/",
  storedError: null,
  searchConsole: [],
  verifiedByLogin: [],
  page: { finalUrl: "https://www.vet.com/", status: 200, error: null, gtmIds: [], gtmNoscriptFirst: null, ga4Ids: [], verificationMetaCount: 0, mentionsBeyondIndigo: false, generator: null },
  dns: { nameservers: [], googleTxtCount: 0, error: null },
  containers: [],
  analytics: { propertyId: null, visible: null, measurementIds: [], matchesPage: null, error: null },
};

describe("readPageFacts", () => {
  it("sees the Tag Manager code first after <body>", () => {
    const html = `<html><head><script>GTM-ABC123</script></head><body class="x">\n<!-- GTM -->\n<noscript><iframe src="https://www.googletagmanager.com/ns.html?id=GTM-ABC123"></iframe></noscript><a>skip</a></body>`;
    const facts = readPageFacts(html);
    expect(facts.gtmIds).toEqual(["GTM-ABC123"]);
    expect(facts.gtmNoscriptFirst).toBe(true);
  });

  it("sees a skip link placed before the Tag Manager code", () => {
    const html = `<body><a class="skip-link" href="#main">Skip</a><noscript><iframe src="https://www.googletagmanager.com/ns.html?id=GTM-ABC123"></iframe></noscript></body>`;
    expect(readPageFacts(html).gtmNoscriptFirst).toBe(false);
  });

  it("reads Analytics IDs, verification tags and Beyond Indigo mentions", () => {
    const html = `<meta name="google-site-verification" content="abc"><script src="gtag/js?id=G-ABCDEF1234"></script><footer>Site by Beyond Indigo</footer>`;
    const facts = readPageFacts(html);
    expect(facts.ga4Ids).toEqual(["G-ABCDEF1234"]);
    expect(facts.verificationMetaCount).toBe(1);
    expect(facts.mentionsBeyondIndigo).toBe(true);
    expect(facts.gtmNoscriptFirst).toBeNull();
  });
});

describe("matchingProperties", () => {
  it("matches the same host with or without www, and a domain property", () => {
    const found = matchingProperties("vet.com", [
      { identity: "oauth", email: null, error: null, sites: [
        { siteUrl: "https://www.vet.com/", permissionLevel: "siteUnverifiedUser" },
        { siteUrl: "sc-domain:vet.com", permissionLevel: "siteOwner" },
        { siteUrl: "https://othervet.com/", permissionLevel: "siteOwner" },
      ] },
    ]);
    expect(found.map((f) => f.siteUrl)).toEqual(["https://www.vet.com/", "sc-domain:vet.com"]);
  });
});

describe("chooseGroup", () => {
  it("puts an owned property under another address first", () => {
    expect(chooseGroup({ ...base, searchConsole: [{ identity: "oauth", siteUrl: "sc-domain:vet.com", permissionLevel: "siteOwner" }] })).toBe("property_mismatch");
  });
  it("does not count an unverified listing as access", () => {
    expect(chooseGroup({ ...base, searchConsole: [{ identity: "oauth", siteUrl: "https://www.vet.com/", permissionLevel: "siteUnverifiedUser" }] })).toBe("practice_must_add");
  });
  it("splits Tag Manager by publish permission and code placement", () => {
    const container = { tagId: "GTM-1", found: true, accountId: "1", containerName: "x", permission: "publish", permissionError: null, error: null };
    expect(chooseGroup({ ...base, containers: [container], page: { ...base.page, gtmNoscriptFirst: true } })).toBe("tag_manager_ready");
    expect(chooseGroup({ ...base, containers: [container], page: { ...base.page, gtmNoscriptFirst: false } })).toBe("tag_manager_placement");
    expect(chooseGroup({ ...base, containers: [{ ...container, permission: "edit" }] })).toBe("tag_manager_no_publish");
  });
  it("falls back to sites we built, then the practice", () => {
    expect(chooseGroup({ ...base, page: { ...base.page, mentionsBeyondIndigo: true } })).toBe("built_by_us");
    expect(chooseGroup({ ...base, page: { ...base.page, status: null } })).toBe("site_unreachable");
  });
});
