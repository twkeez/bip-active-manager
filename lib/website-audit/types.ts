import type { ImageIssue } from "@/lib/website-audit/image-alt";
import type { PageAreas } from "@/lib/website-audit/page-areas";
import type { PracticeTypeFinding } from "@/lib/website-audit/practice-type";
// The Website, SEO & AI Search Audit's results: one JSON document per run
// (website_audits.results), filled section by section as each step runs.

export type RedirectHop = { url: string; status: number };

/** "redirect-loop": the site's own "SELF-REDIRECT LOOP DETECTED" page; "server-error": a PHP error or backtrace. */
export type SoftError = "redirect-loop" | "server-error";

export type CrawlPage = {
  /** As listed in the sitemap. */
  url: string;
  host: string;
  sitemap: string;
  chain: RedirectHop[];
  redirectLoop: boolean;
  finalUrl: string;
  /** null for a redirect loop, 0 when the request failed. */
  finalStatus: number | null;
  error: string | null;
  archiveType: "tag" | "category" | "author" | null;
  /** Answered 200 but the page is a server error message (see crawl.ts softErrorOf). */
  softError: SoftError | null;
  title: string | null;
  titleLength: number;
  metaDescription: string | null;
  metaDescriptionLength: number;
  h1s: string[];
  h2Count: number;
  wordCount: number;
  canonical: string | null;
  canonicalMatches: boolean | null;
  canonicalMatchesIgnoringSlash: boolean | null;
  schemaTypes: string[];
  hreflang: string[];
  robotsMeta: string | null;
  https: boolean;
  hasViewport: boolean;
  /** Visible text, for the content pass. */
  text: string;
  navLinks: { text: string; href: string }[];
  /**
   * The words in the page's shared parts (top bar, phone menu, footer; 3,000
   * characters kept of each) and its content headings in order, so a finding
   * can say where on the page it is. Crawls from December 2, 2026 on.
   */
  areas?: PageAreas;
  headings?: string[];
  /**
   * Pictures whose alt text is absent or not a description (40 kept per page),
   * and how many pictures the page shows. Crawls from December 2, 2026 on.
   */
  imageCount?: number;
  imageIssues?: ImageIssue[];
  /** Set when the page had more problem pictures than are kept: how many it had. */
  imageIssuesOver?: number;
  /** Links to other pages on the same site (absolute, no #fragment). */
  links: string[];
  /**
   * How this page links to addresses that turned out to fail or redirect badly:
   * the link's words, the address as written, and where on the page it sits.
   * Only those links are kept (crawls before 2026-11-09 have none).
   */
  anchors?: LinkAnchor[];
  /** Set only when the page had more than the crawl keeps: its links (200 kept) and text characters (12,000 kept). */
  overLimit?: { links?: number; textChars?: number; external?: number };
  /** Links to other websites. Only held while the crawl runs: checked, then dropped (see TechnicalCrawl.external). */
  external?: LinkAnchor[];
  /** Links to the site's own PDFs, images and other files. Also only held while the crawl runs (see TechnicalCrawl.files). */
  files?: LinkAnchor[];
};

/** A link to another website that is certainly dead: its page is gone, or the whole site no longer exists. */
export type DeadExternalLink = {
  url: string;
  why: "not-found" | "gone" | "no-site";
  /** How many of the site's pages carry it, and up to 5 of them with the link's words and place. */
  pages: number;
  from: { page: string; text: string; area: LinkAnchor["area"]; context?: string }[];
};

/** `context`: the sentence or list item around the link, so it can be searched for on the page (crawls from 2026-11-11). */
/** `area`: "menu" is the bar at the top of the page; "mobile_menu" the slide-out phone menu (crawls from December 2, 2026 on). */
export type LinkAnchor = { url: string; href: string; text: string; area: "menu" | "mobile_menu" | "footer" | "body"; context?: string };

