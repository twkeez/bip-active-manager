import * as cheerio from "cheerio";
import { extractSchemaTypes } from "@/lib/seo/schema";
import { archiveTypeOf, isListingPage } from "@/lib/website-audit/archive";
import type { CrawlPage, CrawlSummary, DeadExternalLink, LinkAnchor, RedirectHop, SitemapGap, SlashVariantCheck, SoftError, TechnicalCrawl } from "@/lib/website-audit/types";
import { areaOfElement, readPageAreas } from "@/lib/website-audit/page-areas";
import { IMAGE_ISSUE_LIMIT, readImageIssues } from "@/lib/website-audit/image-alt";

// Section 3 of the Website, SEO & AI Search Audit: one polite pass over every
// URL the site's sitemaps list, on both the bare and www host. Unlike the
// older crawlers (lib/seo/crawl.ts, the site-audit crawl stage) it follows
// redirects one hop at a time so the full chain and loops are visible, and it
// reads each URL once.

const USER_AGENT = "BeyondIndigoAuditBot/1.0 (+https://beyondindigopets.com)";
const TIMEOUT_MS = 15_000;
const MAX_HOPS = 10;
const CONCURRENCY = 3;
/** Pause between requests from each worker: polite to small practice sites. */
const DELAY_MS = 300;
const MAX_URLS = 500;
const MAX_CHILD_SITEMAPS = 50;
/** Visible text kept per page for the content pass (Section 4). */
const MAX_TEXT_CHARS = 12_000;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
/** Linked-but-not-in-sitemap pages checked per crawl. */
const MAX_SITEMAP_GAPS = 60;
/** Links kept per page (each is checked); a page with more says so in `limitsHit`. */
const MAX_LINKS_PER_PAGE = 200;
/** Links to other websites kept per page, and checked per crawl. */
const MAX_EXTERNAL_PER_PAGE = 100;
const MAX_EXTERNAL = 200;
/** The site's own PDFs, images and documents checked per crawl. */
const MAX_FILES = 150;
const FILE_LINK = /\.(jpe?g|png|gif|webp|svg|pdf|docx?|xlsx?|pptx?|zip|mp4|mp3)$/i;
/** Addresses found only on pages outside the sitemap, checked per crawl (those pages' own links are not read: one step only). */
const MAX_SECOND_STEP = 60;
const EXTERNAL_TIMEOUT_MS = 10_000;
/** Some sites answer "not found" to anything that isn't a browser: a dead link must also be dead for one. */
const BROWSER_AGENT = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36";

/**
 * Is a link to another website dead? Only certain answers count: "not found",
 * "gone", or no such website. A refusal, a timeout or a server error says
 * nothing about the link (Facebook refuses every crawler), so it's "unknown".
 */
export async function checkExternal(url: string, fetcher: typeof fetch = fetch): Promise<DeadExternalLink["why"] | "ok" | "unknown"> {
  const attempt = async (agent: string): Promise<DeadExternalLink["why"] | "ok" | "unknown"> => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), EXTERNAL_TIMEOUT_MS);
    try {
      const response = await fetcher(url, { redirect: "follow", signal: controller.signal, headers: { "User-Agent": agent, Accept: "text/html,*/*;q=0.8" }, cache: "no-store" });
      await response.body?.cancel().catch(() => undefined);
      if (response.status === 404) return "not-found";
      if (response.status === 410) return "gone";
      return response.status >= 200 && response.status < 400 ? "ok" : "unknown";
    } catch (error) {
      const code = (error as { cause?: { code?: string } })?.cause?.code;
      return code === "ENOTFOUND" ? "no-site" : "unknown";
    } finally {
      clearTimeout(timer);
    }
  };
  const first = await attempt(USER_AGENT);
  if (first === "ok" || first === "unknown") return first;
  // Dead for our crawler: confirm it's dead for a browser too before saying so.
  return attempt(BROWSER_AGENT);
}

/** The words around a bad link, kept so it can be searched for on the page. */
const CONTEXT_CHARS = 200;

/** The sentence or block around a link, cut to about CONTEXT_CHARS around the link's words. */
function linkContext(block: string, words: string): string | undefined {
  const text = block.replace(/\s+/g, " ").trim();
  if (!text || text === words) return undefined;
  if (text.length <= CONTEXT_CHARS) return text;
  const at = Math.max(0, words ? text.indexOf(words) : 0);
  const start = Math.max(0, at - Math.floor((CONTEXT_CHARS - words.length) / 2));
  const cut = text.slice(start, start + CONTEXT_CHARS).trim();
  return `${start > 0 ? "…" : ""}${cut}${start + CONTEXT_CHARS < text.length ? "…" : ""}`;
}

/** A page's identity ignoring protocol, www and the trailing slash. */
export function pageKey(url: string): string {
  try {
    const u = new URL(url);
    const path = u.pathname.length > 1 ? u.pathname.replace(/\/+$/, "") : "/";
    return `${bareDomain(u.host)}${path.toLowerCase()}${u.search}`;
  } catch {
    return url;
  }
}

