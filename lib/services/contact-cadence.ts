import type { ClientRow } from "@/lib/types/client";
import type { ClientServiceKey } from "@/lib/clients/types";
import { isServiceActive, norm } from "@/lib/clients/service-active";
import { findTierKey } from "@/lib/services/client-plan";
import type { ServiceTierTable } from "@/lib/services/tier-content";

/**
 * How often a client should hear from us, read from the "contacts per month"
 * set on each tier in Services & Tiers (Tom, Dec 14 2026: cadence by tier,
 * kept on that page). A client on several services gets the most frequent of
 * their tiers. Nothing alerts on this yet; it only works the number out.
 */

const TABLE_KEY_BY_SERVICE: Record<ClientServiceKey, string> = {
  seo: "seo",
  ppc: "ppc",
  smm: "social",
  orm: "orm",
  blog: "blog",
};

const SERVICE_LABEL: Record<ClientServiceKey, string> = {
  seo: "SEO",
  ppc: "PPC",
  smm: "Social",
  orm: "Reputation",
  blog: "Blog",
};

const SERVICE_ORDER: ClientServiceKey[] = ["seo", "ppc", "smm", "orm", "blog"];

export type ContactCadence = {
  /** Most frequent contacts a month across the client's tiers; null when none is set. */
  perMonth: number | null;
  /** The tiers that set perMonth, e.g. ["SEO Premium", "PPC Premium Plus"]. */
  from: string[];
  /**
   * Services the client is on whose tier has no setting, or whose value matches
   * no tier on the page, e.g. ["Social Standard"]. Shown rather than guessed.
   */
  unset: string[];
};

export function clientContactCadence(
  client: Pick<ClientRow, ClientServiceKey>,
  tables: ServiceTierTable[],
): ContactCadence {
  let perMonth: number | null = null;
  let from: string[] = [];
  const unset: string[] = [];

  for (const service of SERVICE_ORDER) {
    const rawValue = norm(client[service]);
    if (!isServiceActive(rawValue)) continue;

    const table = tables.find((candidate) => candidate.key === TABLE_KEY_BY_SERVICE[service]);
    // Blog is a post count, not a tier, so its one column covers every value.
    const tier =
      service === "blog"
        ? table?.tiers[0]
        : table
          ? table.tiers.find((candidate) => candidate.key === findTierKey(table, rawValue))
          : undefined;
    const name = service === "blog" ? "Blog" : `${SERVICE_LABEL[service]} ${rawValue}`;
    const value = tier?.contactsPerMonth;

    if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) {
      unset.push(name);
      continue;
    }
    if (perMonth === null || value > perMonth) {
      perMonth = value;
      from = [name];
    } else if (value === perMonth) {
      from.push(name);
    }
  }

  return { perMonth, from, unset };
}
