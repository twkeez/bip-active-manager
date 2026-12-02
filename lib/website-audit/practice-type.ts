import type { TechnicalCrawl } from "@/lib/website-audit/types";

// What kind of practice this is, so the AI questions ask for what its clients
// ask for. A house-call vet is never the answer to "animal hospital near me",
// and an emergency hospital is never the answer to "vet accepting new patients".
//
// Decided from what the practice says about itself in the places it chose its
// words most carefully: its name, and its homepage title and description. Body
// text is not used: most general hospitals mention emergencies and cats somewhere.

export const PRACTICE_TYPES = ["general", "mobile", "emergency", "urgent_care", "cat"] as const;
export type PracticeType = (typeof PRACTICE_TYPES)[number];

export const PRACTICE_TYPE_LABEL: Record<PracticeType, string> = {
  general: "a general practice",
  mobile: "a house-call (mobile) practice",
  emergency: "an emergency hospital",
  urgent_care: "an urgent care practice",
  cat: "a cats-only practice",
};

export type PracticeTypeFinding = {
  type: PracticeType;
  /** Plain words for the report: what made us decide. */
  because: string;
};

const MOBILE = /\b(mobile\s+vet\w*|house[\s-]?calls?|in[\s-]home\s+(vet\w*|pet\s+care)|at[\s-]home\s+(vet\w*|pet\s+care)|vet\w*\s+(comes|come|brought)\s+to\s+you|brings?\s+the\s+vet\s+to\s+you|home\s+visit\s+vet\w*)\b/i;
const URGENT = /\burgent\s+care\b/i;
const EMERGENCY = /\b(emergency|critical\s+care|animal\s+er|pet\s+er|veterinary\s+er)\b/i;
const ALL_HOURS = /\b(24[\s-]?(hours?|hr|\/\s?7)|open\s+24|after[\s-]hours)\b/i;
/** "Maple Street Animal Hospital & Urgent Care" is a general hospital that also takes urgent cases. */
const HOSPITAL_AND = /\b(hospital|clinic)\s*(&|and|\+)\s*(urgent\s+care|emergency)/i;
const CAT = /\b(cats?|feline)\b/i;
const CAT_ONLY = /\b(cats?[\s-]only|feline[\s-]only|only\s+cats|exclusively\s+(for\s+)?(cats|feline)|just\s+for\s+cats)\b/i;
const OTHER_ANIMALS = /\b(pets?|animals?|dogs?|canine|companion)\b/i;

const quote = (text: string, match: RegExp) => `"${(match.exec(text)?.[0] ?? "").trim()}"`;

/** The homepage as the crawl read it: the shortest address that answered. */
function homepage(crawl: TechnicalCrawl | undefined) {
  const ok = (crawl?.pages ?? []).filter((p) => p.finalStatus === 200 && !p.softError);
  return ok.sort((a, b) => new URL(a.finalUrl).pathname.length - new URL(b.finalUrl).pathname.length)[0] ?? null;
}

export function detectPracticeType(practiceName: string, crawl: TechnicalCrawl | undefined): PracticeTypeFinding {
  const name = practiceName.trim();
  const home = homepage(crawl);
  const headline = [home?.title, home?.metaDescription].filter(Boolean).join(" · ");

  // The name first: it is the practice's own one-line description of itself.
  if (MOBILE.test(name)) return { type: "mobile", because: `its name says ${quote(name, MOBILE)}` };
  const alsoAHospital = HOSPITAL_AND.test(name);
  if (URGENT.test(name) && !alsoAHospital) return { type: "urgent_care", because: `its name says ${quote(name, URGENT)}` };
  if (EMERGENCY.test(name) && !alsoAHospital) return { type: "emergency", because: `its name says ${quote(name, EMERGENCY)}` };
  if (CAT.test(name) && !OTHER_ANIMALS.test(name)) return { type: "cat", because: `its name says ${quote(name, CAT)} and no other animal` };

  // Then the homepage's title and description.
  if (MOBILE.test(headline)) return { type: "mobile", because: `its homepage title or description says ${quote(headline, MOBILE)}` };
  if (CAT_ONLY.test(headline)) return { type: "cat", because: `its homepage title or description says ${quote(headline, CAT_ONLY)}` };
  // "Emergency" alone is on many general hospitals' titles; with round-the-clock hours it is what they are.
  if (!alsoAHospital && home?.title && EMERGENCY.test(home.title) && ALL_HOURS.test(headline)) {
    return { type: "emergency", because: `its homepage title says ${quote(home.title, EMERGENCY)} and ${quote(headline, ALL_HOURS)}` };
  }
  if (!alsoAHospital && home?.title && URGENT.test(home.title)) return { type: "urgent_care", because: `its homepage title says ${quote(home.title, URGENT)}` };

  if (alsoAHospital) return { type: "general", because: `its name says it is a hospital that also offers ${quote(name, HOSPITAL_AND).replace(/^"[^&+]*?(&|and|\+)\s*/i, '"')}` };
  return {
    type: "general",
    because: home
      ? "nothing in its name or its homepage title and description says it is a house-call, emergency, urgent care or cats-only practice"
      : "the homepage couldn't be read, so only its name was checked",
  };
}