export function bareDomain(input: string): string {
  return input
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, "")
    .replace(/^www\./, "")
    .replace(/[/?#].*$/, "");
}

async function fetchOnce(url: string, method: "GET" | "HEAD" = "GET") {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    return await fetch(url, {
      method,
      redirect: "manual",
      signal: controller.signal,
      headers: { "User-Agent": USER_AGENT, Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8" },
      cache: "no-store",
    });
  } finally {
    clearTimeout(timer);
  }
}

/** Follows redirects one hop at a time. The last hop is the final response. */
export async function fetchWithChain(url: string): Promise<{
  chain: RedirectHop[];
  loop: boolean;
  response: Response | null;
  error: string | null;
}> {
  const chain: RedirectHop[] = [];
  const seen = new Set<string>();
  let current = url;
  for (let hop = 0; hop <= MAX_HOPS; hop += 1) {
    if (seen.has(current)) return { chain, loop: true, response: null, error: "Redirect loop" };
    seen.add(current);
    let response: Response;
    try {
      response = await fetchOnce(current);
    } catch (error) {
      const message = error instanceof Error && error.name === "AbortError" ? "Timed out" : String(error instanceof Error ? error.message : error);
      chain.push({ url: current, status: 0 });
      return { chain, loop: false, response: null, error: message };
    }
    chain.push({ url: current, status: response.status });
    const location = response.headers.get("location");
    if (response.status >= 300 && response.status < 400 && location) {
      await response.body?.cancel().catch(() => undefined);
      current = new URL(location, current).toString();
      continue;
    }
    return { chain, loop: false, response, error: null };
  }
  return { chain, loop: true, response: null, error: `More than ${MAX_HOPS} redirects` };
}

async function fetchText(url: string): Promise<{ status: number; text: string; finalUrl: string } | null> {
  const result = await fetchWithChain(url);
  if (!result.response) return null;
  const text = result.response.ok ? await result.response.text() : "";
  if (!result.response.ok) await result.response.body?.cancel().catch(() => undefined);
  return { status: result.response.status, text, finalUrl: result.chain.at(-1)?.url ?? url };
}

function locs(xml: string): string[] {
  return [...xml.matchAll(/<loc>\s*(?:<!\[CDATA\[)?\s*([^<\]]+?)\s*(?:\]\]>)?\s*<\/loc>/gi)].map((m) =>
    m[1].replace(/&amp;/g, "&").trim(),
  );
}

type SitemapScan = {
  sitemapsRead: string[];
  sitemapErrors: string[];
  urls: { url: string; sitemap: string }[];
  /** More sitemap files were waiting when MAX_CHILD_SITEMAPS was reached. */
  capped?: boolean;
};

/** Every page URL the site's sitemaps list (indexes followed), from robots.txt hints and the usual paths on both hosts. */
async function scanSitemaps(hosts: string[], robotsSitemaps: string[]): Promise<SitemapScan> {
  const queue = [
    ...robotsSitemaps,
    ...hosts.flatMap((host) => [`https://${host}/sitemap.xml`, `https://${host}/sitemap_index.xml`, `https://${host}/wp-sitemap.xml`]),
  ];
  const scan: SitemapScan = { sitemapsRead: [], sitemapErrors: [], urls: [] };
  const visited = new Set<string>();
  const seenUrls = new Set<string>();
  // Several entry points usually redirect to the same index: count each final sitemap once.
  const finalSeen = new Set<string>();
  while (queue.length && visited.size < MAX_CHILD_SITEMAPS) {
    const sitemapUrl = queue.shift()!;
    if (visited.has(sitemapUrl)) continue;
    visited.add(sitemapUrl);
    const fetched = await fetchText(sitemapUrl).catch(() => null);
    await sleep(DELAY_MS);
    if (!fetched || fetched.status !== 200 || !/<(urlset|sitemapindex)/i.test(fetched.text)) {
      continue;
    }
    if (finalSeen.has(fetched.finalUrl)) continue;
    finalSeen.add(fetched.finalUrl);
    scan.sitemapsRead.push(fetched.finalUrl);
    if (/<sitemapindex/i.test(fetched.text)) {
      for (const child of locs(fetched.text)) if (!visited.has(child)) queue.push(child);
      continue;
    }
    for (const url of locs(fetched.text)) {
      if (seenUrls.has(url)) continue;
      seenUrls.add(url);
      scan.urls.push({ url, sitemap: fetched.finalUrl });
    }
  }
  if (scan.sitemapsRead.length === 0) scan.sitemapErrors.push("No readable sitemap found on either host.");
  scan.capped = queue.some((u) => !visited.has(u));
  return scan;
}

/**
 * A page that answers 200 OK but is really an error. dhah.org (2026-10-27)
 * answers every blog post without its trailing slash with a 200 whose body is
 * "SELF-REDIRECT LOOP DETECTED" and a WordPress backtrace: a status-only check
 * calls that a working page.
 */
export function softErrorOf(body: string): SoftError | null {
  const head = body.slice(0, 4000);
  if (/redirect loop detected/i.test(head)) return "redirect-loop";
  if (/Backtrace:|(Fatal|Parse) error:|Uncaught (Exception|Error)|wp-includes\/[\w-]+\.php|There has been a critical error on this website/i.test(head)) {
    return "server-error";
  }
  return null;
}

