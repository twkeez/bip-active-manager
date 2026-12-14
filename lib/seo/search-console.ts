import { JWT, OAuth2Client } from "google-auth-library";
import {
  getGoogleOAuthRefreshConfig,
  getGoogleServiceAccountConfig,
} from "@/lib/env";

export type GscMetricRow = {
  key: string;
  clicks: number;
  impressions: number;
  ctr: number;
  position: number;
};

export type GscDailyRow = {
  date: string;
  clicks: number;
  impressions: number;
  ctr: number;
  position: number;
};

export type GscSitemapEntry = {
  sitemapUrl: string;
  lastSubmitted: string | null;
  lastDownloaded: string | null;
  isPending: boolean;
  isSitemapsIndex: boolean;
  errors: number;
  warnings: number;
  urlsSubmitted: number;
  urlsIndexed: number;
};

export type GscSyncResult = {
  propertyUrl: string;
  startDate: string;
  endDate: string;
  pageRows: GscMetricRow[];
  queryRows: GscMetricRow[];
  /** Null = could not be retrieved (see failedParts), not "none". */
  dailyRows: GscDailyRow[] | null;
  sitemaps: GscSitemapEntry[] | null;
  /** Optional parts that failed after retries. */
  failedParts: string[];
};

export type GscKeywordPageRow = {
  query: string;
  page: string;
  clicks: number;
  impressions: number;
  ctr: number;
  position: number;
};

export type GscKeywordHealthResult = {
  propertyUrl: string;
  currentStartDate: string;
  currentEndDate: string;
  previousStartDate: string;
  previousEndDate: string;
  currentRows: GscKeywordPageRow[];
  previousRows: GscKeywordPageRow[];
};

type SearchAnalyticsResponse = {
  rows?: Array<{
    keys?: string[];
    clicks?: number;
    impressions?: number;
    ctr?: number;
    position?: number;
  }>;
};

type SitemapsListResponse = {
  sitemap?: Array<{
    path?: string;
    lastSubmitted?: string;
    lastDownloaded?: string;
    isPending?: boolean;
    isSitemapsIndex?: boolean;
    errors?: string;
    warnings?: string;
    contents?: Array<{
      type?: string;
      submitted?: string;
      indexed?: string;
    }>;
  }>;
};

type SitesListResponse = {
  siteEntry?: Array<{
    siteUrl?: string;
    permissionLevel?: string;
  }>;
};

const SEARCH_CONSOLE_SCOPE = "https://www.googleapis.com/auth/webmasters.readonly";

function normalizePropertyUrl(rawPropertyUrl: string, fallbackWebsite: string) {
  const fromClient = rawPropertyUrl.trim();
  if (fromClient) return fromClient;
  const website = fallbackWebsite.trim();
  if (!website) return "";
  if (website.startsWith("sc-domain:")) return website;
  if (website.includes("://")) return website;
  return `https://${website}`;
}

/**
 * The two identities that can read Search Console, and why both are tried.
 *
 * Until now this used whichever was configured, in a fixed order, which meant
 * the OAuth account (a person's Google login) was the only one ever used. Two
 * problems with that: it makes every client's SEO reporting depend on one
 * person's password, and a property granted to the *service account* — which is
 * what we now ask practices for, because it does not belong to anyone and does
 * not expire — would never be read at all.
 *
 * So a sync tries each identity and uses the one that can see the property.
 */
export type GscIdentity = "oauth" | "service_account";

