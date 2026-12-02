import type { CheerioAPI } from "cheerio";
import type { CrawlPage } from "@/lib/website-audit/types";

// Where on a page something is. "In the page text" sends whoever fixes it
// hunting: a misspelled button in the slide-out phone menu can't be seen on a
// desktop screen at all, and it is on every page of the site. The crawl records
// each page's shared parts (top of the page, phone menu, footer) and its
// headings, and `placesOf` turns a quoted phrase into "the phone menu" or
// "the page's own content, under the heading 'Meet Our Team'".

/** Characters kept of each shared part of a page. Disclosed in the team guide. */
export const AREA_TEXT_LIMIT = 3_000;
/** Headings kept per page (h1 to h4, in page order). */
export const HEADING_LIMIT = 80;

export type PageAreas = { header?: string; mobileMenu?: string; footer?: string };
export type PageArea = "header" | "mobile_menu" | "footer" | "content";

type Node = { tagName?: string; attribs?: Record<string, string>; parent?: Node | null };

const names = (el: Node) => `${el.attribs?.id ?? ""} ${el.attribs?.class ?? ""}`;

/**
 * A slide-out menu for phones, by the names site builders and themes give it.
 * Whole names only: builders also put a state such as "hamburger-reverse" on the
 * wrapper around the entire page, and that is not the menu.
 */
const MOBILE = /^(hamburger-?(drawer|menu|nav|panel)|(layout|nav|menu|side|mobile)-?drawer|drawer|off-?canvas([-_].*)?|mobile-?(menu|nav|navigation)([-_].*)?|mm-menu|mmenu([-_].*)?|slide-?(out|in)?-?menu|responsive-?menu([-_].*)?|sidr([-_].*)?)$/i;
const isMobileMenu = (label: string) => label.split(/\s+/).some((name) => MOBILE.test(name));
const FOOTER = /(^|[\s_-])(site-?|main-?|page-?)?footer([\s_-]|$)/i;
/** A <footer> tag that closes a quote, a card or a post, not the site. */
const SMALL_FOOTER = /testimonial|review|quote|card|entry|post|comment|article/i;
/** The site's own top bar. "entry-header" and "card-header" are parts of the content, so only these names count. */
const HEADER = /(^|\s)(site-?header|main-?header|masthead|navbar|top-?bar|dmheader|header-?wrapper|dmflexheadercontainer|flex-header|bi-site-header)(\s|$)/i;
const CONTENT_TAGS = new Set(["main", "article", "blockquote"]);

function hasContentAncestor(el: Node): boolean {
  for (let node = el.parent ?? null; node; node = node.parent ?? null) {
    if (CONTENT_TAGS.has((node.tagName ?? "").toLowerCase()) || (node.attribs?.role ?? "").toLowerCase() === "main") return true;
  }
  return false;
}

/** Which shared part of the page an element sits in, or "content" for the page's own. */
export function areaOfElement(el: Node | null | undefined): PageArea {
  let header = false;
  let insideContent = false;
  for (let node = el; node; node = node.parent ?? null) {
    const tag = (node.tagName ?? "").toLowerCase();
    if (!tag) continue;
    const label = names(node);
    const role = (node.attribs?.role ?? "").toLowerCase();
    // The phone menu wins: builders put it inside the header, or put a copy of the footer links in it.
    if (isMobileMenu(label)) return "mobile_menu";
    if (role === "contentinfo" || FOOTER.test(label)) return "footer";
    // An article's or a testimonial's own <footer> (its tags, its byline) is content.
    if (tag === "footer" && !SMALL_FOOTER.test(label) && !hasContentAncestor(node)) return "footer";
    if (CONTENT_TAGS.has(tag) || role === "main") insideContent = true;
    if (!insideContent && (tag === "header" || tag === "nav" || role === "banner" || role === "navigation" || HEADER.test(label) || /^(site-?|main-?)?header$/i.test(node.attribs?.id ?? ""))) header = true;
  }
  return header ? "header" : "content";
}

const squeeze = (s: string) => s.replace(/\s+/g, " ").trim();

const NOT_TEXT = new Set(["script", "style", "noscript", "svg", "template", "iframe"]);
/** Inside a script, a style sheet or a drawing: not words a visitor reads. */
function notShown(el: Node | null | undefined): boolean {
  for (let node = el; node; node = node.parent ?? null) if (NOT_TEXT.has((node.tagName ?? "").toLowerCase())) return true;
  return false;
}

/**
 * The words in each shared part of the page, and the page's headings in order.
 * Scripts, style sheets and drawings are skipped, as in the crawl's own text copy.
 */