/** Same URL apart from a trailing slash, letter case of the host, or default port. */
function sameUrl(a: string, b: string, ignoreTrailingSlash: boolean): boolean {
  try {
    const norm = (value: string) => {
      const u = new URL(value);
      let path = u.pathname;
      if (ignoreTrailingSlash && path.length > 1) path = path.replace(/\/+$/, "");
      return `${u.protocol}//${u.host.toLowerCase()}${path}${u.search}`;
    };
    return norm(a) === norm(b);
  } catch {
    return false;
  }
}

export function analyzeHtml(html: string, finalUrl: string): Omit<CrawlPage, "url" | "host" | "sitemap" | "chain" | "redirectLoop" | "finalUrl" | "finalStatus" | "error" | "archiveType" | "softError"> {
  const $ = cheerio.load(html);
  const title = $("head > title").first().text().replace(/\s+/g, " ").trim() || null;
  const metaDescription = $('meta[name="description" i]').attr("content")?.replace(/\s+/g, " ").trim() || null;
  const h1s = $("h1")
    .map((_, el) => $(el).text().replace(/\s+/g, " ").trim())
    .get();
  const canonicalHref = $('link[rel="canonical" i]').attr("href")?.trim() || null;
  const canonical = canonicalHref ? new URL(canonicalHref, finalUrl).toString() : null;
  const hreflang = $('link[rel="alternate" i][hreflang]')
    .map((_, el) => $(el).attr("hreflang") ?? "")
    .get()
    .filter(Boolean);
  const robotsMeta = $('meta[name="robots" i]').attr("content")?.trim() || null;
  const hasViewport = $('meta[name="viewport" i]').length > 0;
  const schemaTypes = extractSchemaTypes(html);

  const body = $("body").clone();
  body.find("script, style, noscript, svg, template, iframe").remove();
  const text = body.text().replace(/\s+/g, " ").trim();
  const wordCount = text ? text.split(" ").length : 0;
  const siteHost = bareDomain(new URL(finalUrl).host);
  const links = new Set<string>();
  const anchors = new Map<string, LinkAnchor>();
  const external = new Map<string, LinkAnchor>();
  const files = new Map<string, LinkAnchor>();
  /** A link's words (or its image's alt text), where it sits and the sentence around it. */
  const describe = ($el: ReturnType<typeof $>, url: string, href: string): LinkAnchor => {
    const text = ($el.text().replace(/\s+/g, " ").trim() || $el.attr("aria-label") || $el.find("img[alt]").attr("alt") || "").trim().slice(0, 80);
    const part = areaOfElement($el.get(0) as unknown as Parameters<typeof areaOfElement>[0]);
    const area: LinkAnchor["area"] = part === "header" ? "menu" : part === "content" ? "body" : part;
    const block = $el.closest("p, li, td, th, h1, h2, h3, h4, h5, h6, blockquote, dd, figcaption");
    const context = linkContext((block.length ? block : $el.parent()).text(), text);
    return { url, href: href.trim(), text, area, ...(context ? { context } : {}) };
  };
  $("a[href]").each((_, el) => {
    try {
      const href = $(el).attr("href") ?? "";
      const u = new URL(href, finalUrl);
      if (!/^https?:$/.test(u.protocol)) return;
      if (bareDomain(u.host) !== siteHost) {
        // Another website: checked once per address at the end of the crawl.
        u.hash = "";
        if (!external.has(u.toString())) external.set(u.toString(), describe($(el), u.toString(), href));
        return;
      }
      u.hash = "";
      if (u.search) return; // ?p=1, ?replytocom=: not pages of their own
      if (FILE_LINK.test(u.pathname)) {
        // A PDF, image or document on the site itself: checked once per address at the end of the crawl.
        if (!files.has(u.toString())) files.set(u.toString(), describe($(el), u.toString(), href));
        return;
      }
      if (/\.(css|js|xml)$/i.test(u.pathname)) return;
      if (/\/(feed|wp-json|wp-admin|wp-content|wp-includes)(\/|$)|\/page\/\d+\/?$/i.test(u.pathname)) return;
      links.add(u.toString());
      // Its words (or its image's alt text) and where it sits, so a bad one can be found on the page.
      const anchor = describe($(el), u.toString(), href);
      const key = `${anchor.url}|${anchor.text}|${anchor.area}`;
      if (!anchors.has(key)) anchors.set(key, anchor);
    } catch {
      // Not a usable URL (mailto:, javascript:, malformed): skip it.
    }
  });
  const navLinks = $("nav a[href], header a[href]")
    .map((_, el) => ({ text: $(el).text().replace(/\s+/g, " ").trim(), href: $(el).attr("href") ?? "" }))
    .get()
    .filter((link) => link.text);

  const { areas, headings } = readPageAreas($);
  const images = readImageIssues($, finalUrl);

  return {
    title,
    titleLength: title?.length ?? 0,
    metaDescription,
    metaDescriptionLength: metaDescription?.length ?? 0,
    h1s,
    h2Count: $("h2").length,
    wordCount,
    canonical,
    canonicalMatches: canonical ? sameUrl(canonical, finalUrl, false) : null,
    canonicalMatchesIgnoringSlash: canonical ? sameUrl(canonical, finalUrl, true) : null,
    schemaTypes,
    hreflang,
    robotsMeta,
    https: finalUrl.startsWith("https://"),
    hasViewport,
    text: text.slice(0, MAX_TEXT_CHARS),
    areas,
    headings,
    ...images,
    navLinks: navLinks.slice(0, 80),
    links: [...links].slice(0, MAX_LINKS_PER_PAGE),
    // Pruned to the links that turn out bad once the whole crawl is done.
    anchors: [...anchors.values()].slice(0, 400),
    external: [...external.values()].slice(0, MAX_EXTERNAL_PER_PAGE),
    files: [...files.values()].slice(0, MAX_EXTERNAL_PER_PAGE),
    ...(links.size > MAX_LINKS_PER_PAGE || text.length > MAX_TEXT_CHARS || external.size > MAX_EXTERNAL_PER_PAGE
      ? {
          overLimit: {
            ...(links.size > MAX_LINKS_PER_PAGE ? { links: links.size } : {}),
            ...(text.length > MAX_TEXT_CHARS ? { textChars: text.length } : {}),
            ...(external.size > MAX_EXTERNAL_PER_PAGE ? { external: external.size } : {}),
          },
        }
      : {}),
  };
}