export async function getAccessTokenFor(identity: GscIdentity): Promise<string | null> {
  if (identity === "oauth") {
    const oauthConfig = getGoogleOAuthRefreshConfig();
    if (!oauthConfig) return null;
    const oauth = new OAuth2Client(oauthConfig.clientId, oauthConfig.clientSecret, oauthConfig.redirectUri);
    oauth.setCredentials({ refresh_token: oauthConfig.refreshToken });
    const response = await oauth.getAccessToken().catch(() => null);
    const token = typeof response === "string" ? response : response?.token ?? null;
    return token ?? null;
  }
  try {
    const { clientEmail, privateKey } = getGoogleServiceAccountConfig();
    const auth = new JWT({ email: clientEmail, key: privateKey, scopes: [SEARCH_CONSOLE_SCOPE] });
    const token = await auth.getAccessToken();
    const value = typeof token === "string" ? token : token?.token ?? null;
    return value ?? null;
  } catch {
    // No service account configured is a normal state, not an error.
    return null;
  }
}

async function getAccessToken() {
  const oauthConfig = getGoogleOAuthRefreshConfig();
  let tokenResponse: string | { token?: string | null } | null;

  if (oauthConfig) {
    const oauth = new OAuth2Client(
      oauthConfig.clientId,
      oauthConfig.clientSecret,
      oauthConfig.redirectUri,
    );
    oauth.setCredentials({ refresh_token: oauthConfig.refreshToken });
    tokenResponse = await oauth.getAccessToken();
  } else {
    const { clientEmail, privateKey } = getGoogleServiceAccountConfig();
    const auth = new JWT({
      email: clientEmail,
      key: privateKey,
      scopes: [SEARCH_CONSOLE_SCOPE],
    });
    tokenResponse = await auth.getAccessToken();
  }

  const token =
    typeof tokenResponse === "string" ? tokenResponse : tokenResponse?.token ?? null;
  if (!token) throw new Error("Failed to acquire Google access token.");
  return token;
}

/** The Search Console API's largest page; fewer rows back means the last page. */
export const GSC_PAGE_SIZE = 25_000;

/**
 * Every row of a one-dimension Search Analytics report, read page by page.
 *
 * Until Nov 2026 this asked for 25 pages and 100 queries and stopped there, so
 * report totals built from pages undercounted, and a managed keyword outside
 * the top 100 read as 0 clicks. `fetchPage` is the API call, passed in so the
 * paging can be tested without the network.
 */
export async function readAllSearchAnalyticsRows<T>(
  fetchPage: (startRow: number, rowLimit: number) => Promise<T[]>,
  pageSize: number = GSC_PAGE_SIZE,
): Promise<T[]> {
  const rows: T[] = [];
  for (let startRow = 0; ; startRow += pageSize) {
    const page = await fetchPage(startRow, pageSize);
    rows.push(...page);
    if (page.length < pageSize) return rows;
  }
}

async function fetchSearchAnalytics(
  accessToken: string,
  propertyUrl: string,
  startDate: string,
  endDate: string,
  dimension: "page" | "query",
): Promise<GscMetricRow[]> {
  const endpoint = `https://www.googleapis.com/webmasters/v3/sites/${encodeURIComponent(propertyUrl)}/searchAnalytics/query`;
  const rows = await readAllSearchAnalyticsRows(async (startRow, rowLimit) => {
    const response = await gscFetch(endpoint, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        startDate,
        endDate,
        dimensions: [dimension],
        rowLimit,
        startRow,
      }),
      cache: "no-store",
    });
    if (!response.ok) {
      const bodyText = await response.text();
      throw new Error(`Search Console API failed (${response.status}): ${bodyText}`);
    }
    const payload = (await response.json()) as SearchAnalyticsResponse;
    return payload.rows ?? [];
  });
  return rows
    .map((row) => {
      const key = (row.keys?.[0] ?? "").trim();
      if (!key) return null;
      return {
        key,
        clicks: row.clicks ?? 0,
        impressions: row.impressions ?? 0,
        ctr: row.ctr ?? 0,
        position: row.position ?? 0,
      };
    })
    .filter((row): row is GscMetricRow => row != null);
}