export function readPageAreas($: CheerioAPI): { areas: PageAreas; headings: string[] } {
  const parts: Record<Exclude<PageArea, "content">, string[]> = { header: [], mobile_menu: [], footer: [] };
  // Each stretch of text goes to the area of the element that holds it.
  $("body")
    .find("*")
    .contents()
    .each((_, node) => {
      if (node.type !== "text") return;
      const words = squeeze((node as unknown as { data?: string }).data ?? "");
      if (!words || notShown(node.parent as unknown as Node)) return;
      const area = areaOfElement(node.parent as unknown as Node);
      if (area !== "content") parts[area].push(words);
    });
  const text = (list: string[]) => squeeze(list.join(" ")).slice(0, AREA_TEXT_LIMIT);
  const areas: PageAreas = {};
  if (parts.header.length) areas.header = text(parts.header);
  if (parts.mobile_menu.length) areas.mobileMenu = text(parts.mobile_menu);
  if (parts.footer.length) areas.footer = text(parts.footer);
  const headings = $("h1, h2, h3, h4")
    .filter((_, el) => areaOfElement(el as unknown as Node) === "content")
    .map((_, el) => squeeze($(el).text()).slice(0, 120))
    .get()
    .filter(Boolean)
    .slice(0, HEADING_LIMIT);
  return { areas, headings };
}

const fold = (s: string) => s.replace(/[‘’ʼ]/g, "'").replace(/[“”]/g, '"').replace(/\s+/g, " ").trim().toLowerCase();

function count(hay: string, needle: string): number {
  if (!needle) return 0;
  let n = 0;
  for (let at = hay.indexOf(needle); at >= 0; at = hay.indexOf(needle, at + needle.length)) n += 1;
  return n;
}

export type Place = { area: PageArea; heading?: string };

/** True when the crawl recorded this page's parts (crawls from December 2, 2026 on). */
export const hasAreas = (page: Pick<CrawlPage, "areas" | "headings"> | undefined): boolean => Boolean(page && (page.areas || page.headings));

/**
 * Every part of the page that shows `phrase`: shared parts first, then the
 * page's own content with the heading it sits under. Empty when the page
 * doesn't show it, or when the crawl is from before the parts were recorded.
 */
export function placesOf(page: Pick<CrawlPage, "areas" | "headings"> & { text?: string } | undefined, phrase: string): Place[] {
  if (!page || !hasAreas(page)) return [];
  const needle = fold(phrase);
  if (needle.length < 3) return [];
  const body = fold(page.text ?? "");
  const total = count(body, needle);
  const places: Place[] = [];
  let shared = 0;
  const check = (area: Exclude<PageArea, "content">, words: string | undefined) => {
    const n = count(fold(words ?? ""), needle);
    if (n) places.push({ area });
    shared += n;
  };
  check("mobile_menu", page.areas?.mobileMenu);
  check("header", page.areas?.header);
  check("footer", page.areas?.footer);
  // More copies in the whole page than in its shared parts: it is in the page's own content too.
  if (total > shared || (!places.length && total > 0)) places.push({ area: "content", heading: headingAbove(needle, page) });
  return places;
}

const tight = (s: string) => fold(s).replace(/\s+/g, "");

/** The last content heading before the phrase's appearance in the page's own content. */
function headingAbove(phrase: string, page: Pick<CrawlPage, "areas" | "headings"> & { text?: string }): string | undefined {
  // Spaces are dropped on both sides: the crawl's copy of the page and the parts' copies join neighbouring words differently.
  const body = tight(page.text ?? "");
  const needle = tight(phrase);
  if (!needle) return undefined;
  // Where each shared part sits in the page's text. An appearance inside one is that part's, not the content's.
  const spans: [number, number][] = [];
  for (const words of [page.areas?.mobileMenu, page.areas?.header, page.areas?.footer]) {
    const part = tight(words ?? "");
    if (!part) continue;
    for (let i = body.indexOf(part); i >= 0; i = body.indexOf(part, i + part.length)) spans.push([i, i + part.length]);
  }
  let at = -1;
  for (let i = body.indexOf(needle); i >= 0; i = body.indexOf(needle, i + needle.length)) {
    if (spans.some(([from, to]) => i >= from && i + needle.length <= to)) continue;
    at = i;
    break;
  }
  if (at < 0) return undefined;
  let from = 0;
  let last: string | undefined;
  for (const heading of page.headings ?? []) {
    const pos = body.indexOf(tight(heading), from);
    if (pos < 0) continue;
    if (pos > at) break;
    last = heading;
    from = pos + 1;
  }
  return last;
}

const AREA_WORDS: Record<PageArea, string> = {
  mobile_menu: "the phone menu (the slide-out menu behind the three-line icon; it usually can't be seen on a desktop screen, so look on a phone or a narrow browser window)",
  header: "the top of the page (the bar with the logo and menu)",
  footer: "the footer at the bottom of the page",
  content: "the page's own content",
};
const AREA_SHORT: Record<PageArea, string> = { mobile_menu: "the phone menu", header: "the top bar", footer: "the footer", content: "the page's own content" };

export const areaWords = (area: PageArea, short = false) => (short ? AREA_SHORT[area] : AREA_WORDS[area]);

/** "the phone menu (…), and the page's own content, under the heading "Meet Our Team"". */
export function describePlaces(places: Place[]): string {
  return places
    .map((p) => (p.area === "content" ? `${AREA_WORDS.content}${p.heading ? `, under the heading "${p.heading}"` : ""}` : AREA_WORDS[p.area]))
    .join("; and ");
}