async function crawlUrl(entry: { url: string; sitemap: string }): Promise<CrawlPage> {
  const host = new URL(entry.url).host.toLowerCase();
  const base = { url: entry.url, host, sitemap: entry.sitemap, archiveType: archiveTypeOf(entry.url) };
  const result = await fetchWithChain(entry.url);
  const finalUrl = result.chain.at(-1)?.url ?? entry.url;
  const finalStatus = result.response?.status ?? (result.loop ? null : 0);
  const empty = {
    title: null,
    titleLength: 0,
    metaDescription: null,
    metaDescriptionLength: 0,
    h1s: [],
    h2Count: 0,
    wordCount: 0,
    canonical: null,
    canonicalMatches: null,
    canonicalMatchesIgnoringSlash: null,
    schemaTypes: [],
    hreflang: [],
    robotsMeta: null,
    https: finalUrl.startsWith("https://"),
    hasViewport: false,
    text: "",
    navLinks: [],
    links: [],
    softError: null,
  };
  if (!result.response) {
    return { ...base, ...empty, chain: result.chain, redirectLoop: result.loop, finalUrl, finalStatus, error: result.error };
  }
  const type = result.response.headers.get("content-type") ?? "";
  if (result.response.status !== 200 || !type.includes("html")) {
    await result.response.body?.cancel().catch(() => undefined);
    return { ...base, ...empty, chain: result.chain, redirectLoop: false, finalUrl, finalStatus, error: null };
  }
  const html = await result.response.text();
  const softError = softErrorOf(html);
  if (softError) return { ...base, ...empty, softError, chain: result.chain, redirectLoop: false, finalUrl, finalStatus, error: null };
  return { ...base, ...analyzeHtml(html, finalUrl), softError: null, chain: result.chain, redirectLoop: false, finalUrl, finalStatus, error: null };
}

async function exists(url: string): Promise<{ present: boolean; status: number | null; body: string }> {
  const fetched = await fetchText(url).catch(() => null);
  await sleep(DELAY_MS);
  return { present: fetched?.status === 200 && fetched.text.trim().length > 0, status: fetched?.status ?? null, body: fetched?.text ?? "" };
}

const insecureHop = (chain: RedirectHop[]) =>
  chain.some((hop, i) => i > 0 && hop.url.startsWith("http://") && chain[i - 1].url.startsWith("https://"));

/** One page per final address: the bare and www copies of a page are the same page. */
function uniqueByFinalUrl(pages: CrawlPage[]): CrawlPage[] {
  const seen = new Map<string, CrawlPage>();
  for (const page of pages) if (!seen.has(page.finalUrl)) seen.set(page.finalUrl, page);
  return [...seen.values()];
}

