import type { CheerioAPI } from "cheerio";
import { areaOfElement, areaWords, type PageArea } from "@/lib/website-audit/page-areas";

// Alt text is the sentence a screen reader says in place of a picture, and what
// Google and AI tools read to know what the picture shows. The crawl records the
// pictures whose alt text is absent or plainly not a description, with where on
// the page each one is. It can't tell whether a real-looking description is
// accurate: that takes someone looking at the picture.

/** Problem pictures kept per page. Disclosed in the report and the team guide. */
export const IMAGE_ISSUE_LIMIT = 40;

export type ImageProblem = "missing" | "empty_link" | "placeholder" | "too_short" | "file_name";

export type ImageIssue = {
  /** The picture's address as written on the page (200 characters kept). */
  src: string;
  alt: string | null;
  problem: ImageProblem;
  area: PageArea;
  /** The content heading above it, for a picture in the page's own content. */
  heading?: string;
  /** Named a logo by its file, its class or its alt text. */
  logo?: boolean;
  /** Where it goes when the picture is a link. */
  linkTo?: string;
};

type El = Parameters<typeof areaOfElement>[0];

const squeeze = (s: string) => s.replace(/\s+/g, " ").trim();

/** Words a builder or a hurried upload leaves behind: they describe nothing. */
const PLACEHOLDER = /^(an? )?(image|img|photo|photograph|picture|pic|logo|icon|graphic|banner|slide|slider|hero|thumbnail|thumb|untitled|placeholder|default|spacer|blank|null|undefined|alt|alt ?text|alt ?tag|image ?alt|title|caption|description)( ?\d+)?$/i;
const SAYS_ALT = /\balt[\s-]?(tag|text|attribute)\b/i;
const FILE_NAME = /\.(jpe?g|png|gif|webp|avif|svg|bmp|tiff?)$|^(img|dsc|dscn|pxl|image|screenshot|screen shot|photo)[\s_-]?\d{2,}|^[a-z0-9]+([_-][a-z0-9]+){2,}$/i;

/** What is wrong with this alt text, or null when it reads as a description. */
export function altProblem(alt: string | undefined, soleContentOfLink: boolean): ImageProblem | null {
  if (alt === undefined) return "missing";
  const text = squeeze(alt);
  // Empty alt text is right for a decoration, and wrong for a picture that is a link's only content.
  if (!text) return soleContentOfLink ? "empty_link" : null;
  if (FILE_NAME.test(text)) return "file_name";
  if (PLACEHOLDER.test(text) || SAYS_ALT.test(text)) return "placeholder";
  // An emoji drawn as a picture carries the emoji itself as its alt text, which is right.
  if (/\p{Extended_Pictographic}/u.test(text)) return null;
  if (text.replace(/[^\p{L}\p{N}]/gu, "").length < 3) return "too_short";
  return null;
}

const attr = (el: El, name: string) => (el?.attribs?.[name] ?? "").trim();

/** A tracking pixel or a spacer: nobody sees it, so its alt text doesn't matter. */
function invisible(el: El): boolean {
  if (attr(el, "aria-hidden") === "true" || attr(el, "role") === "presentation" || attr(el, "role") === "none") return true;
  const tiny = (v: string) => /^\d+$/.test(v) && Number(v) <= 2;
  return tiny(attr(el, "width")) || tiny(attr(el, "height")) || /display\s*:\s*none|visibility\s*:\s*hidden/i.test(attr(el, "style"));
}

/** The picture's real address: lazy-loading themes keep it in data-src and put a blank in src. */
function sourceOf(el: El): string {
  const src = attr(el, "data-src") || attr(el, "data-lazy-src") || attr(el, "data-original") || attr(el, "src") || attr(el, "data-srcset").split(/[\s,]+/)[0] || attr(el, "srcset").split(/[\s,]+/)[0] || "";
  return src.startsWith("data:") ? "" : src;
}

