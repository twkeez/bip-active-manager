import type { SupabaseClient } from "@supabase/supabase-js";
import { refreshGoogleAccessToken } from "@/lib/google/oauth";
import { getAccessTokenFor, listAccessibleSites, parseUrlHost, type GscIdentity } from "@/lib/seo/search-console";

/**
 * A read-only look at why Search Console refuses a client's site, and what
 * could fix it. Tom asked for it Dec 14 2026 ("Plan the check", then "Yes to
 * both"). Nothing here changes or verifies anything: every Google call is a
 * read (sites.list, webResource.list, containers:lookup, user_permissions
 * list, dataStreams list), the site itself is read like any visitor, and DNS
 * is read from Google's public resolver. Access tokens are refreshed in
 * memory only, never saved.
 */

export type SiteToCheck = {
  clientId: number;
  accountName: string;
  propertyUrl: string;
  website: string;
  ga4PropertyId: string | null;
  storedError: string | null;
};

export type FixGroup =
  | "property_mismatch"
  | "verified_not_added"
  | "tag_manager_ready"
  | "tag_manager_placement"
  | "tag_manager_no_publish"
  | "analytics_visible"
  | "built_by_us"
  | "practice_must_add"
  | "site_unreachable";

export const FIX_GROUP_LABELS: Record<FixGroup, string> = {
  property_mismatch: "Search Console already gives access to this site under another address; the app has the wrong one",
  verified_not_added: "The verification login already owns the site; it only needs adding to Search Console",
  tag_manager_ready: "Verifiable through Tag Manager: the login can publish the site's container and the code is placed right",
  tag_manager_placement: "The login can publish the site's container, but the Tag Manager code is not first after <body>",
  tag_manager_no_publish: "The login can see the site's container but can't publish it",
  analytics_visible: "The Analytics login can see the site's property (edit access not confirmable read-only)",
  built_by_us: "The site's code mentions Beyond Indigo, so a verification tag could likely be added by us",
  practice_must_add: "No route found: the practice would need to add us in Search Console",
  site_unreachable: "The site's home page could not be read",
};

type IdentityListing = { identity: string; email: string | null; sites: Array<{ siteUrl: string; permissionLevel: string }> | null; error: string | null };

type PageFacts = {
  finalUrl: string | null;
  status: number | null;
  error: string | null;
  gtmIds: string[];
  gtmNoscriptFirst: boolean | null;
  ga4Ids: string[];
  verificationMetaCount: number;
  mentionsBeyondIndigo: boolean;
  generator: string | null;
};

type DnsFacts = { nameservers: string[]; googleTxtCount: number; error: string | null };

type ContainerFacts = {
  tagId: string;
  found: boolean;
  accountId: string | null;
  containerName: string | null;
  /** read | edit | approve | publish, or null when the permission list couldn't be read. */
  permission: string | null;
  permissionError: string | null;
  error: string | null;
};

export type SiteCheckResult = {
  clientId: number;
  accountName: string;
  propertyUrl: string;
  storedError: string | null;
  group: FixGroup;
  searchConsole: Array<{ identity: string; siteUrl: string; permissionLevel: string }>;
  verifiedByLogin: string[];
  page: PageFacts;
  dns: DnsFacts;
  containers: ContainerFacts[];
  analytics: { propertyId: string | null; visible: boolean | null; measurementIds: string[]; matchesPage: boolean | null; error: string | null };
};

const UA = "Mozilla/5.0 (compatible; BIPControl-AccessCheck/1.0)";

function hostOf(value: string) {
  return parseUrlHost(value)?.hostNoWww ?? (value.startsWith("sc-domain:") ? value.slice(10).toLowerCase() : null);
}

/** Search Console entries (from either identity) that cover this site's host. */
export function matchingProperties(host: string, listings: IdentityListing[]) {
  const out: Array<{ identity: string; siteUrl: string; permissionLevel: string }> = [];
  for (const listing of listings) {
    for (const site of listing.sites ?? []) {
      const siteHost = hostOf(site.siteUrl);
      if (!siteHost) continue;
      const covers = site.siteUrl.startsWith("sc-domain:") ? host === siteHost || host.endsWith(`.${siteHost}`) : siteHost === host;
      if (covers) out.push({ identity: listing.identity, siteUrl: site.siteUrl, permissionLevel: site.permissionLevel });
    }
  }
  return out;
}