export type CrawlSummary = {
  domain: string;
  totalUrls: number;
  byHost: Record<string, number>;
  statusCounts: Record<string, number>;
  tagPages: number;
  categoryPages: number;
  authorPages: number;
  redirected: number;
  redirectLoops: string[];
  serverErrors: string[];
  /** Answer 200 OK but show an error message instead of the page. */
  softErrors: string[];
  notFound: string[];
  fetchErrors: string[];
  pagesOk: number;
  missingCanonical: number;
  canonicalMismatch: number;
  withSchema: number;
  schemaTypes: string[];
  noH1: number;
  multipleH1: number;
  repeatedH1OnPage: string[];
  duplicateH1AcrossPages: { h1: string; pages: number }[];
  missingTitle: number;
  missingMetaDescription: number;
  noViewport: number;
  notHttps: number;
  noindex: string[];
  helloWorldInSitemap: boolean;
  thinPages: number;
  /** Distinct pages after redirects (the bare and www copies of a page count once). */
  uniquePages: number;
  missingCanonicalUrls: string[];
  /** A redirect hop that drops from https to http. */
  insecureRedirects: string[];
  /** The same page with the trailing slash added or removed. */
  slashVariants: {
    checked: number;
    /** A redirect loop, or a 200 whose page is the site's redirect-loop error. */
    loops: string[];
    /** A 200 whose page is some other server error. */
    broken: string[];
    /** Answers 200 with the real page at both addresses: two copies of one page. */
    duplicates: string[];
    insecure: string[];
  };
};

export type SlashVariantCheck = {
  pageUrl: string;
  variantUrl: string;
  chain: RedirectHop[];
  loop: boolean;
  finalStatus: number | null;
  softError: SoftError | null;
};

export type TechnicalCrawl = {
  crawledAt: string;
  domain: string;
  homepageChain: RedirectHop[];
  robotsTxt: Record<string, boolean>;
  llmsTxt: Record<string, boolean>;
  sitemapsRead: string[];
  sitemapErrors: string[];
  sitemapUrlCount: number;
  stoppedBecause: "done" | "time" | "limit";
  pages: CrawlPage[];
  slashVariants: SlashVariantCheck[];
  /** Pages the site links to that its sitemap leaves out. */
  notInSitemap: SitemapGap[];
  /**
   * Every cap this crawl hit, in plain English ("Your sitemap lists 812
   * addresses; we checked the first 500."). Empty when nothing was cut short.
   * Crawls before 2026-11-11 don't have it.
   */
  limitsHit?: string[];
  /**
   * Links to other websites (crawls from 2026-11-11). `unverified` sites
   * refused or timed out on our crawler (Facebook and the like do), so those
   * links are neither confirmed nor reported.
   */
  external?: { found: number; checked: number; unverified: number; dead: DeadExternalLink[] };
  /** Links to the site's own PDFs, images and documents (crawls from 2026-11-11). `unverified`: the server gave an error other than "not found". */
  files?: { found: number; checked: number; unverified: number; dead: DeadExternalLink[] };
  /** Pages outside the sitemap whose own links were read too, and how many new addresses those led to (crawls from 2026-11-11). */
  offSitemap?: { pagesRead: number; linksFound: number; linksChecked: number };
  summary: CrawlSummary;
  ms: number;
};

export type SitemapGap = {
  url: string;
  /** Up to 5 pages that link to it. */
  linkedFrom: string[];
  finalStatus: number | null;
  softError: SoftError | null;
  /** The page's title, when it loaded and was read (crawls from 2026-11-11). */
  title?: string | null;
  /**
   * Set when the only pages linking here are themselves outside the sitemap,
   * so their links aren't in `pages`: the link's words and place on each.
   */
  from?: (LinkAnchor & { page: string })[];
};

/** DataForSEO's backlink summary for one domain. `rank` is DataForSEO's own 0–1000 scale, not "Domain Rating". */
export type DomainAuthority = {
  domain: string;
  error: string | null;
  rank: number | null;
  referringDomains: number | null;
  backlinks: number | null;
  spamScore: number | null;
};

