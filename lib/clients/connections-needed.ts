import type { ClientRow } from "@/lib/types/client";
import { isSyncableAdsCustomerId } from "@/lib/ads/customer-id";
import { isPlaceholderKey } from "@/lib/coal-mines/service-coverage";
import { clientGa4Property } from "@/lib/ga4/property-id";
import { isReputationClient } from "@/lib/gbp/reputation-only";
import { isLowContact, isServiceActive, norm } from "@/lib/clients/service-active";

/**
 * Which connections a client needs, and which of those are really connected.
 *
 * Until Dec 2026 the client page counted six fields and treated any text as
 * connected, so a Google Ads ID stored as "N" read "6 of 6 connected" on a
 * client with no ads. Now a connection only counts when:
 *
 * - the client's services need it (Services & Tiers: SEO is "GSC, GA4 & GTM
 *   connected"; PPC is Google Ads; the Business Profile refresh runs for
 *   reputation clients only, lib/gbp/reputation-only.ts; low-contact accounts
 *   have no Basecamp project, lib/clients/service-active.ts, and website-only
 *   clients don't need one), and
 * - the stored value is one the nightly pull can use: the same tests the
 *   syncs apply (a 10-digit Ads ID, a numeric GA4 property). "N", "0", "-",
 *   blanks and notes such as "Needs added" count as missing.
 *
 * Stored values are only read here, never changed.
 */

export type ConnectionKey =
  | "website"
  | "search_console"
  | "ga4"
  | "google_ads"
  | "business_profile"
  | "basecamp";

export type ClientConnection = {
  key: ConnectionKey;
  label: string;
  /** The client's services (or account type) call for this connection. */
  needed: boolean;
  /** A usable value is stored (and, for Search Console, Google has not refused access). */
  connected: boolean;
  /** Why it isn't needed, in a strategist's words; null when it is needed. */
  notNeededReason: string | null;
};

/** Values people type into an ID field to mean "none". */
const NONE_VALUES = new Set([
  "", "n", "no", "none", "0", "false", "na", "n/a", "#n/a", "-", "--", "—", "–", "?", "x", "tbd", "null",
]);

/** True when a stored ID field holds nothing usable: blank, "N", "0", a dash or a note. */
export function isMissingValue(value: string | null | undefined): boolean {
  const text = norm(value);
  if (NONE_VALUES.has(text.toLowerCase())) return true;
  // A long unbroken token is an ID (a Place ID such as "ChIJ…"), even when it
  // happens to end in "na", which the note check would otherwise catch.
  if (/^[A-Za-z0-9_-]{15,}$/.test(text)) return false;
  return isPlaceholderKey(text);
}

type ConnectionClient = Pick<
  ClientRow,
  | "website"
  | "sc_url"
  | "ga4_property_id"
  | "ga4_id"
  | "google_place_id"
  | "ads_customer_id"
  | "basecamp_project_id"
  | "seo"
  | "ppc"
  | "orm"
  | "tier"
> & { is_low_contact?: boolean | null; is_website_only?: boolean | null };

function usableWebsite(value: string | null | undefined) {
  return !isMissingValue(value) && norm(value).includes(".");
}

export function clientConnections(
  client: ConnectionClient,
  { searchConsoleRefused = false }: { searchConsoleRefused?: boolean } = {},
): ClientConnection[] {
  const websiteOnly = Boolean(client.is_website_only);
  const seo = !websiteOnly && isServiceActive(client.seo);
  const ppc = !websiteOnly && isServiceActive(client.ppc);
  const reputation = !websiteOnly && isReputationClient(client.orm);
  const lowContact = isLowContact(client);

  // The Search Console pull reads sc_url and falls back to the website
  // (lib/seo/search-console.ts), so either gives it a property to try.
  const searchConsoleProperty =
    (!isMissingValue(client.sc_url) && norm(client.sc_url) !== "") || usableWebsite(client.website);

  const connections: ClientConnection[] = [
    {
      key: "website",
      label: "Website",
      needed: true,
      connected: usableWebsite(client.website),
      notNeededReason: null,
    },
    {
      key: "search_console",
      label: "Search Console",
      needed: seo,
      connected: searchConsoleProperty && !searchConsoleRefused,
      notNeededReason: seo ? null : "No SEO service",
    },
    {
      key: "ga4",
      label: "GA4",
      needed: seo,
      connected: clientGa4Property(client) !== null,
      notNeededReason: seo ? null : "No SEO service",
    },
    {
      key: "google_ads",
      label: "Google Ads",
      needed: ppc,
      connected: isSyncableAdsCustomerId(client.ads_customer_id),
      notNeededReason: ppc ? null : "No paid ads service",
    },
    {
      key: "business_profile",
      label: "Business Profile",
      needed: reputation,
      connected: !isMissingValue(client.google_place_id),
      notNeededReason: reputation ? null : "Refreshed for reputation clients only",
    },
    {
      key: "basecamp",
      label: "Basecamp",
      // Website-only clients don't need a Basecamp project (Tom, Dec 14, 2026).
      needed: !lowContact && !websiteOnly,
      connected: !isMissingValue(client.basecamp_project_id),
      notNeededReason: lowContact ? "Low-contact account" : websiteOnly ? "Website-only client" : null,
    },
  ];
  return connections;
}

/** "4 of 5 connected", counting only the connections the client needs. */
export function connectionSummary(connections: ClientConnection[]) {
  const needed = connections.filter((connection) => connection.needed);
  const missing = needed.filter((connection) => !connection.connected);
  return { connected: needed.length - missing.length, total: needed.length, missing };
}
