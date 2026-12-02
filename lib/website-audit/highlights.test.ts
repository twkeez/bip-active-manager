import { describe, expect, it } from "vitest";
import {
  backedByLine,
  checkedStrengths,
  clientDetail,
  clientPositioningLine,
  countWord,
  examplePrompt,
  farEnoughApart,
  highlightsNotReady,
  nearbyComparison,
} from "@/lib/website-audit/highlights";
import type { AiPrompt, AuditResults, PromptRun } from "@/lib/website-audit/types";

const about = "Locally owned and serving Powder Springs since 2001. We are a family, non-corporate practice.";
const pages: Record<string, string> = { "https://dhah.org/about/": about };
const pageText = (url: string) => pages[url] ?? null;
const reviews = [
  { text: "Dr. Toth sent a written report after the visit with the plan." },
  { text: "They let me wait in the car with my cat." },
];

describe("checkedStrengths (Dallas Highway #8 wording)", () => {
  it("keeps a strength whose quotes are on the page, without the advice", () => {
    const out = checkedStrengths(
      [
        {
          title: "Locally owned, serving the community since 2001",
          detail: "An independent, non-corporate practice. Lead with the 'since 2001' history and the locally owned status.",
          evidence: [{ source: "https://dhah.org/about/", quote: "serving Powder Springs since 2001" }],
        },
      ],
      pageText,
      reviews,
    );
    expect(out).toMatchObject([{ title: "Locally owned, serving the community since 2001", detail: "An independent, non-corporate practice.", backedBy: "website" }]);
  });

  it("drops a strength when a quote isn't really there", () => {
    const out = checkedStrengths(
      [{ title: "Open late", detail: "x", evidence: [{ source: "https://dhah.org/about/", quote: "open until midnight" }] }],
      pageText,
      reviews,
    );
    expect(out).toEqual([]);
  });

  it("drops an 'every visit' claim that only reviews back", () => {
    const out = checkedStrengths(
      [
        {
          title: "A written report and plan after every visit",
          detail: "Clients get a detailed follow-up. Few practices offer this, so put it on the homepage.",
          evidence: [{ source: "review 1", quote: "sent a written report after the visit" }],
        },
      ],
      pageText,
      reviews,
    );
    expect(out).toEqual([]);
  });

  it("drops 'never' sentences and commentary from a reviews-only strength", () => {
    const out = checkedStrengths(
      [
        {
          title: "Low-stress visits for cats",
          detail: "Owners can wait in the car with their cat. So they never sit next to dogs. This is a strong reason for cat owners to choose you.",
          evidence: [{ source: "review 2", quote: "wait in the car with my cat" }],
        },
      ],
      pageText,
      reviews,
    );
    expect(out).toMatchObject([{ title: "Low-stress visits for cats", detail: "Owners can wait in the car with their cat.", backedBy: "reviews" }]);
  });

  it("leaves out strengths about opening hours", () => {
    const out = checkedStrengths(
      [{ title: "Open evenings", detail: "Open until 10 pm.", evidence: [{ source: "https://dhah.org/about/", quote: "since 2001" }] }],
      pageText,
      reviews,
    );
    expect(out).toEqual([]);
  });

  it("says both when the website and reviews back it", () => {
    const out = checkedStrengths(
      [
        {
          title: "Local",
          detail: "Family practice.",
          evidence: [
            { source: "https://dhah.org/about/", quote: "since 2001" },
            { source: "review 1", quote: "written report" },
          ],
        },
      ],
      pageText,
      reviews,
    );
    expect(out[0].backedBy).toBe("both");
    expect(backedByLine("both")).toBe("Your reviews and website back this up.");
    expect(backedByLine("reviews")).toBe("Your Google reviews back this up.");
  });
});

describe("clientDetail", () => {
  it("removes comparisons with other practices", () => {
    expect(clientDetail("Vets explain options. Most practices nearby rush this.")).toBe("Vets explain options.");
  });
});

describe("clientPositioningLine", () => {
  it("hides a line in the practice's voice or with 'every'", () => {
    expect(clientPositioningLine("A Powder Springs practice where our vets take time.")).toBeNull();
    expect(clientPositioningLine("A practice that sends a plan after every visit.")).toBeNull();
    expect(clientPositioningLine("Dallas Highway Animal Hospital is a locally owned Powder Springs practice.")).toBe(
      "Dallas Highway Animal Hospital is a locally owned Powder Springs practice.",
    );
  });
});

describe("examplePrompt", () => {
  const prompts: AiPrompt[] = [
    { id: "s1", kind: "service", text: "dog vaccinations near Powder Springs GA" },
    { id: "s2", kind: "service", text: "pet dental care near Powder Springs GA" },
  ];
  it("prefers a question that included the practice", () => {
    const runs = [{ promptId: "s2", cited: true, mentioned: true }] as PromptRun[];
    expect(examplePrompt(prompts, runs, "service")).toBe("pet dental care near Powder Springs GA");
  });
  it("is null when no question of that kind ran", () => {
    expect(examplePrompt(prompts, [], "local")).toBeNull();
  });
});

describe("farEnoughApart", () => {
  it("compares only with a run four weeks older or more", () => {
    expect(farEnoughApart("2026-11-11T12:00:00Z", "2026-11-09T12:00:00Z")).toBe(false);
    expect(farEnoughApart("2026-11-11T12:00:00Z", "2026-10-10T12:00:00Z")).toBe(true);
    expect(farEnoughApart("2026-11-11T12:00:00Z", null)).toBe(false);
  });
});