export function summarize(pages: CrawlPage[], domain: string, variants: SlashVariantCheck[] = []): CrawlSummary {
  const byHost: Record<string, number> = {};
  for (const page of pages) byHost[page.host] = (byHost[page.host] ?? 0) + 1;
  const ok = uniqueByFinalUrl(pages.filter((p) => p.finalStatus === 200 && !p.softError));
  const h1Count = new Map<string, number>();
  for (const page of ok) for (const h1 of new Set(page.h1s)) h1Count.set(h1, (h1Count.get(h1) ?? 0) + 1);
  const statusCounts: Record<string, number> = {};
  for (const page of pages) {
    const key = page.redirectLoop ? "loop" : page.finalStatus == null || page.finalStatus === 0 ? "error" : String(page.finalStatus);
    statusCounts[key] = (statusCounts[key] ?? 0) + 1;
  }
  return {
    domain,
    totalUrls: pages.length,
    byHost,
    statusCounts,
    tagPages: pages.filter((p) => p.archiveType === "tag").length,
    categoryPages: pages.filter((p) => p.archiveType === "category").length,
    authorPages: pages.filter((p) => p.archiveType === "author").length,
    redirected: pages.filter((p) => p.chain.length > 1).length,
    redirectLoops: pages.filter((p) => p.redirectLoop).map((p) => p.url),
    serverErrors: pages.filter((p) => (p.finalStatus ?? 0) >= 500).map((p) => p.url),
    softErrors: pages.filter((p) => p.softError).map((p) => p.url),
    notFound: pages.filter((p) => p.finalStatus === 404).map((p) => p.url),
    fetchErrors: pages.filter((p) => p.error && !p.redirectLoop).map((p) => `${p.url}: ${p.error}`),
    pagesOk: ok.length,
    missingCanonical: ok.filter((p) => !p.canonical).length,
    canonicalMismatch: ok.filter((p) => p.canonical && !p.canonicalMatches).length,
    withSchema: ok.filter((p) => p.schemaTypes.length > 0).length,
    schemaTypes: [...new Set(ok.flatMap((p) => p.schemaTypes))].sort(),
    noH1: ok.filter((p) => p.h1s.length === 0).length,
    multipleH1: ok.filter((p) => p.h1s.length > 1).length,
    repeatedH1OnPage: ok.filter((p) => new Set(p.h1s).size < p.h1s.length).map((p) => p.url),
    duplicateH1AcrossPages: [...h1Count.entries()].filter(([, n]) => n > 1).map(([h1, n]) => ({ h1, pages: n })),
    missingTitle: ok.filter((p) => !p.title).length,
    missingMetaDescription: ok.filter((p) => !p.metaDescription).length,
    noViewport: ok.filter((p) => !p.hasViewport).length,
    notHttps: pages.filter((p) => !p.url.startsWith("https://")).length,
    noindex: ok.filter((p) => /noindex/i.test(p.robotsMeta ?? "")).map((p) => p.url),
    helloWorldInSitemap: pages.some((p) => /hello-world/i.test(p.url)),
    thinPages: ok.filter((p) => p.wordCount < 300 && !p.archiveType).length,
    uniquePages: ok.length,
    missingCanonicalUrls: ok.filter((p) => !p.canonical).map((p) => p.finalUrl),
    insecureRedirects: pages.filter((p) => insecureHop(p.chain)).map((p) => p.url),
    slashVariants: {
      checked: variants.length,
      loops: variants.filter((v) => v.loop || v.softError === "redirect-loop").map((v) => v.variantUrl),
      broken: variants.filter((v) => v.softError === "server-error").map((v) => v.variantUrl),
      duplicates: variants.filter((v) => v.chain.length === 1 && v.finalStatus === 200 && !v.softError).map((v) => v.variantUrl),
      insecure: variants.filter((v) => insecureHop(v.chain)).map((v) => v.variantUrl),
    },
  };
}