async function fetchSearchAnalyticsByQueryAndPage(
  accessToken: string,
  propertyUrl: string,
  startDate: string,
  endDate: string,
  rowLimit: number,
): Promise<GscKeywordPageRow[]> {
  const endpoint = `https://www.googleapis.com/webmasters/v3/sites/${encodeURIComponent(propertyUrl)}/searchAnalytics/query`;
  const response = await gscFetch(endpoint, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      startDate,
      endDate,
      dimensions: ["query", "page"],
      rowLimit,
    }),
    cache: "no-store",
  });
  if (!response.ok) {
    const bodyText = await response.text();
    throw new Error(`Search Console API failed (${response.status}): ${bodyText}`);
  }
  const payload = (await response.json()) as SearchAnalyticsResponse;
  return (payload.rows ?? [])
    .map((row) => {
      const query = (row.keys?.[0] ?? "").trim();
      const page = (row.keys?.[1] ?? "").trim();
      if (!query || !page) return null;
      return {
        query,
        page,
        clicks: row.clicks ?? 0,
        impressions: row.impressions ?? 0,
        ctr: row.ctr ?? 0,
        position: row.position ?? 0,
      };
    })
    .filter((row): row is GscKeywordPageRow => row != null);
}

/**
 * fetch for the Search Console API, retrying 429 (quota) and brief 5xx
 * responses before giving up, so a busy moment is not recorded as a failure.
 */
async function gscFetch(url: string, init: RequestInit): Promise<Response> {
  for (let attempt = 0; ; attempt += 1) {
    const response = await fetch(url, init);
    if (![429, 500, 502, 503, 504].includes(response.status) || attempt >= 2) return response;
    await new Promise((resolve) => setTimeout(resolve, 1500 * 2 ** attempt));
  }
}

async function fetchDailyTrend(
  accessToken: string,
  propertyUrl: string,
  startDate: string,
  endDate: string,
): Promise<GscDailyRow[]> {
  const endpoint = `https://www.googleapis.com/webmasters/v3/sites/${encodeURIComponent(propertyUrl)}/searchAnalytics/query`;
  const response = await gscFetch(endpoint, {
    method: "POST",
    headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" },
    // One row per day: 400 covers a quarter (92 days) or a year with room to
    // spare. This was 90, which would have cut a quarter's last days off.
    body: JSON.stringify({ startDate, endDate, dimensions: ["date"], rowLimit: 400 }),
    cache: "no-store",
  });
  // Used to return [] here, stored as "no search traffic" (found 2026-09-28).
  if (!response.ok) throw new Error(`daily trend (${response.status})`);
  const payload = (await response.json()) as SearchAnalyticsResponse;
  return (payload.rows ?? [])
    .map((row) => {
      const date = (row.keys?.[0] ?? "").trim();
      if (!date) return null;
      return {
        date,
        clicks: row.clicks ?? 0,
        impressions: row.impressions ?? 0,
        ctr: row.ctr ?? 0,
        position: row.position ?? 0,
      };
    })
    .filter((r): r is GscDailyRow => r != null)
    .sort((a, b) => a.date.localeCompare(b.date));
}

async function fetchSitemaps(
  accessToken: string,
  propertyUrl: string,
): Promise<GscSitemapEntry[]> {
  const endpoint = `https://www.googleapis.com/webmasters/v3/sites/${encodeURIComponent(propertyUrl)}/sitemaps`;
  const response = await gscFetch(endpoint, {
    headers: { Authorization: `Bearer ${accessToken}` },
    cache: "no-store",
  });
  if (!response.ok) throw new Error(`sitemaps (${response.status})`);
  const payload = (await response.json()) as SitemapsListResponse;
  return (payload.sitemap ?? [])
    .map((s) => {
      const webContent = s.contents?.find((c) => c.type === "web") ?? s.contents?.[0];
      return {
        sitemapUrl: s.path ?? "",
        lastSubmitted: s.lastSubmitted ?? null,
        lastDownloaded: s.lastDownloaded ?? null,
        isPending: s.isPending ?? false,
        isSitemapsIndex: s.isSitemapsIndex ?? false,
        errors: parseInt(s.errors ?? "0", 10) || 0,
        warnings: parseInt(s.warnings ?? "0", 10) || 0,
        urlsSubmitted: parseInt(webContent?.submitted ?? "0", 10) || 0,
        urlsIndexed: parseInt(webContent?.indexed ?? "0", 10) || 0,
      };
    })
    .filter((s) => s.sitemapUrl);
}