export type AuthorityResults = {
  checkedAt: string;
  own: DomainAuthority;
  competitors: DomainAuthority[];
  google: {
    placeId: string | null;
    /** Where the listing id came from; "search" means confirm the listing name below is right. */
    placeSource: "client record" | "search" | null;
    listingName: string | null;
    listingAddress: string | null;
    /** The website the listing links to (audits before 2026-10-29 don't have it). */
    listingWebsite?: string | null;
    rating: number | null;
    reviewCount: number | null;
    /** The newest reviews, without reviewer names. */
    reviews: { rating: number | null; text: string | null; date: string | null; ownerAnswered: boolean }[];
    reviewsError: string | null;
  };
  notes: string[];
  costUsd: number;
};

export type SideService = "grooming" | "boarding" | "daycare" | "training";

/** One business on Google Maps near the practice. */
export type CompetitorListing = {
  name: string;
  domain: string | null;
  category: string | null;
  rating: number | null;
  reviewCount: number | null;
  /** Straight-line miles from the practice. */
  miles: number | null;
  /** Position in Google's list for the search. */
  position: number;
  /** One of the practice's own listings (e.g. a separate grooming listing). */
  isYou: boolean;
};

/** The practice against the businesses a pet owner sees on one Google Maps search near it. */
export type ServiceComparison = {
  service: "vet" | SideService;
  label: string;
  search: string;
  /** Why we think the practice offers this side service: where the word appears. Empty for "vet". */
  offeredBecause: string[];
  /** The practice's first listing in the results, when it shows up at all. */
  yourPosition: number | null;
  /** Other vets for "vet"; businesses dedicated to the service otherwise. */
  listings: CompetitorListing[];
  /** Results that were vets (side services only): they offer it too but aren't dedicated. */
  vetsInResults: number;
  error: string | null;
};

export type CompetitorResults = {
  ranAt: string;
  /** The practice's own Google listing: where the searches were made from. */
  you: { name: string | null; rating: number | null; reviewCount: number | null; categories: string[]; latitude: number; longitude: number };
  comparisons: ServiceComparison[];
  notes: string[];
  costUsd: number;
};

export type AiPlatform = "ai_overview" | "ai_mode" | "chatgpt" | "gemini" | "perplexity" | "claude";

export type AiPrompt = { id: string; kind: "local" | "service" | "informational"; text: string };

/** One prompt asked of one platform. */
export type PromptRun = {
  promptId: string;
  platform: AiPlatform;
  /** False when the platform gave no answer (e.g. Google showed no AI Overview). */
  answered: boolean;
  cited: boolean;
  ownCitations: number;
  ownUrls: string[];
  /** The practice named in the answer text. */
  mentioned: boolean;
  citedDomains: string[];
  answerExcerpt: string;
  error: string | null;
};

export type PlatformSummary = {
  platform: AiPlatform;
  label: string;
  model: string | null;
  promptsPlanned: number;
  promptsRun: number;
  promptsAnswered: number;
  promptsCited: number;
  promptsMentioned: number;
  citations: number;
};

type MentionTotals = { mentions: number; aiSearchVolume: number; byPlatform: Record<string, number>; error: string | null };

/** DataForSEO's LLM Mentions database: observed answers, not our prompts. */
export type MentionsDatabase = {
  window: string;
  /** Answers citing the practice's website as a source. */
  citedAsSource: MentionTotals;
  /** Answers naming the practice. */
  namedInAnswers: MentionTotals;
  examples: { platform: string; question: string; answerExcerpt: string; citedUrl: string | null; aiSearchVolume: number | null }[];
  error: string | null;
};

export type AiVisibilityResults = {
  ranAt: string;
  profile: "consumer" | "economy";
  /** Google location used for AI Overview and AI Mode. */
  location: string;
  /** The kind of practice the local questions were chosen for, and why. Absent on audits from before December 2026 (general questions). */
  practiceType?: PracticeTypeFinding;
  prompts: AiPrompt[];
  runs: PromptRun[];
  /** Model (or source) used per platform, for the methodology appendix. */
  models: Partial<Record<AiPlatform, string>>;
  platforms: PlatformSummary[];
  mentions: MentionsDatabase;
  topCitedDomains: { domain: string; answers: number }[];
  /** False while some prompt/platform pairs are still unanswered (run the step again). */
  complete: boolean;
  missing: number;
  errors: string[];
  costUsd: number;
};