/** Section 3: crawl every sitemap URL on both hosts. `budgetMs` keeps a partial result rather than being cut off. */
export async function crawlSite(domainInput: string, budgetMs = 240_000): Promise<TechnicalCrawl> {
  const started = Date.now();
  const domain = bareDomain(domainInput);
  const hosts = [domain, `www.${domain}`];

  const robots = await Promise.all(hosts.map((host) => exists(`https://${host}/robots.txt`)));
  const robotsSitemaps = robots.flatMap((r) =>
    [...r.body.matchAll(/^\s*sitemap:\s*(\S+)/gim)].map((m) => m[1].trim()),
  );
  const llms = await Promise.all(hosts.map((host) => exists(`https://${host}/llms.txt`)));
  const homepage = await fetchWithChain(`https://${domain}/`);
  await homepage.response?.body?.cancel().catch(() => undefined);

  const sitemaps = await scanSitemaps(hosts, [...new Set(robotsSitemaps)]);
  const entries = sitemaps.urls.slice(0, MAX_URLS);

  const pages: CrawlPage[] = new Array(entries.length);
  let next = 0;
  let stoppedBecause: TechnicalCrawl["stoppedBecause"] = "done";
  async function worker() {
    while (next < entries.length) {
      if (Date.now() - started > budgetMs) {
        stoppedBecause = "time";
        return;
      }
      const index = next;
      next += 1;
      pages[index] = await crawlUrl(entries[index]);
      await sleep(DELAY_MS);
    }
  }
  await Promise.all(Array.from({ length: CONCURRENCY }, worker));
  const crawled = pages.filter(Boolean);
  if (sitemaps.urls.length > MAX_URLS) stoppedBecause = "limit";

  // The same page with the trailing slash flipped: catches redirect loops,
  // http downgrades and pages that answer at both addresses. Real pages only;
  // tag and category archives would double the requests for little news.
  const variantTargets = uniqueByFinalUrl(crawled.filter((p) => p.finalStatus === 200 && !p.archiveType)).map((p) => {
    const u = new URL(p.finalUrl);
    if (u.pathname === "/") return null;
    u.pathname = u.pathname.endsWith("/") ? u.pathname.replace(/\/+$/, "") : `${u.pathname}/`;
    return { pageUrl: p.finalUrl, variantUrl: u.toString() };
  }).filter((v): v is { pageUrl: string; variantUrl: string } => v !== null);
  const slashVariants: SlashVariantCheck[] = [];
  let nextVariant = 0;
  async function variantWorker() {
    while (nextVariant < variantTargets.length && Date.now() - started <= budgetMs) {
      const target = variantTargets[nextVariant];
      nextVariant += 1;
      const result = await fetchWithChain(target.variantUrl);
      // Read a 200's body: it may be an error message served as a success.
      const body = result.response?.status === 200 ? await result.response.text().catch(() => "") : "";
      if (result.response?.status !== 200) await result.response?.body?.cancel().catch(() => undefined);
      slashVariants.push({
        ...target,
        chain: result.chain,
        loop: result.loop,
        finalStatus: result.response?.status ?? null,
        softError: softErrorOf(body),
      });
      await sleep(DELAY_MS);
    }
  }
  await Promise.all(Array.from({ length: CONCURRENCY }, variantWorker));

  // Pages the site links to that the sitemap leaves out: slower for Google to
  // find. Compared ignoring www and the trailing slash. Tag, date and other
  // listing pages are skipped: they shouldn't be in a sitemap anyway.
  const listed = new Set(entries.map((e) => pageKey(e.url)));
  const linkedFrom = new Map<string, Set<string>>();
  for (const page of crawled) {
    for (const link of page.links) {
      if (listed.has(pageKey(link)) || isListingPage(link)) continue;
      const key = pageKey(link);
      if (!linkedFrom.has(key)) linkedFrom.set(key, new Set([link]));
      linkedFrom.get(key)!.add(`from:${page.finalUrl}`);
    }
  }
  const gapTargets = [...linkedFrom.values()].slice(0, MAX_SITEMAP_GAPS);
  const notInSitemap: SitemapGap[] = [];
  /** Pages outside the sitemap that loaded: read like any other, so their links get checked too. */
  const offSitemapPages: { url: string; read: ReturnType<typeof analyzeHtml> }[] = [];
  let nextGap = 0;
  async function gapWorker() {
    while (nextGap < gapTargets.length && Date.now() - started <= budgetMs) {
      const values = [...gapTargets[nextGap]];
      nextGap += 1;
      const url = values[0];
      const result = await fetchWithChain(url);
      const ok = result.response?.status === 200;
      const body = ok ? await result.response!.text().catch(() => "") : "";
      if (!ok) await result.response?.body?.cancel().catch(() => undefined);
      const softError = softErrorOf(body);
      const isHtml = (result.response?.headers.get("content-type") ?? "").includes("html");
      const read = ok && isHtml && !softError ? analyzeHtml(body, result.chain.at(-1)?.url ?? url) : null;
      if (read) offSitemapPages.push({ url, read });
      notInSitemap.push({
        url,
        linkedFrom: values.slice(1).map((v) => v.slice(5)).slice(0, 5),
        finalStatus: result.response?.status ?? null,
        softError,
        ...(read ? { title: read.title } : {}),
      });
      await sleep(DELAY_MS);
    }
  }
  await Promise.all(Array.from({ length: CONCURRENCY }, gapWorker));

  // One step further: addresses that only those off-sitemap pages link to.
  // Checked that they load; their own links aren't read (that would be step three, four, …).
  const known = new Set([...listed, ...linkedFrom.keys()]);
  const secondStep = new Map<string, { url: string; from: (LinkAnchor & { page: string })[] }>();
  for (const { url: page, read } of offSitemapPages) {
    for (const link of read.links) {
      const key = pageKey(link);
      if (known.has(key) || isListingPage(link)) continue;
      if (!secondStep.has(key)) secondStep.set(key, { url: link, from: [] });
      const entry = secondStep.get(key)!;
      if (entry.from.length < 5) entry.from.push(...(read.anchors ?? []).filter((a) => pageKey(a.url) === key).slice(0, 1).map((a) => ({ ...a, page })));
    }
  }
  const secondTargets = [...secondStep.values()].slice(0, MAX_SECOND_STEP);
  let nextSecond = 0;
  let secondChecked = 0;
  async function secondWorker() {
    while (nextSecond < secondTargets.length && Date.now() - started <= budgetMs) {
      const target = secondTargets[nextSecond];
      nextSecond += 1;
      const result = await fetchWithChain(target.url);
      const ok = result.response?.status === 200;
      const body = ok ? await result.response!.text().catch(() => "") : "";
      if (!ok) await result.response?.body?.cancel().catch(() => undefined);
      secondChecked += 1;
      notInSitemap.push({
        url: target.url,
        linkedFrom: [...new Set(target.from.map((f) => f.page))],
        finalStatus: result.response?.status ?? null,
        softError: softErrorOf(body),
        from: target.from,
      });
      await sleep(DELAY_MS);
    }
  }
  await Promise.all(Array.from({ length: CONCURRENCY }, secondWorker));

  // PDFs, images and documents on the site itself: each address checked once.
  const filesFrom = new Map<string, { page: string; anchor: LinkAnchor }[]>();
  for (const page of [...crawled.map((p) => ({ url: p.finalUrl, files: p.files })), ...offSitemapPages.map((p) => ({ url: p.url, files: p.read.files }))])
    for (const anchor of page.files ?? []) filesFrom.set(anchor.url, [...(filesFrom.get(anchor.url) ?? []), { page: page.url, anchor }]);
  for (const page of crawled) delete page.files;
  const fileTargets = [...filesFrom.keys()].slice(0, MAX_FILES);
  const deadFiles: DeadExternalLink[] = [];
  let filesChecked = 0;
  let filesUnverified = 0;
  let nextFile = 0;
  async function fileWorker() {
    while (nextFile < fileTargets.length && Date.now() - started <= budgetMs) {
      const url = fileTargets[nextFile];
      nextFile += 1;
      const result = await fetchWithChain(url);
      await result.response?.body?.cancel().catch(() => undefined);
      const status = result.response?.status ?? 0;
      filesChecked += 1;
      if (status === 404 || status === 410) {
        const from = filesFrom.get(url)!;
        deadFiles.push({ url, why: status === 404 ? "not-found" : "gone", pages: from.length, from: from.slice(0, 5).map(({ page, anchor }) => ({ page, text: anchor.text, area: anchor.area, ...(anchor.context ? { context: anchor.context } : {}) })) });
      } else if (status < 200 || status >= 400) filesUnverified += 1;
      await sleep(DELAY_MS);
    }
  }
  await Promise.all(Array.from({ length: CONCURRENCY }, fileWorker));

  // Links to other websites: each address checked once, whichever pages carry it.
  const externalFrom = new Map<string, { page: string; anchor: LinkAnchor }[]>();
  for (const page of [...crawled.map((p) => ({ url: p.finalUrl, external: p.external })), ...offSitemapPages.map((p) => ({ url: p.url, external: p.read.external }))])
    for (const anchor of page.external ?? []) externalFrom.set(anchor.url, [...(externalFrom.get(anchor.url) ?? []), { page: page.url, anchor }]);
  for (const page of crawled) delete page.external;
  const externalTargets = [...externalFrom.keys()].slice(0, MAX_EXTERNAL);
  const dead: DeadExternalLink[] = [];
  let externalChecked = 0;
  let unverified = 0;
  let nextExternal = 0;
  async function externalWorker() {
    while (nextExternal < externalTargets.length && Date.now() - started <= budgetMs) {
      const url = externalTargets[nextExternal];
      nextExternal += 1;
      const verdict = await checkExternal(url);
      externalChecked += 1;
      if (verdict === "unknown") unverified += 1;
      else if (verdict !== "ok") {
        const from = externalFrom.get(url)!;
        dead.push({ url, why: verdict, pages: from.length, from: from.slice(0, 5).map(({ page, anchor }) => ({ page, text: anchor.text, area: anchor.area, ...(anchor.context ? { context: anchor.context } : {}) })) });
      }
    }
  }
  // Different websites each time, so more at once is still polite.
  await Promise.all(Array.from({ length: CONCURRENCY * 2 }, externalWorker));

  // Every cap that cut something short, so the report can say so.
  const limitsHit: string[] = [];
  if (secondStep.size > MAX_SECOND_STEP)
    limitsHit.push(`Pages outside your sitemap link to ${secondStep.size} more addresses; we checked the first ${MAX_SECOND_STEP}, so broken links among the other ${secondStep.size - MAX_SECOND_STEP} aren't reported.`);
  else if (secondChecked < secondTargets.length)
    limitsHit.push(`We ran out of time checking links on pages outside your sitemap: ${secondChecked} of ${secondTargets.length} checked, so broken links among the rest aren't reported.`);
  if (filesFrom.size > MAX_FILES)
    limitsHit.push(`Your pages link to ${filesFrom.size} PDFs, images and documents; we checked the first ${MAX_FILES}, so dead ones among the other ${filesFrom.size - MAX_FILES} aren't reported.`);
  else if (filesChecked < fileTargets.length)
    limitsHit.push(`We ran out of time checking links to PDFs, images and documents: ${filesChecked} of ${fileTargets.length} checked, so dead ones among the rest aren't reported.`);
  if (externalFrom.size > MAX_EXTERNAL)
    limitsHit.push(`Your pages link to ${externalFrom.size} addresses on other websites; we checked the first ${MAX_EXTERNAL}, so dead links among the other ${externalFrom.size - MAX_EXTERNAL} aren't reported.`);
  else if (externalChecked < externalTargets.length)
    limitsHit.push(`We ran out of time checking links to other websites: ${externalChecked} of ${externalTargets.length} checked, so dead links among the rest aren't reported.`);
  const manyExternal = crawled.filter((p) => p.overLimit?.external);
  if (manyExternal.length)
    limitsHit.push(`${manyExternal.length === 1 ? "1 page has" : `${manyExternal.length} pages have`} more than ${MAX_EXTERNAL_PER_PAGE} links to other websites; we checked the first ${MAX_EXTERNAL_PER_PAGE} on each (${manyExternal.slice(0, 3).map((p) => p.finalUrl).join(", ")}${manyExternal.length > 3 ? ", …" : ""}).`);
  if (sitemaps.urls.length > MAX_URLS) limitsHit.push(`Your sitemap lists ${sitemaps.urls.length} addresses; we checked the first ${MAX_URLS}.`);
  if ((stoppedBecause as TechnicalCrawl["stoppedBecause"]) === "time") limitsHit.push(`We ran out of time and checked ${crawled.length} of the ${entries.length} sitemap addresses.`);
  if (sitemaps.capped)
    limitsHit.push(`Your site has more than ${MAX_CHILD_SITEMAPS} sitemap files; we read the first ${MAX_CHILD_SITEMAPS}.`);
  if (slashVariants.length < variantTargets.length)
    limitsHit.push(`We ran out of time testing addresses with and without the final "/": ${slashVariants.length} of ${variantTargets.length} pages tested.`);
  if (linkedFrom.size > MAX_SITEMAP_GAPS)
    limitsHit.push(`Your pages link to ${linkedFrom.size} addresses that aren't in your sitemap; we checked the first ${MAX_SITEMAP_GAPS}, so broken links among the other ${linkedFrom.size - MAX_SITEMAP_GAPS} aren't reported.`);
  else if (notInSitemap.length < gapTargets.length)
    limitsHit.push(`We ran out of time checking addresses that aren't in your sitemap: ${notInSitemap.length} of ${gapTargets.length} checked, so broken links among the rest aren't reported.`);
  const manyLinks = crawled.filter((p) => p.overLimit?.links);
  if (manyLinks.length)
    limitsHit.push(`${manyLinks.length === 1 ? "1 page has" : `${manyLinks.length} pages have`} more than ${MAX_LINKS_PER_PAGE} links; we checked the first ${MAX_LINKS_PER_PAGE} on each (${manyLinks.slice(0, 3).map((p) => p.finalUrl).join(", ")}${manyLinks.length > 3 ? ", …" : ""}).`);
  const manyPictures = crawled.filter((p) => p.imageIssuesOver);
  if (manyPictures.length)
    limitsHit.push(`${manyPictures.length === 1 ? "1 page has" : `${manyPictures.length} pages have`} more than ${IMAGE_ISSUE_LIMIT} pictures with missing or placeholder alt text; the first ${IMAGE_ISSUE_LIMIT} on each are listed (${manyPictures.slice(0, 3).map((p) => p.finalUrl).join(", ")}${manyPictures.length > 3 ? ", …" : ""}).`);
  const longText = crawled.filter((p) => p.overLimit?.textChars);
  if (longText.length)
    limitsHit.push(`${longText.length === 1 ? "1 page is" : `${longText.length} pages are`} longer than we read for the content and spelling checks; we read the first ${MAX_TEXT_CHARS.toLocaleString("en-US")} characters of each (${longText.slice(0, 3).map((p) => p.finalUrl).join(", ")}${longText.length > 3 ? ", …" : ""}).`);

  // Keep how each page links to a bad address (missing, failing, looping or
  // passing through http), and nothing else: the rest would only bloat the audit.
  const bad = new Set(
    [
      ...crawled.filter((p) => p.finalStatus !== 200 || p.softError || p.redirectLoop || insecureHop(p.chain)).map((p) => p.url),
      ...notInSitemap.filter((g) => g.finalStatus !== 200 || g.softError).map((g) => g.url),
    ].map(pageKey),
  );
  // The same for links found on off-sitemap pages: only a bad address keeps its `from`.
  for (const gap of notInSitemap) if (gap.from && gap.finalStatus === 200 && !gap.softError) delete gap.from;
  for (const page of crawled) {
    const kept = (page.anchors ?? []).filter((a) => bad.has(pageKey(a.url)));
    if (kept.length) page.anchors = kept;
    else delete page.anchors;
  }

  return {
    crawledAt: new Date().toISOString(),
    domain,
    homepageChain: homepage.chain,
    robotsTxt: Object.fromEntries(hosts.map((host, i) => [host, robots[i].present])),
    llmsTxt: Object.fromEntries(hosts.map((host, i) => [host, llms[i].present])),
    sitemapsRead: sitemaps.sitemapsRead,
    sitemapErrors: sitemaps.sitemapErrors,
    sitemapUrlCount: sitemaps.urls.length,
    stoppedBecause,
    pages: crawled,
    slashVariants,
    notInSitemap: notInSitemap.sort((a, b) => a.url.localeCompare(b.url)),
    limitsHit,
    external: { found: externalFrom.size, checked: externalChecked, unverified, dead: dead.sort((a, b) => a.url.localeCompare(b.url)) },
    files: { found: filesFrom.size, checked: filesChecked, unverified: filesUnverified, dead: deadFiles.sort((a, b) => a.url.localeCompare(b.url)) },
    offSitemap: { pagesRead: offSitemapPages.length, linksFound: secondStep.size, linksChecked: secondChecked },
    summary: summarize(crawled, domain, slashVariants),
    ms: Date.now() - started,
  };
}
