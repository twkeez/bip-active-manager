"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { ArrowLeft, Download, FileText, Loader2, Play } from "lucide-react";
import { StatTile, StatTiles } from "@/components/ui/stat-tile";
import { crawlLimits, notChecked, technicalFindings } from "@/lib/website-audit/findings";
import { AI_PLATFORMS, PLATFORM_LABEL } from "@/lib/website-audit/platforms";
import { practiceMatchProblems } from "@/lib/website-audit/practice-match";
import { promotedServicesWithoutPage } from "@/lib/website-audit/services";
import { realTypos } from "@/lib/website-audit/typos";
import { isCanadian } from "@/lib/website-audit/site-location";
import { PRACTICE_TYPE_LABEL } from "@/lib/website-audit/practice-type";
import {
  AUDIT_STAGES,
  type AiVisibilityResults,
  type AuditStage,
  type AuthorityResults,
  type CitabilityScore,
  type CompetitorResults,
  type ContentResults,
  type WebsiteAuditRow,
  type TechnicalCrawl,
} from "@/lib/website-audit/types";

const STAGE_LABEL: Record<AuditStage, { title: string; detail: string }> = {
  authority: {
    title: "Authority & reviews",
    detail: "Backlinks and DataForSEO rank for the site and any competitors; the Google listing's rating, review count and 20 newest reviews. A few cents; up to 3 minutes.",
  },
  competitors: {
    title: "Reviews vs. competitors",
    detail: "Google Maps searches from the practice's listing: nearby vets, plus dedicated groomers, boarders, daycares or trainers for any of those the practice offers. Ratings and review counts side by side. About 1¢; seconds. Run after Authority & reviews.",
  },
  "ai-visibility": {
    title: "AI visibility",
    detail: "Asks ChatGPT, Gemini, Perplexity, Claude, Google AI Overview and AI Mode up to 18 questions (7 about finding a vet, one per service page up to 8, and 3 everyday pet-care questions), and checks DataForSEO's database of observed AI answers. About 7¢ a question; up to 4 minutes, and run again if it says answers are missing.",
  },
  content: {
    title: "Content, trust signals & score",
    detail: "Claude reads every real page (doctors, services, hours, booking, prices, accreditations, FAQs, blog posts, typos, a recommended H1), then writes the differentiators, positioning and ranked fix list from the whole audit. Then the citability score. About 40¢; up to 3 minutes. Run after the other steps.",
  },
  crawl: { title: "Technical crawl", detail: "Every sitemap URL on both hosts, plus pages the site links to but leaves out of its sitemap: status, redirects, titles, H1s, canonicals, schema. Free." },
};

const num = (n: number | null) => (n == null ? "—" : n.toLocaleString());

const money = (usd: number) => (usd < 1 ? `${Math.max(1, Math.round(usd * 100))}¢` : `$${usd.toFixed(2)}`);
/** What six AI tools cost per question, from the audits run so far ($1.19 for 17 questions, $1.68 for 24). */
const AI_COST_PER_QUESTION = 0.07;

/**
 * What pressing a step's button will cost, said on the button itself. `paid`
 * steps spend prepaid credits (DataForSEO or the Anthropic API); a step that
 * costs a dollar or more asks before it runs again.
 */
function stageCost(stage: AuditStage, audit: WebsiteAuditRow): { label: string; paid: boolean; note?: string; confirm?: string } {
  const done = audit.stage_status?.[stage]?.status === "done";
  if (stage === "crawl") return { label: "Free", paid: false };
  if (stage === "authority") return { label: "about 4¢", paid: true, note: "DataForSEO credits." };
  if (stage === "competitors") return { label: "about 1¢", paid: true, note: "DataForSEO credits." };
  if (stage === "ai-visibility") {
    const v = audit.results.aiVisibility;
    const asked = v?.prompts.length ?? 18;
    if (v && !v.complete) {
      const left = v.missing ?? 0;
      return { label: `up to ${money((left / 6) * AI_COST_PER_QUESTION)}`, paid: true, note: `DataForSEO credits. Only asks for the ${left} answers that are still missing.` };
    }
    const cost = v?.costUsd ?? asked * AI_COST_PER_QUESTION;
    return {
      label: `about ${money(cost)}`,
      paid: true,
      note: done
        ? `DataForSEO credits. This is the most expensive step: running it again asks all ${asked} questions again and pays the full amount again. Only needed when you want fresh AI answers.`
        : `DataForSEO credits. The most expensive step: about ${asked} questions to six AI tools, at roughly 7¢ a question.`,
      confirm: done
        ? `Run AI visibility again?\n\nThis asks all ${asked} questions again and costs about ${money(cost)} in DataForSEO credits.\n\nNothing else in the audit needs it: the report, the score and the worklist all use the answers you already have${v ? ` from ${new Date(v.ranAt).toLocaleDateString()}` : ""}.`
        : undefined,
    };
  }
  // Content: pages that haven't changed since they were last read aren't read (or charged) again.
  if (audit.results.content) {
    return {
      label: "0¢ to about 30¢",
      paid: true,
      note: "Anthropic (Claude) credits. Pages that haven't changed since they were last read are free. Only changed pages and a new plan are charged, and nothing at all if nothing changed.",
    };
  }
  return { label: "about 25–30¢", paid: true, note: "Anthropic (Claude) credits. The first reading of every page, plus the plan." };
}