/**
 * Whether the GTM <noscript> iframe is the first thing after <body>, which is
 * what Search Console's Tag Manager method checks.
 */
export function readPageFacts(html: string): Omit<PageFacts, "finalUrl" | "status" | "error"> {
  const gtmIds = [...new Set([...html.matchAll(/GTM-[A-Z0-9]{4,10}/g)].map((m) => m[0]))];
  const ga4Ids = [...new Set([...html.matchAll(/\bG-[A-Z0-9]{6,12}\b/g)].map((m) => m[0]))];
  const verificationMetaCount = [...html.matchAll(/<meta[^>]+name=["']google-site-verification["']/gi)].length;
  const mentionsBeyondIndigo = /beyond\s*indigo/i.test(html);
  const generator = html.match(/<meta[^>]+name=["']generator["'][^>]*content=["']([^"']+)["']/i)?.[1] ?? null;
  let gtmNoscriptFirst: boolean | null = null;
  if (gtmIds.length) {
    const body = html.match(/<body\b[^>]*>/i);
    if (body && body.index != null) {
      const after = html.slice(body.index + body[0].length).replace(/^(\s|<!--[\s\S]*?-->)*/, "");
      gtmNoscriptFirst = /^<noscript>\s*<iframe[^>]+googletagmanager\.com\/ns\.html/i.test(after);
    } else {
      gtmNoscriptFirst = false;
    }
  }
  return { gtmIds, gtmNoscriptFirst, ga4Ids, verificationMetaCount, mentionsBeyondIndigo, generator };
}

async function fetchPage(url: string): Promise<PageFacts> {
  const empty = { gtmIds: [], gtmNoscriptFirst: null, ga4Ids: [], verificationMetaCount: 0, mentionsBeyondIndigo: false, generator: null };
  try {
    const target = url.includes("://") ? url : `https://${url}`;
    const response = await fetch(target, { headers: { "User-Agent": UA }, redirect: "follow", cache: "no-store", signal: AbortSignal.timeout(15000) });
    const html = (await response.text()).slice(0, 2_000_000);
    return { finalUrl: response.url, status: response.status, error: response.ok ? null : `HTTP ${response.status}`, ...readPageFacts(html) };
  } catch (error) {
    return { finalUrl: null, status: null, error: error instanceof Error ? error.message : "fetch failed", ...empty };
  }
}

async function readDns(host: string): Promise<DnsFacts> {
  // The registrable part: the last two labels (good enough for .com/.vet/.net clients).
  const apex = host.split(".").slice(-2).join(".");
  try {
    const [ns, txt] = await Promise.all(
      ["NS", "TXT"].map((type) =>
        fetch(`https://dns.google/resolve?name=${encodeURIComponent(apex)}&type=${type}`, { cache: "no-store", signal: AbortSignal.timeout(10000) }).then(
          (r) => r.json() as Promise<{ Answer?: Array<{ data: string }> }>,
        ),
      ),
    );
    return {
      nameservers: (ns.Answer ?? []).map((a) => a.data.replace(/\.$/, "").toLowerCase()).sort(),
      googleTxtCount: (txt.Answer ?? []).filter((a) => a.data.includes("google-site-verification=")).length,
      error: null,
    };
  } catch (error) {
    return { nameservers: [], googleTxtCount: 0, error: error instanceof Error ? error.message : "DNS lookup failed" };
  }
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** A GET that waits and tries again when Google says too many requests. */
async function googleGet(url: string, token: string): Promise<{ ok: boolean; status: number; body: Record<string, unknown> }> {
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const response = await fetch(url, { headers: { Authorization: `Bearer ${token}` }, cache: "no-store" });
    const body = (await response.json().catch(() => ({}))) as Record<string, unknown>;
    if (response.status !== 429) return { ok: response.ok, status: response.status, body };
    await sleep(5000 * (attempt + 1));
  }
  return { ok: false, status: 429, body: { error: "Too many requests after retries" } };
}

function apiError(body: Record<string, unknown>, status: number) {
  const err = body.error as { message?: string } | string | undefined;
  return typeof err === "string" ? err : err?.message ?? `HTTP ${status}`;
}

/** A fresh access token for a stored connection, refreshed in memory only. */
async function storedToken(admin: SupabaseClient, provider: string, scopeFragment: string) {
  const { data, error } = await admin
    .from("integration_api_tokens")
    .select("token_type, access_token, expires_at, metadata")
    .eq("provider", provider);
  if (error) throw new Error(error.message);
  const row = (data ?? []).find((r) => String((r.metadata as Record<string, unknown> | null)?.scope ?? "").includes(scopeFragment));
  if (!row) return { token: null, email: null };
  const metadata = (row.metadata ?? {}) as Record<string, unknown>;
  const email = (metadata.email as string | undefined) ?? null;
  if (row.expires_at && new Date(row.expires_at).getTime() - Date.now() > 2 * 60 * 1000) return { token: row.access_token as string, email };
  const refresh = String(metadata.refresh_token ?? "").trim();
  if (!refresh) return { token: null, email };
  const refreshed = await refreshGoogleAccessToken(refresh);
  return { token: refreshed.accessToken, email };
}

async function tokenEmail(token: string) {
  const r = await fetch(`https://oauth2.googleapis.com/tokeninfo?access_token=${encodeURIComponent(token)}`, { cache: "no-store" }).catch(() => null);
  if (!r?.ok) return null;
  const body = (await r.json()) as { email?: string };
  return body.email ?? null;
}

export function chooseGroup(result: Omit<SiteCheckResult, "group">): FixGroup {
  const strong = result.searchConsole.some((s) => s.permissionLevel === "siteOwner" || s.permissionLevel === "siteFullUser");
  if (strong) return "property_mismatch";
  if (result.verifiedByLogin.length) return "verified_not_added";
  const publishable = result.containers.filter((c) => c.found && c.permission === "publish");
  if (publishable.length) return result.page.gtmNoscriptFirst ? "tag_manager_ready" : "tag_manager_placement";
  if (result.containers.some((c) => c.found)) return "tag_manager_no_publish";
  if (result.analytics.visible && result.analytics.matchesPage) return "analytics_visible";
  if (result.page.status == null) return "site_unreachable";
  if (result.page.mentionsBeyondIndigo) return "built_by_us";
  return "practice_must_add";
}

export async function runSearchConsoleAccessCheck(admin: SupabaseClient, sites: SiteToCheck[]) {
  // 1. What each Search Console identity can see.
  const listings: IdentityListing[] = [];
  for (const identity of ["oauth", "service_account"] as GscIdentity[]) {
    const token = await getAccessTokenFor(identity);
    if (!token) {
      listings.push({ identity, email: null, sites: null, error: "not configured" });
      continue;
    }
    try {
      listings.push({ identity, email: await tokenEmail(token), sites: await listAccessibleSites(token), error: null });
    } catch (error) {
      listings.push({ identity, email: null, sites: null, error: error instanceof Error ? error.message : "listing failed" });
    }
  }

  // 2. The admin verification login: what it already owns, and Tag Manager.
  const verification = await storedToken(admin, "google_site_verification", "siteverification").catch((error) => ({
    token: null,
    email: null,
    error: error instanceof Error ? error.message : "token failed",
  }));
  let owned: string[] = [];
  let ownedError: string | null = null;
  if (verification.token) {
    const r = await googleGet("https://www.googleapis.com/siteVerification/v1/webResource", verification.token);
    if (r.ok) owned = ((r.body.items as Array<{ site?: { identifier?: string } }> | undefined) ?? []).map((i) => i.site?.identifier ?? "").filter(Boolean);
    else ownedError = apiError(r.body, r.status);
  } else {
    ownedError = "No site-verification connection";
  }

  // 3. Analytics login (read-only scope).
  const analytics: { token: string | null; email: string | null } = await storedToken(admin, "google_analytics", "analytics.readonly").catch(() => ({ token: null as string | null, email: null as string | null }));
  if (analytics.token && !analytics.email) analytics.email = await tokenEmail(analytics.token);

  const permissionCache = new Map<string, { permission: Map<string, string>; error: string | null }>();
  const results: SiteCheckResult[] = [];

  for (const site of sites) {
    const host = hostOf(site.propertyUrl) ?? hostOf(site.website) ?? "";
    const [page, dns] = await Promise.all([fetchPage(site.website || site.propertyUrl.replace(/^sc-domain:/, "")), host ? readDns(host) : Promise.resolve({ nameservers: [], googleTxtCount: 0, error: "no host" })]);

    const containers: ContainerFacts[] = [];
    if (verification.token) {
      for (const tagId of page.gtmIds) {
        const r = await googleGet(`https://tagmanager.googleapis.com/tagmanager/v2/accounts/containers:lookup?tagId=${encodeURIComponent(tagId)}`, verification.token);
        if (!r.ok) {
          containers.push({ tagId, found: false, accountId: null, containerName: null, permission: null, permissionError: null, error: r.status === 404 || r.status === 403 ? null : apiError(r.body, r.status) });
          continue;
        }
        const accountId = String(r.body.accountId ?? "");
        const containerId = String(r.body.containerId ?? "");
        let perms = permissionCache.get(accountId);
        if (!perms) {
          const p = await googleGet(`https://tagmanager.googleapis.com/tagmanager/v2/accounts/${accountId}/user_permissions`, verification.token);
          const map = new Map<string, string>();
          if (p.ok) {
            const entries = (p.body.userPermission as Array<{ emailAddress?: string; containerAccess?: Array<{ containerId?: string; permission?: string }> }> | undefined) ?? [];
            const mine = entries.find((e) => (e.emailAddress ?? "").toLowerCase() === (verification.email ?? "").toLowerCase());
            for (const access of mine?.containerAccess ?? []) map.set(String(access.containerId), String(access.permission ?? ""));
          }
          perms = { permission: map, error: p.ok ? null : apiError(p.body, p.status) };
          permissionCache.set(accountId, perms);
        }
        containers.push({
          tagId,
          found: true,
          accountId,
          containerName: (r.body.name as string | undefined) ?? null,
          permission: perms.error ? null : perms.permission.get(containerId) ?? "none",
          permissionError: perms.error,
          error: null,
        });
      }
    }

    let analyticsFacts: SiteCheckResult["analytics"] = { propertyId: site.ga4PropertyId, visible: null, measurementIds: [], matchesPage: null, error: null };
    if (site.ga4PropertyId && analytics.token) {
      const id = site.ga4PropertyId.replace(/^properties\//, "");
      const r = await googleGet(`https://analyticsadmin.googleapis.com/v1beta/properties/${encodeURIComponent(id)}/dataStreams`, analytics.token);
      if (r.ok) {
        const ids = ((r.body.dataStreams as Array<{ webStreamData?: { measurementId?: string } }> | undefined) ?? []).map((s) => s.webStreamData?.measurementId ?? "").filter(Boolean);
        analyticsFacts = { ...analyticsFacts, visible: true, measurementIds: ids, matchesPage: ids.some((m) => page.ga4Ids.includes(m)) };
      } else {
        analyticsFacts = { ...analyticsFacts, visible: r.status === 403 || r.status === 404 ? false : null, error: apiError(r.body, r.status) };
      }
    }

    const partial = {
      clientId: site.clientId,
      accountName: site.accountName,
      propertyUrl: site.propertyUrl,
      storedError: site.storedError,
      searchConsole: host ? matchingProperties(host, listings) : [],
      verifiedByLogin: owned.filter((identifier) => hostOf(identifier) === host),
      page,
      dns,
      containers,
      analytics: analyticsFacts,
    };
    results.push({ ...partial, group: chooseGroup(partial) });
  }

  const groups: Record<string, string[]> = {};
  for (const r of results) (groups[r.group] ??= []).push(r.accountName);

  return {
    identities: listings.map((l) => ({ identity: l.identity, email: l.email, siteCount: l.sites?.length ?? null, error: l.error })),
    verificationLogin: { email: verification.email, ownedCount: owned.length, error: ownedError },
    analyticsLogin: { email: analytics.email, connected: Boolean(analytics.token) },
    checked: results.length,
    groups: Object.fromEntries(Object.entries(groups).map(([group, names]) => [group, { label: FIX_GROUP_LABELS[group as FixGroup], count: names.length, clients: names }])),
    results,
  };
}