describe("highlightsNotReady", () => {
  const ai = { complete: true, missing: 0, errors: [] } as unknown as AuditResults["aiVisibility"];
  const content = {} as AuditResults["content"];
  it("is empty for a finished US audit", () => {
    expect(highlightsNotReady({ city: "Powder Springs", state: "GA", results: { aiVisibility: ai, content } as AuditResults })).toEqual([]);
  });
  it("blocks Q1's audit (#10): Canadian and unfinished", () => {
    const q1 = { complete: false, missing: 36, errors: ["Invalid Field: 'location_name'"] } as unknown as AuditResults["aiVisibility"];
    const reasons = highlightsNotReady({ city: "Oshawa, Ontario, Canada", state: null, results: { aiVisibility: q1, content } as AuditResults });
    expect(reasons.some((r) => r.includes("Canada"))).toBe(true);
    expect(reasons.some((r) => r.includes("36 answers are missing"))).toBe(true);
  });
});

describe("countWord", () => {
  it("spells small counts", () => {
    expect(countWord(6)).toBe("six");
    expect(countWord(4)).toBe("four");
  });
});

describe("the reviews section", () => {
  it("quotes clients only from five-star reviews, once per strength and per review", async () => {
    const { clientWords } = await import("./highlights");
    const strength = (title: string, quotes: [string, number][]) => ({ title, detail: "x", backedBy: "reviews" as const, reviewQuotes: quotes.map(([quote, review]) => ({ quote, review })) });
    const reviews = [{ rating: 5 }, { rating: 3 }, { rating: 5 }];
    const out = clientWords(
      [
        strength("Gentle with nervous cats", [["they were so gentle with our nervous cat Biscuit", 1]]),
        strength("Same-day visits", [["got us in the same day", 2], ["they also saw our other cat the very same morning", 1]]),
        strength("Clear explanations", [["too short", 3], ["the doctor explained every option without rushing us", 3]]),
      ],
      reviews,
    );
    expect(out).toEqual([
      { quote: "they were so gentle with our nervous cat Biscuit", about: "Gentle with nervous cats" },
      { quote: "the doctor explained every option without rushing us", about: "Clear explanations" },
    ]);
  });

  it("counts reviews from the 90 days before the check, and says when there are probably more", async () => {
    const { recentReviews } = await import("./highlights");
    const checked = "2026-12-01T12:00:00.000Z";
    expect(recentReviews([{ date: "2026-11-20T00:00:00.000Z" }, { date: "2026-10-01T00:00:00.000Z" }, { date: "2026-05-01T00:00:00.000Z" }], checked)).toEqual({ count: 2, atLeast: false, newest: "2026-11-20T00:00:00.000Z" });
    expect(recentReviews([{ date: "2026-11-20T00:00:00.000Z" }], checked)?.atLeast).toBe(true);
    expect(recentReviews([{ date: "2026-01-01T00:00:00.000Z" }, { date: null }], checked)).toBeNull();
    expect(recentReviews([{ date: "2026-11-20T00:00:00.000Z" }], null)).toBeNull();
  });

  it("counts the answers that listed a review site among their sources", async () => {
    const { reviewSiteUse } = await import("./highlights");
    const run = (answered: boolean, citedDomains: string[]) => ({ answered, citedDomains });
    expect(
      reviewSiteUse([run(true, ["yelp.com", "example-vet.com"]), run(true, ["maps.google.com", "www.yelp.com"]), run(true, ["notgoogle.com", "petmd.com"]), run(false, ["yelp.com"])]),
    ).toEqual({ answers: 3, citing: 2, sites: ["Yelp", "Google"] });
  });
});

describe("nearbyComparison", () => {
  const vet = (name: string, rating: number | null, reviewCount: number | null, isYou = false) => ({ name, rating, reviewCount, isYou });
  it("says where the rating stands and names the vets with more reviews, most first", () => {
    const out = nearbyComparison({ rating: 4.9, reviewCount: 411 }, [
      vet("Maple Street Vet", 4.7, 1400),
      vet("Oak Hill Animal Clinic", 4.9, 740),
      vet("Riverbend Pet Hospital", 4.6, 1068),
      vet("Small Paws Vet", 4.2, 90),
      vet("Example Animal Hospital", 4.9, 411, true),
    ]);
    expect(out?.count).toBe(4);
    expect(out?.rating).toBe("None of the 4 vets Google Maps shows near you has a higher rating than your 4.9★: you are ahead of 3 and level with the other one.");
    expect(out?.reviews).toBe("Your 411 reviews are more than 1 of them has. The ones with more are Maple Street Vet (1,400), Riverbend Pet Hospital (1,068) and Oak Hill Animal Clinic (740).");
  });
  it("states a comparison that isn't in the practice's favour", () => {
    const out = nearbyComparison({ rating: 4.3, reviewCount: 20 }, [vet("A Vet", 4.8, 300), vet("B Vet", 4.9, 200), vet("C Vet", 4.1, 150), vet("D Vet", 4.7, 100)]);
    expect(out?.rating).toBe("Your 4.3★ rating is higher than 1 of the 4 vets Google Maps shows near you and lower than 3.");
    expect(out?.reviews).toBe("All 4 have more reviews than your 20, led by A Vet (300), B Vet (200) and C Vet (150).");
  });
  it("says so when nobody is ahead", () => {
    const out = nearbyComparison({ rating: 5, reviewCount: 900 }, [vet("A Vet", 4.8, 300), vet("B Vet", 4.9, 200)]);
    expect(out?.rating).toBe("Your 5.0★ rating is higher than all 2 vets Google Maps shows near you.");
    expect(out?.reviews).toBe("Your 900 reviews are more than any of them has.");
  });
  it("is null with nobody to compare against", () => {
    expect(nearbyComparison({ rating: 4.9, reviewCount: 10 }, [vet("Example Animal Hospital", 4.9, 10, true)])).toBeNull();
  });
});