function CompetitorsPanel({ c }: { c: CompetitorResults }) {
  return (
    <section className="space-y-3">
      <h2 className="text-sm font-semibold text-bip-text">Reviews vs. competitors</h2>
      <p className="text-xs text-bip-muted">
        This practice: {c.you.rating != null ? `${c.you.rating.toFixed(1)}★` : "no rating"} from {num(c.you.reviewCount)} reviews · Google categories:{" "}
        {c.you.categories.join(", ") || "none"}
      </p>
      {c.comparisons.map((comp) => (
        <div key={comp.service} className="overflow-x-auto rounded-xl border border-bip-border bg-bip-card">
          <p className="px-4 pt-3 text-sm font-semibold text-bip-text">
            {comp.label} <span className="font-normal text-bip-muted">· Google Maps search “{comp.search}”</span>
          </p>
          {comp.offeredBecause.length > 0 && <p className="px-4 text-xs text-bip-muted">Offered because: {comp.offeredBecause.join(" · ")}</p>}
          {comp.service !== "vet" && (
            <p className="px-4 text-xs text-bip-muted">
              {comp.yourPosition ? `This practice shows up #${comp.yourPosition}.` : "This practice isn't in the top 20."} {comp.vetsInResults} other vets in the results.
            </p>
          )}
          {comp.error && <p className="px-4 text-xs text-red-300">{comp.error}</p>}
          <table className="mt-2 w-full min-w-[520px] text-sm">
            <tbody>
              {comp.listings.map((l) => (
                <tr key={`${l.position}-${l.name}`} className="border-t border-bip-border/60">
                  <td className="px-4 py-1.5 text-bip-text">
                    {l.name} {l.isYou && <span className="text-xs text-bip-muted">(this practice)</span>}
                    <span className="block text-xs text-bip-muted">{[l.category, l.domain].filter(Boolean).join(" · ")}</span>
                  </td>
                  <td className="px-4 py-1.5 text-right tabular-nums">{l.miles != null ? `${l.miles} mi` : "—"}</td>
                  <td className="px-4 py-1.5 text-right tabular-nums">{l.rating != null ? `${l.rating.toFixed(1)}★` : "—"}</td>
                  <td className="px-4 py-1.5 text-right tabular-nums">{num(l.reviewCount)}</td>
                </tr>
              ))}
              {comp.listings.length === 0 && !comp.error && (
                <tr className="border-t border-bip-border/60">
                  <td className="px-4 py-1.5 text-xs text-bip-muted">No matching businesses nearby.</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      ))}
      {c.notes.length > 0 && <p className="text-xs text-amber-300">{c.notes.join(" ")}</p>}
    </section>
  );
}

function AuthorityPanel({ a }: { a: AuthorityResults }) {
  const g = a.google;
  const rows = [a.own, ...a.competitors];
  return (
    <section className="space-y-3">
      <h2 className="text-sm font-semibold text-bip-text">Authority &amp; reviews</h2>
      <div className="overflow-x-auto rounded-xl border border-bip-border bg-bip-card">
        <table className="w-full min-w-[560px] text-sm">
          <thead>
            <tr className="border-b border-bip-border text-left text-[11px] uppercase tracking-wide text-bip-muted">
              <th className="px-4 py-2">Website</th>
              <th className="px-4 py-2 text-right">DataForSEO rank (0–1000)</th>
              <th className="px-4 py-2 text-right">Referring domains</th>
              <th className="px-4 py-2 text-right">Backlinks</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={r.domain} className="border-b border-bip-border/60 last:border-0">
                <td className="px-4 py-2 text-bip-text">
                  {r.domain} {i === 0 && <span className="text-xs text-bip-muted">(this practice)</span>}
                  {r.error && <span className="block text-xs text-red-300">{r.error}</span>}
                </td>
                <td className="px-4 py-2 text-right tabular-nums">{num(r.rank)}</td>
                <td className="px-4 py-2 text-right tabular-nums">{num(r.referringDomains)}</td>
                <td className="px-4 py-2 text-right tabular-nums">{num(r.backlinks)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="rounded-xl border border-bip-border bg-bip-card p-4 text-sm">
        <p className="font-semibold text-bip-text">
          Google: {g.rating != null ? `${g.rating.toFixed(1)}★` : "no rating"} from {num(g.reviewCount)} reviews
        </p>
        <p className="text-xs text-bip-muted">
          {g.listingName ? `Listing: ${g.listingName}${g.listingAddress ? `, ${g.listingAddress}` : ""}` : "No listing details."}
          {g.placeSource === "search" && " · Found by searching the practice name and town: check it's the right listing."}
        </p>
        {g.reviewsError && <p className="mt-1 text-xs text-amber-300">{g.reviewsError}</p>}
        {g.reviews.length > 0 && (
          <details className="mt-2">
            <summary className="cursor-pointer text-xs text-bip-muted">The {g.reviews.length} newest reviews</summary>
            <ul className="mt-2 space-y-2">
              {g.reviews.map((r, i) => (
                <li key={i} className="text-xs text-bip-text">
                  <span className="text-bip-muted">
                    {r.rating ?? "?"}★ · {r.date ? new Date(r.date).toLocaleDateString() : "undated"}
                    {r.ownerAnswered ? " · practice replied" : ""}
                  </span>
                  <span className="block">{r.text || "(rating only, no text)"}</span>
                </li>
              ))}
            </ul>
          </details>
        )}
      </div>
      {a.notes.length > 0 && <p className="text-xs text-amber-300">{a.notes.join(" ")}</p>}
    </section>
  );
}

function AiVisibilityPanel({ v }: { v: AiVisibilityResults }) {
  const m = v.mentions;
  const runFor = (promptId: string, platform: string) => v.runs.find((r) => r.promptId === promptId && r.platform === platform && !r.error);
  return (
    <section className="space-y-3">
      <h2 className="text-sm font-semibold text-bip-text">AI visibility</h2>
      {!v.complete && (
        <p className="rounded-lg border border-amber-500/30 bg-amber-500/5 p-3 text-sm text-amber-200">
          {v.missing} answers are still missing{v.errors.length ? ` (${v.errors.join("; ")})` : ""}. Run this step again to fill them in; answers already in are kept.
        </p>
      )}
      <div className="rounded-xl border border-bip-border bg-bip-card">
        <p className="border-b border-bip-border px-4 py-2 text-xs text-bip-muted">
          <span className="font-semibold text-bip-text">Our prompt set:</span> {v.prompts.length} questions asked on{" "}
          {new Date(v.ranAt).toLocaleDateString()}, Google results for {v.location}.
          {v.practiceType && (
            <>
              {" "}
              Questions written for {PRACTICE_TYPE_LABEL[v.practiceType.type]}, because {v.practiceType.because}.
            </>
          )}
        </p>
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-bip-border text-left text-[11px] uppercase tracking-wide text-bip-muted">
              <th className="px-4 py-2">Platform</th>
              <th className="px-4 py-2">Model</th>
              <th className="px-4 py-2 text-right">Answered</th>
              <th className="px-4 py-2 text-right">Cited the site</th>
              <th className="px-4 py-2 text-right">Named the practice</th>
            </tr>
          </thead>
          <tbody>
            {v.platforms.map((p) => (
              <tr key={p.platform} className="border-b border-bip-border/60 last:border-0">
                <td className="px-4 py-2 text-bip-text">{p.label}</td>
                <td className="px-4 py-2 text-xs text-bip-muted">{p.model ?? "—"}</td>
                <td className="px-4 py-2 text-right tabular-nums">{p.promptsAnswered} of {p.promptsRun}</td>
                <td className="px-4 py-2 text-right tabular-nums">{p.promptsCited} of {p.promptsRun}</td>
                <td className="px-4 py-2 text-right tabular-nums">{p.promptsMentioned} of {p.promptsRun}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="rounded-xl border border-bip-border bg-bip-card p-4 text-sm">
        <p className="text-xs text-bip-muted">
          <span className="font-semibold text-bip-text">Observed in AI answers</span> ({m.window}). A different measurement from the prompt set above: don&apos;t add them together.
        </p>
        {m.error ? (
          <p className="mt-1 text-xs text-red-300">{m.error}</p>
        ) : (
          <p className="mt-1 text-bip-text">
            Website cited as a source in {m.citedAsSource.mentions} answers (AI search volume {m.citedAsSource.aiSearchVolume.toLocaleString()}); practice
            named in {m.namedInAnswers.mentions} answers.
          </p>
        )}
        {m.examples.length > 0 && (
          <details className="mt-2 text-xs">
            <summary className="cursor-pointer text-bip-muted">Questions where the site was cited ({m.examples.length})</summary>
            <ul className="mt-1 space-y-1">
              {m.examples.map((e, i) => (
                <li key={i} className="text-bip-text">
                  {e.question} <span className="text-bip-muted">· {e.platform === "google" ? "AI Overview" : e.platform}{e.aiSearchVolume ? ` · ${e.aiSearchVolume}/mo` : ""}{e.citedUrl ? ` · ${e.citedUrl.split("#")[0]}` : ""}</span>
                </li>
              ))}
            </ul>
          </details>
        )}
      </div>
      {v.topCitedDomains.length > 0 && (
        <p className="text-xs text-bip-muted">
          Other sites AI cited most: {v.topCitedDomains.slice(0, 10).map((d) => `${d.domain} (${d.answers})`).join(", ")}
        </p>
      )}
      <details className="rounded-xl border border-bip-border bg-bip-card">
        <summary className="cursor-pointer p-4 text-sm font-semibold text-bip-text">Every prompt ({v.prompts.length})</summary>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[760px] text-xs">
            <thead>
              <tr className="border-y border-bip-border text-left text-bip-muted">
                <th className="px-3 py-2">Prompt</th>
                {AI_PLATFORMS.map((p) => (
                  <th key={p} className="px-2 py-2 text-center">{PLATFORM_LABEL[p].replace("Google ", "")}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {v.prompts.map((prompt) => (
                <tr key={prompt.id} className="border-b border-bip-border/50">
                  <td className="px-3 py-1.5 text-bip-text">
                    {prompt.text} <span className="text-bip-muted">({prompt.kind})</span>
                  </td>
                  {AI_PLATFORMS.map((p) => {
                    const r = runFor(prompt.id, p);
                    const mark = !r ? "…" : !r.answered ? "–" : r.cited && r.mentioned ? "cited + named" : r.cited ? "cited" : r.mentioned ? "named" : "no";
                    return (
                      <td key={p} title={r?.answerExcerpt ?? ""} className={`px-2 py-1.5 text-center ${r?.cited || r?.mentioned ? "text-emerald-300" : "text-bip-muted"}`}>
                        {mark}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
          <p className="px-3 py-2 text-[11px] text-bip-muted">– no answer shown (e.g. Google showed no AI Overview) · … not asked yet · hover a cell for the start of the answer</p>
        </div>
      </details>
    </section>
  );
}

function ScorePanel({ s }: { s: CitabilityScore }) {
  return (
    <section className="space-y-2 rounded-xl border border-bip-border bg-bip-card p-4">
      <div className="flex items-baseline gap-3">
        <p className="text-3xl font-bold text-bip-text">{s.total}</p>
        <p className="text-sm text-bip-muted">/ 100 citability · {s.band}</p>
      </div>
      <p className="text-xs text-bip-muted">
        How ready the website is to be cited: worked out from the crawl, authority and content results, not by AI. Bands: Limited 0–44, Developing 45–64, Established 65–79, Strong 80–100.
      </p>
      <div className="space-y-1.5">
        {s.subScores.map((p) => (
          <details key={p.key} className="rounded-lg border border-bip-border/60 px-3 py-2 text-sm">
            <summary className="flex cursor-pointer justify-between gap-3 text-bip-text">
              <span>{p.label}</span>
              <span className="tabular-nums text-bip-muted">
                {p.points} / {p.weight}
              </span>
            </summary>
            <ul className="mt-1 space-y-0.5 text-xs text-bip-muted">
              {p.details.map((d) => (
                <li key={d}>{d}</li>
              ))}
            </ul>
          </details>
        ))}
      </div>
    </section>
  );
}

function Evidence({ items }: { items: { source: string; quote: string }[] }) {
  if (!items.length) return null;
  return (
    <ul className="mt-1 space-y-0.5 text-[11px] text-bip-muted">
      {items.map((e, i) => (
        <li key={i}>
          <span className="break-all">{e.source}</span>: “{e.quote}”
        </li>
      ))}
    </ul>
  );
}

function ContentPanel({ c, crawl }: { c: ContentResults; crawl?: TechnicalCrawl }) {
  const site = c.site;
  const doctors = new Map<string, string>();
  for (const p of c.pages) for (const d of p.doctors) if (!doctors.has(d.name)) doctors.set(d.name, `${d.credentials ?? "no credentials shown"}${d.hasBio ? ", has a bio" : ""}${d.school ? `, ${d.school}${d.year ? ` ${d.year}` : ""}` : ""}`);
  // A mistake is listed only if the crawl's copy of the page shows those words.
  const crawled = new Map((crawl?.pages ?? []).map((p) => [p.finalUrl, p]));
  const typos = c.pages.flatMap((p) => realTypos(p.typos, crawled.get(p.url)).map((t) => ({ ...t, url: p.url })));
  const accreditations = [...new Set(c.pages.flatMap((p) => p.accreditations))];
  const prices = [...new Set(c.pages.flatMap((p) => p.pricesShown))];
  return (
    <section className="space-y-3">
      <h2 className="text-sm font-semibold text-bip-text">Content &amp; messaging</h2>
      <div className="rounded-xl border border-bip-border bg-bip-card p-4 text-sm">
        <p className="text-xs uppercase tracking-wide text-bip-muted">Proposed positioning</p>
        <p className="mt-1 text-bip-text">{site.positioningLine}</p>
        <p className="mt-3 text-xs uppercase tracking-wide text-bip-muted">Proposed homepage H1</p>
        <p className="mt-1 font-semibold text-bip-text">{site.homepageH1}</p>
      </div>
      <div className="rounded-xl border border-bip-border bg-bip-card p-4 text-sm">
        <p className="font-semibold text-bip-text">What to lead with</p>
        <ul className="mt-2 space-y-2">
          {site.differentiators.map((d) => (
            <li key={d.title}>
              <span className="font-medium text-bip-text">{d.title}.</span> <span className="text-bip-muted">{d.detail}</span>
              <Evidence items={d.evidence} />
            </li>
          ))}
        </ul>
      </div>
      <div className="rounded-xl border border-bip-border bg-bip-card p-4 text-sm">
        <p className="font-semibold text-bip-text">What to fix, in order</p>
        <ol className="mt-2 space-y-2">
          {site.fixes.map((f) => (
            <li key={f.rank}>
              <span className="font-medium text-bip-text">
                {f.rank}. {f.fix}
              </span>{" "}
              <span className="text-xs text-bip-muted">({f.area.replace("_", " ")})</span>
              {f.steps && f.steps.length > 0 && (
                <ol className="mt-0.5 list-decimal pl-5 text-bip-text">
                  {f.steps.map((step) => (
                    <li key={step}>{step}</li>
                  ))}
                </ol>
              )}
              <p className="text-bip-muted">{f.whyItMatters}</p>
              <Evidence items={f.evidence} />
            </li>
          ))}
        </ol>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="rounded-xl border border-bip-border bg-bip-card p-4 text-xs">
          <p className="text-sm font-semibold text-bip-text">Doctors ({doctors.size})</p>
          <ul className="mt-1 space-y-0.5 text-bip-muted">
            {[...doctors.entries()].map(([name, note]) => (
              <li key={name}>
                <span className="text-bip-text">{name}</span>: {note}
              </li>
            ))}
          </ul>
        </div>
        <div className="rounded-xl border border-bip-border bg-bip-card p-4 text-xs text-bip-muted">
          <p className="text-sm font-semibold text-bip-text">Services &amp; trust</p>
          <p className="mt-1">Named across the site without a page (counted): {promotedServicesWithoutPage(c.pages, new Map((crawl?.pages ?? []).map((p) => [p.finalUrl, p.title ?? ""]))).join(", ") || "none"}</p>
          <p>Menu items going nowhere: {site.menuItemsGoingNowhere.join(", ") || "none"}</p>
          <p>Hours that disagree: {site.hoursContradictions.join("; ") || "none"}</p>
          <p>Accreditations shown: {accreditations.join(", ") || "none"}</p>
          <p>Prices shown: {prices.join("; ") || "none"}</p>
        </div>
      </div>
      {typos.length > 0 && (
        <div className="rounded-xl border border-amber-500/30 bg-amber-500/5 p-4 text-xs">
          <p className="text-sm font-semibold text-bip-text">Typos ({typos.length})</p>
          <ul className="mt-1 space-y-0.5 text-bip-muted">
            {typos.map((t, i) => (
              <li key={i}>
                “{t.text}” → “{t.suggestion}” ({t.where}, <span className="break-all">{t.url}</span>)
              </li>
            ))}
          </ul>
        </div>
      )}
      <details className="rounded-xl border border-bip-border bg-bip-card">
        <summary className="cursor-pointer p-4 text-sm font-semibold text-bip-text">Current vs recommended H1, every page ({c.pages.length})</summary>
        <table className="w-full text-xs">
          <tbody>
            {c.pages.map((p) => (
              <tr key={p.url} className="border-t border-bip-border/50 align-top">
                <td className="max-w-[240px] break-all px-3 py-1.5 text-bip-muted">{new URL(p.url).pathname}</td>
                <td className="px-3 py-1.5 text-bip-muted">{p.currentH1 ?? "(none)"}</td>
                <td className="px-3 py-1.5 text-bip-text">
                  {p.recommendedH1}
                  {p.secondaryLine && <span className="block text-bip-muted">{p.secondaryLine}</span>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
      <p className="text-[11px] text-bip-muted">
        Pages read by {c.pageModel}; strategy by {c.siteModel}; {new Date(c.ranAt).toLocaleString()}.
        {c.pagesReused != null &&
          ` Last run: ${c.pagesReused} of ${c.pages.length} page readings kept from before (those pages hadn't changed), ${c.siteReused ? "plan kept too" : "new plan written"}; it cost ${c.costUsd > 0 ? money(c.costUsd) : "nothing"}.`}
      </p>
    </section>
  );
}

const toneClass = { bad: "border-red-500/30 bg-red-500/5", warn: "border-amber-500/30 bg-amber-500/5", good: "border-emerald-500/30 bg-emerald-500/5" };

export default function WebsiteAuditView({ audit }: { audit: WebsiteAuditRow }) {
  const router = useRouter();
  const [running, setRunning] = useState<AuditStage | null>(null);
  const [error, setError] = useState<string | null>(null);
  const t = audit.results.technical;
  const mismatch = practiceMatchProblems(audit, audit.results);

  async function run(stage: AuditStage) {
    setRunning(stage);
    setError(null);
    try {
      const response = await fetch(`/api/website-audits/${audit.id}/stages/${stage}`, { method: "POST" });
      const payload = (await response.json().catch(() => ({}))) as { error?: string };
      if (!response.ok) throw new Error(payload.error ?? `The step failed (${response.status}).`);
      router.refresh();
    } catch (runError) {
      setError(runError instanceof Error ? runError.message : "The step failed.");
    } finally {
      setRunning(null);
    }
  }

  return (
    <div className="mx-auto w-full max-w-6xl space-y-6 p-6">
      <Link href="/website-audits" className="inline-flex items-center gap-1 text-sm text-bip-muted hover:text-bip-text">
        <ArrowLeft size={14} /> All audits
      </Link>
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-bip-text">{audit.practice_name}</h1>
          <p className="text-sm text-bip-muted">
            {audit.domain} · {[audit.city, audit.state].filter(Boolean).join(", ")}
            {isCanadian(audit.city, audit.state) && <span className="font-medium text-amber-300"> (Canada: run separately, the AI step asks from the US)</span>} · started{" "}
            {new Date(audit.created_at).toLocaleDateString()}
            {Number(audit.dataforseo_cost_usd) > 0 && ` · DataForSEO so far $${Number(audit.dataforseo_cost_usd).toFixed(2)}`}
            {Number(audit.ai_cost_usd) > 0 && ` · Claude $${Number(audit.ai_cost_usd).toFixed(2)}`}
          </p>
        </div>
        <div className="flex gap-2">
          {/* A client gets the highlights and nothing else; the full audit and the worklist are ours. */}
          {audit.results.score && audit.client_id != null && (
            <a
              href={`/website-audit-print/${audit.id}?for=highlights`}
              target="_blank"
              rel="noreferrer"
              title="The only copy for the client: what's working, with no website findings or fix lists"
              className="inline-flex items-center gap-1.5 rounded-md bg-bip-accent px-3 py-1.5 text-sm font-medium text-white hover:opacity-90"
            >
              <FileText size={14} /> Client highlights
            </a>
          )}
          {audit.results.score && audit.client_id == null && (
            <a
              href={`/website-audit-print/${audit.id}?for=prospect`}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 rounded-md bg-bip-accent px-3 py-1.5 text-sm font-medium text-white hover:opacity-90"
            >
              <FileText size={14} /> Prospect report (PDF)
            </a>
          )}
          {audit.results.score && audit.client_id != null && (
            <a
              href={`/website-audit-print/${audit.id}?for=client`}
              target="_blank"
              rel="noreferrer"
              title="Internal, not for the client: the score, the action plan and every website finding"
              className="inline-flex items-center gap-1.5 rounded-md border border-bip-border px-3 py-1.5 text-sm text-bip-text hover:bg-bip-card"
            >
              <FileText size={14} /> Full audit (internal)
            </a>
          )}
          {audit.results.score && (
            <a
              href={`/website-audit-print/${audit.id}?for=team`}
              target="_blank"
              rel="noreferrer"
              title="Internal, not for the client: every job, with where on the page it is"
              className="inline-flex items-center gap-1.5 rounded-md border border-bip-border px-3 py-1.5 text-sm text-bip-text hover:bg-bip-card"
            >
              <FileText size={14} /> Team worklist (internal)
            </a>
          )}
          <a href={`/api/website-audits/${audit.id}/json`} className="inline-flex items-center gap-1.5 rounded-md border border-bip-border px-3 py-1.5 text-sm text-bip-text hover:bg-bip-card">
            <Download size={14} /> JSON
          </a>
          {t && (
            <a href={`/api/website-audits/${audit.id}/csv`} className="inline-flex items-center gap-1.5 rounded-md border border-bip-border px-3 py-1.5 text-sm text-bip-text hover:bg-bip-card">
              <Download size={14} /> Crawl CSV
            </a>
          )}
        </div>
      </header>

      {mismatch.length > 0 && (
        <div className="rounded-xl border border-red-500/40 bg-red-500/10 p-4 text-sm">
          <p className="font-semibold text-bip-text">This audit may be mixing up different practices</p>
          <ul className="mt-1 list-disc space-y-0.5 pl-5 text-bip-text">
            {mismatch.map((m) => (
              <li key={m.what}>{m.detail}</li>
            ))}
          </ul>
          <p className="mt-2 text-xs text-bip-muted">
            Running the steps again won&apos;t fix it: this audit always checks {audit.domain}. Correct the client record if it&apos;s wrong, then start a
            new audit from the <Link href="/website-audits" className="underline">Website &amp; AI Audit</Link> page, which fills in the client&apos;s current
            website, town and listing. Don&apos;t send this one.
          </p>
        </div>
      )}

      <section className="space-y-2">
        {AUDIT_STAGES.map((stage) => {
          const state = audit.stage_status?.[stage];
          const cost = stageCost(stage, audit);
          return (
            <div key={stage} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-bip-border bg-bip-card p-4">
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold text-bip-text">{STAGE_LABEL[stage].title}</p>
                <p className="text-xs text-bip-muted">{STAGE_LABEL[stage].detail}</p>
                <p className="mt-1 text-xs">
                  <span className={`font-semibold ${cost.paid ? "text-amber-500" : "text-emerald-500"}`}>
                    {cost.paid ? `Costs ${cost.label} each time you press the button.` : "Free: run it as often as you like."}
                  </span>{" "}
                  {cost.note && <span className="text-bip-muted">{cost.note}</span>}
                </p>
                {state && (
                  <p className={`mt-1 text-xs ${state.status === "failed" ? "text-red-300" : "text-bip-muted"}`}>
                    {state.status === "done" ? "Done" : state.status === "failed" ? `Failed: ${state.error}` : "Running"} ·{" "}
                    {new Date(state.at).toLocaleString()}
                  </p>
                )}
              </div>
              <button
                type="button"
                disabled={running !== null}
                onClick={() => {
                  // A step that costs real money to repeat asks first.
                  if (cost.confirm && !window.confirm(cost.confirm)) return;
                  void run(stage);
                }}
                className="inline-flex items-center gap-1.5 rounded-md bg-bip-accent px-3 py-1.5 text-sm font-medium text-white hover:opacity-90 disabled:opacity-60"
              >
                {running === stage ? <Loader2 size={14} className="animate-spin" /> : <Play size={14} />}
                {running === stage ? "Running… (up to 5 minutes)" : `${state?.status === "done" ? "Run again" : "Run"} · ${cost.paid ? cost.label : "free"}`}
              </button>
            </div>
          );
        })}
        {error && <p className="rounded-xl border border-red-500/20 bg-red-500/10 p-3 text-sm text-red-300">{error}</p>}
      </section>

      {audit.results.score && <ScorePanel s={audit.results.score} />}
      {audit.results.content && <ContentPanel c={audit.results.content} crawl={audit.results.technical} />}
      {audit.results.aiVisibility && <AiVisibilityPanel v={audit.results.aiVisibility} />}
      {audit.results.competitors && <CompetitorsPanel c={audit.results.competitors} />}
      {audit.results.authority && <AuthorityPanel a={audit.results.authority} />}

      {t && (
        <>
          <StatTiles>
            <StatTile label="Sitemap URLs" value={String(t.summary.totalUrls)} sub={Object.entries(t.summary.byHost).map(([h, n]) => `${n} ${h}`).join(" · ")} />
            <StatTile label="Distinct pages" value={String(t.summary.uniquePages)} />
            <StatTile label="Tag pages" value={String(t.summary.tagPages)} />
            <StatTile label="Crawled" value={new Date(t.crawledAt).toLocaleDateString()} sub={`${Math.round(t.ms / 1000)}s`} />
          </StatTiles>

          <section className="space-y-2">
            <h2 className="text-sm font-semibold text-bip-text">Technical findings</h2>
            {technicalFindings(t).map((f) => (
              <div key={f.text} className={`rounded-lg border p-3 text-sm text-bip-text ${toneClass[f.tone]}`}>
                {f.text}
                {f.fix && <p className="mt-1 text-xs text-bip-muted">How to fix: {f.fix}</p>}
                {f.details && f.details.length > 0 && (
                  <details className="mt-1 text-xs text-bip-muted">
                    <summary className="cursor-pointer">Which ones ({f.details.length})</summary>
                    <ul className="mt-1 space-y-1">
                      {f.details.map((d, i) => (
                        <li key={i} className="break-all">
                          {d.title && <span className="text-bip-text">{d.title} </span>}
                          {d.url ? (
                            <a href={d.url} target="_blank" rel="noreferrer" className="text-bip-text underline">
                              {d.url}
                            </a>
                          ) : (
                            <span className="text-bip-text">{d.label}</span>
                          )}
                          {d.note && ` · ${d.note}`}
                          {d.items?.map((item) => (
                            <span key={item} className="block pl-4">
                              {item}
                            </span>
                          ))}
                          {d.linkedFrom && d.linkedFrom.length > 0 && <span className="block pl-4">Linked from: {d.linkedFrom.join(" · ")}</span>}
                        </li>
                      ))}
                    </ul>
                  </details>
                )}
              </div>
            ))}
            {(() => {
              const limits = crawlLimits(t);
              return (
                <div className={`rounded-lg border p-3 text-xs text-bip-muted ${limits.hit.length ? toneClass.warn : "border-bip-border"}`}>
                  {limits.hit.length > 0 ? (
                    <>
                      <p className="font-semibold text-bip-text">Cut short on this run, so some problems may be missing:</p>
                      <ul className="list-disc pl-4">
                        {limits.hit.map((l) => (
                          <li key={l}>{l}</li>
                        ))}
                      </ul>
                    </>
                  ) : (
                    <p>{limits.recorded ? "Nothing was cut short on this run." : "This crawl ran before limits were recorded; re-run it to see whether anything was cut short."}</p>
                  )}
                  <p className="mt-1 font-semibold text-bip-text">Not checked, or not certain:</p>
                  <ul className="list-disc pl-4">
                    {notChecked(t).map((l) => (
                      <li key={l}>{l}</li>
                    ))}
                  </ul>
                </div>
              );
            })()}
          </section>

          <details className="rounded-xl border border-bip-border bg-bip-card">
            <summary className="cursor-pointer p-4 text-sm font-semibold text-bip-text">Every URL ({t.pages.length})</summary>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[900px] text-xs">
                <thead>
                  <tr className="border-y border-bip-border text-left uppercase tracking-wide text-bip-muted">
                    <th className="px-3 py-2">URL</th>
                    <th className="px-3 py-2">Status</th>
                    <th className="px-3 py-2">Title</th>
                    <th className="px-3 py-2">H1s</th>
                    <th className="px-3 py-2">Canonical</th>
                    <th className="px-3 py-2">Schema</th>
                    <th className="px-3 py-2 text-right">Words</th>
                  </tr>
                </thead>
                <tbody>
                  {t.pages.map((p) => (
                    <tr key={p.url} className="border-b border-bip-border/50 align-top">
                      <td className="max-w-[280px] break-all px-3 py-1.5 text-bip-text">{p.url}</td>
                      <td className="px-3 py-1.5 text-bip-muted">
                        {p.redirectLoop ? "loop" : p.chain.map((h) => h.status).join(" → ")}
                      </td>
                      <td className="px-3 py-1.5 text-bip-muted">{p.title ? `${p.titleLength} chars` : "—"}</td>
                      <td className="px-3 py-1.5 text-bip-muted">{p.h1s.length}</td>
                      <td className="px-3 py-1.5 text-bip-muted">{p.canonical ? (p.canonicalMatches ? "matches" : "differs") : "none"}</td>
                      <td className="px-3 py-1.5 text-bip-muted">{p.schemaTypes.slice(0, 3).join(", ") || "—"}</td>
                      <td className="px-3 py-1.5 text-right text-bip-muted">{p.wordCount}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </details>
        </>
      )}
    </div>
  );
}