export async function listAccessibleSites(accessToken: string) {
  const response = await gscFetch("https://www.googleapis.com/webmasters/v3/sites", {
    headers: {
      Authorization: `Bearer ${accessToken}`,
    },
    cache: "no-store",
  });
  // An error here used to read as "this identity can see no sites", which
  // then reported a property as inaccessible when the listing had failed.
  if (!response.ok) throw new Error(`Search Console site list failed (${response.status}); access could not be checked.`);
  const payload = (await response.json()) as SitesListResponse;
  return (payload.siteEntry ?? []).map((entry) => ({
    siteUrl: (entry.siteUrl ?? "").trim(),
    permissionLevel: (entry.permissionLevel ?? "").trim(),
  }));
}

export function isStrongPermission(permissionLevel: string) {
  return permissionLevel === "siteOwner" || permissionLevel === "siteFullUser";
}

export function parseUrlHost(value: string) {
  if (!value || value.startsWith("sc-domain:")) return null;
  try {
    const normalized = value.includes("://") ? value : `https://${value}`;
    const url = new URL(normalized);
    const host = url.host.toLowerCase();
    return { host, hostNoWww: host.replace(/^www\./, "") };
  } catch {
    return null;
  }
}

function resolvePreferredProperty(requestedProperty: string, siteEntries: Array<{
  siteUrl: string;
  permissionLevel: string;
}>) {
  const strong = siteEntries.filter((site) =>
    isStrongPermission(site.permissionLevel),
  );
  if (strong.some((site) => site.siteUrl === requestedProperty)) {
    return requestedProperty;
  }

  const requestedHost = parseUrlHost(requestedProperty);
  if (!requestedHost) return requestedProperty;

  const strongUrlPrefix = strong.filter((site) => !site.siteUrl.startsWith("sc-domain:"));
  const exactHost = strongUrlPrefix.find((site) => {
    const host = parseUrlHost(site.siteUrl);
    return host?.host === requestedHost.host;
  });
  if (exactHost) return exactHost.siteUrl;

  const hostNoWwwMatch = strongUrlPrefix.find((site) => {
    const host = parseUrlHost(site.siteUrl);
    return host?.hostNoWww === requestedHost.hostNoWww;
  });
  if (hostNoWwwMatch) return hostNoWwwMatch.siteUrl;

  const strongDomain = strong.find(
    (site) =>
      site.siteUrl.startsWith("sc-domain:") &&
      requestedHost.hostNoWww.endsWith(
        site.siteUrl.slice("sc-domain:".length).toLowerCase(),
      ),
  );
  if (strongDomain) return strongDomain.siteUrl;

  return requestedProperty;
}

