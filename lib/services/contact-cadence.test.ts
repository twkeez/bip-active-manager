import { describe, expect, it } from "vitest";
import { clientContactCadence } from "@/lib/services/contact-cadence";
import { SERVICE_TIER_TABLES } from "@/lib/services/tier-content";
import type { ClientServiceKey } from "@/lib/clients/types";

type Services = Pick<Record<ClientServiceKey, string | null>, ClientServiceKey>;

function client(overrides: Partial<Services>): Services {
  return { seo: "N", ppc: "N", smm: "N", blog: "N", orm: "N", ...overrides };
}

describe("clientContactCadence", () => {
  it("gives Foundation tiers one contact a month", () => {
    for (const services of [{ seo: "Foundation" }, { ppc: "Foundation" }, { orm: "Foundation" }]) {
      expect(clientContactCadence(client(services), SERVICE_TIER_TABLES).perMonth).toBe(1);
    }
  });

  it("gives Premium and Premium Plus two a month", () => {
    expect(clientContactCadence(client({ seo: "Premium" }), SERVICE_TIER_TABLES).perMonth).toBe(2);
    expect(clientContactCadence(client({ smm: "Premium Plus" }), SERVICE_TIER_TABLES).perMonth).toBe(2);
    expect(clientContactCadence(client({ orm: "Premium" }), SERVICE_TIER_TABLES).perMonth).toBe(2);
  });

  it("gives Blog one a month whatever the post count", () => {
    for (const blog of ["1", "2", "5"]) {
      expect(clientContactCadence(client({ blog }), SERVICE_TIER_TABLES)).toEqual({
        perMonth: 1,
        from: ["Blog"],
        unset: [],
      });
    }
  });

  it("uses the most frequent tier when a client has several", () => {
    const cadence = clientContactCadence(
      client({ seo: "Foundation", ppc: "Premium Plus", blog: "1" }),
      SERVICE_TIER_TABLES,
    );
    expect(cadence.perMonth).toBe(2);
    expect(cadence.from).toEqual(["PPC Premium Plus"]);
  });

  it("lists every tier that ties for the most frequent", () => {
    const cadence = clientContactCadence(client({ seo: "Premium", orm: "Premium" }), SERVICE_TIER_TABLES);
    expect(cadence.from).toEqual(["SEO Premium", "Reputation Premium"]);
  });

  it("reports a value that matches no tier instead of guessing", () => {
    const cadence = clientContactCadence(client({ smm: "Standard" }), SERVICE_TIER_TABLES);
    expect(cadence).toEqual({ perMonth: null, from: [], unset: ["Social Standard"] });
  });

  it("reports a tier with no setting, as on a page saved before the setting existed", () => {
    const tables = SERVICE_TIER_TABLES.map((table) => ({
      ...table,
      tiers: table.tiers.map((tier) => ({ key: tier.key, label: tier.label })),
    }));
    const cadence = clientContactCadence(client({ seo: "Premium", blog: "1" }), tables);
    expect(cadence).toEqual({ perMonth: null, from: [], unset: ["SEO Premium", "Blog"] });
  });

  it("has nothing to say for a client on no services", () => {
    expect(clientContactCadence(client({}), SERVICE_TIER_TABLES)).toEqual({ perMonth: null, from: [], unset: [] });
  });
});