/** The pictures on a page with no usable alt text, and how many pictures the page has. */
export function readImageIssues($: CheerioAPI, finalUrl: string): { imageCount: number; imageIssues: ImageIssue[]; imageIssuesOver?: number } {
  let heading: string | undefined;
  let imageCount = 0;
  const issues: ImageIssue[] = [];
  const seen = new Set<string>();
  $("body")
    .find("h1, h2, h3, h4, img")
    .each((_, node) => {
      const el = node as unknown as El;
      const tag = (el?.tagName ?? "").toLowerCase();
      if (tag !== "img") {
        if (areaOfElement(el) === "content") heading = squeeze($(node).text()).slice(0, 120) || heading;
        return;
      }
      if ($(node).closest("noscript, template").length || invisible(el)) return;
      const src = sourceOf(el);
      if (!src) return;
      imageCount += 1;
      const link = $(node).closest("a[href]");
      const soleContent = link.length > 0 && !squeeze(link.text()) && !link.attr("aria-label") && !link.attr("title") && link.find("img").length === 1;
      const problem = altProblem(el?.attribs?.alt, soleContent);
      if (!problem) return;
      const area = areaOfElement(el);
      const alt = el?.attribs?.alt === undefined ? null : squeeze(el.attribs.alt).slice(0, 120);
      // The same picture twice in one part of a page (a slider's copies) is one job.
      const key = `${area}|${src}|${problem}`;
      if (seen.has(key)) return;
      seen.add(key);
      let linkTo: string | undefined;
      if (link.length) {
        try {
          const u = new URL(link.attr("href") ?? "", finalUrl);
          if (/^https?:$/.test(u.protocol)) linkTo = u.toString();
        } catch {
          // Not a usable address: leave it out.
        }
      }
      const logo = /logo/i.test(`${src} ${attr(el, "class")} ${attr(el, "id")} ${alt ?? ""} ${link.attr("class") ?? ""}`);
      issues.push({ src: src.slice(0, 200), alt, problem, area, ...(area === "content" && heading ? { heading } : {}), ...(logo ? { logo: true } : {}), ...(linkTo ? { linkTo } : {}) });
    });
  return { imageCount, imageIssues: issues.slice(0, IMAGE_ISSUE_LIMIT), ...(issues.length > IMAGE_ISSUE_LIMIT ? { imageIssuesOver: issues.length } : {}) };
}

/** "logo.png" from a long address, for someone looking for the picture in the media library. */
export function fileNameOf(src: string): string {
  const path = src.split(/[?#]/)[0];
  const name = decodeURIComponent(path.split("/").filter(Boolean).pop() ?? src);
  return name.length > 60 ? `${name.slice(0, 57)}…` : name;
}

const WHAT: Record<ImageProblem, (i: ImageIssue) => string> = {
  missing: () => "has no alt text at all",
  empty_link: (i) => `is a link${i.linkTo ? ` to ${i.linkTo}` : ""} with empty alt text, so a screen reader announces a link with no name`,
  placeholder: (i) => `has the alt text "${i.alt}", which is a placeholder and not a description`,
  too_short: (i) => `has the alt text "${i.alt}", which is too short to describe anything`,
  file_name: (i) => `has the alt text "${i.alt}", which is a file name and not a description`,
};

/** What the picture is and what is wrong with it, without where: "The logo (logo.png) has the alt text "C", which is…". */
export function describeImageIssue(i: ImageIssue): string {
  return `${i.logo ? "The logo" : "A picture"} (${fileNameOf(i.src)}) ${WHAT[i.problem](i)}`;
}

/** Where on its page: "in the top bar" or "in the page's own content, under the heading "Meet Our Team"". */
export function whereImage(i: ImageIssue): string {
  return i.area === "content" ? `in ${areaWords("content")}${i.heading ? `, under the heading "${i.heading}"` : ", above the first heading"}` : `in ${areaWords(i.area, true)}`;
}