export async function runSearchConsoleSync(
  rawPropertyUrl: string,
  fallbackWebsite: string,
  startDate: string,
  endDate: string,
  userAccessToken?: string,
  /** Sitemaps describe the site today; a stored past period skips them. */
  options: { sitemaps?: boolean } = {},
): Promise<GscSyncResult> {
  const wantSitemaps = options.sitemaps ?? true;
  const requestedPropertyUrl = normalizePropertyUrl(rawPropertyUrl, fallbackWebsite);
  if (!requestedPropertyUrl) {
    throw new Error("Search Console property URL is required.");
  }
  /**
   * Whoever can actually see this property. A signed-in person's own token is
   * tried first when one is supplied (the Sync button), then each of the
   * agency's identities. Until Nov 2026 a supplied token was the only one
   * tried, so a strategist who had connected their own Google couldn't sync a
   * site only the agency's access can read, though the nightly sync read it.
   */
  const tokens: string[] = [];
  if (userAccessToken) tokens.push(userAccessToken);
  for (const identity of ["oauth", "service_account"] as GscIdentity[]) {
    const token = await getAccessTokenFor(identity);
    if (token) tokens.push(token);
  }
  if (tokens.length === 0) throw new Error("Failed to acquire Google access token.");

  let chosen: { token: string; property: string } | null = null;
  let fallback: { token: string; property: string } | null = null;
  let listingError: unknown = null;
  for (const token of tokens) {
    let sites: Awaited<ReturnType<typeof listAccessibleSites>>;
    try {
      sites = await listAccessibleSites(token);
    } catch (error) {
      listingError ??= error;
      continue;
    }
    const resolved = resolvePreferredProperty(requestedPropertyUrl, sites);
    // Only settle on an identity that is a verified user of the property;
    // an unverified listing answers 403 to every data request.
    const entry = sites.find((site) => site.siteUrl === resolved);
    if (entry && isStrongPermission(entry.permissionLevel)) {
      chosen = { token, property: resolved };
      break;
    }
    fallback ??= { token, property: resolved };
  }
  chosen ??= fallback;
  if (!chosen) throw listingError instanceof Error ? listingError : new Error("Search Console access could not be checked.");
  const accessToken = chosen.token;
  const propertyUrl = chosen.property;

  // Pages and queries are the core: if they fail, the sync fails. The trend
  // and sitemaps are extras: a failure is recorded (null = not retrieved),
  // not stored as an empty list.
  const failedParts: string[] = [];
  const optional = <T,>(promise: Promise<T>): Promise<T | null> =>
    promise.catch((error) => {
      failedParts.push(error instanceof Error ? error.message : "failed");
      return null;
    });
  const [pageRows, queryRows, dailyRows, sitemaps] = await Promise.all([
    fetchSearchAnalytics(accessToken, propertyUrl, startDate, endDate, "page"),
    fetchSearchAnalytics(accessToken, propertyUrl, startDate, endDate, "query"),
    optional(fetchDailyTrend(accessToken, propertyUrl, startDate, endDate)),
    wantSitemaps ? optional(fetchSitemaps(accessToken, propertyUrl)) : Promise.resolve(null),
  ]);
  return {
    propertyUrl,
    startDate,
    endDate,
    pageRows,
    queryRows,
    dailyRows,
    sitemaps,
    failedParts,
  };
}

function isoDateDaysAgo(days: number) {
  const date = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
  return date.toISOString().slice(0, 10);
}

export async function runKeywordHealthComparison(
  rawPropertyUrl: string,
  fallbackWebsite: string,
): Promise<GscKeywordHealthResult> {
  const requestedPropertyUrl = normalizePropertyUrl(rawPropertyUrl, fallbackWebsite);
  if (!requestedPropertyUrl) {
    throw new Error("Search Console property URL is required.");
  }
  const accessToken = await getAccessToken();
  const siteEntries = await listAccessibleSites(accessToken);
  const propertyUrl = resolvePreferredProperty(requestedPropertyUrl, siteEntries);

  const currentStartDate = isoDateDaysAgo(7);
  const currentEndDate = isoDateDaysAgo(1);
  const previousStartDate = isoDateDaysAgo(14);
  const previousEndDate = isoDateDaysAgo(8);

  const [currentRows, previousRows] = await Promise.all([
    fetchSearchAnalyticsByQueryAndPage(
      accessToken,
      propertyUrl,
      currentStartDate,
      currentEndDate,
      120,
    ),
    fetchSearchAnalyticsByQueryAndPage(
      accessToken,
      propertyUrl,
      previousStartDate,
      previousEndDate,
      120,
    ),
  ]);

  return {
    propertyUrl,
    currentStartDate,
    currentEndDate,
    previousStartDate,
    previousEndDate,
    currentRows,
    previousRows,
  };
}