export type PageType = "home" | "service" | "team" | "about" | "blog_post" | "other";

/** What Claude read on one page (Section 4). Every item is as written on that page. */
export type PageContent = {
  url: string;
  pageType: PageType;
  doctors: { name: string; credentials: string | null; hasBio: boolean; school: string | null; year: string | null }[];
  servicesNamed: string[];
  hours: string | null;
  booking: string | null;
  emergencyReferral: string | null;
  paymentInfo: string | null;
  pricesShown: string[];
  accreditations: string[];
  hasFaq: boolean;
  /** Blog posts only. */
  blog: { questionHeading: boolean; authorNamed: string | null; dateShown: string | null; linksToServicePage: boolean } | null;
  typos: { text: string; suggestion: string; where: string }[];
  currentH1: string | null;
  recommendedH1: string;
  /** An existing tagline kept as a line under the new H1. */
  secondaryLine: string | null;
  error: string | null;
  /**
   * A fingerprint of exactly what Claude was shown for this page (the page as
   * crawled, the instructions and the model). The same fingerprint next time
   * means the same page, so the reading is kept instead of paid for again.
   */
  readOf?: string;
};

/** Each claim cites what supports it: a page URL or a review. */
export type Evidence = { source: string; quote: string };

export type SiteContent = {
  differentiators: { title: string; detail: string; evidence: Evidence[] }[];
  positioningLine: string;
  homepageH1: string;
  /**
   * fix: the goal in one sentence. steps: what to do and who does it (audits
   * before 2026-10-28 have none). Evidence on a data point is a plain sentence.
   */
  fixes: { rank: number; fix: string; steps?: string[]; whyItMatters: string; evidence: Evidence[]; area: string }[];
  servicesWithoutPage: string[];
  menuItemsGoingNowhere: string[];
  hoursContradictions: string[];
  error: string | null;
};

export type ContentResults = {
  ranAt: string;
  pageModel: string;
  siteModel: string;
  pages: PageContent[];
  site: SiteContent;
  costUsd: number;
  /** Pages whose earlier reading was kept because the page hadn't changed (runs from 2026-11-11). */
  pagesReused?: number;
  /** True when the plan and strengths were kept too: nothing they're written from had changed. */
  siteReused?: boolean;
  /** Fingerprint of everything the plan was written from. */
  siteOf?: string;
};

export type SubScore = {
  key: string;
  label: string;
  weight: number;
  points: number;
  /** What earned or lost points, in plain English, each traceable to the results. */
  details: string[];
};

export type CitabilityScore = {
  computedAt: string;
  total: number;
  band: string;
  subScores: SubScore[];
  weightsVersion: string;
};

export type AuditResults = {
  technical?: TechnicalCrawl;
  authority?: AuthorityResults;
  competitors?: CompetitorResults;
  aiVisibility?: AiVisibilityResults;
  content?: ContentResults;
  score?: CitabilityScore;
};

export const AUDIT_STAGES = ["crawl", "authority", "competitors", "ai-visibility", "content"] as const;
export type AuditStage = (typeof AUDIT_STAGES)[number];

export type StageState = { status: "running" | "done" | "failed"; at: string; error?: string };

export type WebsiteAuditRow = {
  id: number;
  created_at: string;
  created_by: string | null;
  client_id: number | null;
  domain: string;
  practice_name: string;
  city: string | null;
  state: string | null;
  competitors: string[];
  stage_status: Partial<Record<AuditStage, StageState>>;
  results: AuditResults;
  dataforseo_cost_usd: number;
  ai_cost_usd: number;
  score: number | null;
};
