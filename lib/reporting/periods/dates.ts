// Reporting periods: whole calendar months and quarters (Tom, Dec 14 2026:
// "Calendar month", then "Add quarterly"). No any-date ranges.
//
// Each period is pulled once, after it has closed and Google's numbers have
// settled, and stored. "Settled" is the 5th of the month after the period ends:
// Search Console publishes final numbers about two to three days late, and GA4
// can take a day or two to finish processing. Google Ads keeps crediting
// conversions to the day of the click after that, so its numbers are "as of"
// the day they were pulled.
//
// All dates here are calendar dates (YYYY-MM-DD), not instants. Google applies
// each account's own time zone to them (GA4 property, Ads account; Search
// Console is always Pacific time), which is what its own screens show for the
// same dates.

export type PeriodKind = "month" | "quarter";

export type ReportPeriod = {
  kind: PeriodKind;
  /** First day, YYYY-MM-DD. */
  start: string;
  /** Last day, YYYY-MM-DD (inclusive). */
  end: string;
  /** "2026-11" or "2026-Q3". */
  label: string;
};

/** Day of the following month on which a closed period is pulled. */
export const SETTLE_DAY = 5;
/** Closed months kept pulled: enough for this month's report and its comparison, plus one. */
export const MONTHS_KEPT = 3;
/** Closed quarters kept pulled: the latest and the one it is compared against. */
export const QUARTERS_KEPT = 2;

const pad = (n: number) => String(n).padStart(2, "0");
const iso = (year: number, month1: number, day: number) => `${year}-${pad(month1)}-${pad(day)}`;
/** Days in a month, month1 = 1..12. */
const daysIn = (year: number, month1: number) => new Date(Date.UTC(year, month1, 0)).getUTCDate();

/** A month by year and month (1..12); months outside 1..12 roll over. */
export function monthPeriod(year: number, month1: number): ReportPeriod {
  const d = new Date(Date.UTC(year, month1 - 1, 1));
  const y = d.getUTCFullYear();
  const m = d.getUTCMonth() + 1;
  return { kind: "month", start: iso(y, m, 1), end: iso(y, m, daysIn(y, m)), label: `${y}-${pad(m)}` };
}

/** A quarter by year and quarter (1..4); quarters outside 1..4 roll over. */
export function quarterPeriod(year: number, quarter: number): ReportPeriod {
  const index = year * 4 + (quarter - 1);
  const y = Math.floor(index / 4);
  const q = (index % 4) + 1;
  const firstMonth = (q - 1) * 3 + 1;
  const lastMonth = firstMonth + 2;
  return { kind: "quarter", start: iso(y, firstMonth, 1), end: iso(y, lastMonth, daysIn(y, lastMonth)), label: `${y}-Q${q}` };
}

/** The period of the same kind just before this one. */
export function previousPeriod(period: ReportPeriod): ReportPeriod {
  const year = Number(period.start.slice(0, 4));
  const month1 = Number(period.start.slice(5, 7));
  return period.kind === "month" ? monthPeriod(year, month1 - 1) : quarterPeriod(year, Math.floor((month1 - 1) / 3));
}

/** The calendar date on which this period may be pulled: the 5th of the month after it ends. */
export function settleDate(period: ReportPeriod): string {
  const year = Number(period.end.slice(0, 4));
  const month1 = Number(period.end.slice(5, 7));
  const next = monthPeriod(year, month1 + 1);
  return `${next.start.slice(0, 8)}${pad(SETTLE_DAY)}`;
}

/**
 * The periods to have stored on `today` (a YYYY-MM-DD calendar date in
 * Eastern time): the newest MONTHS_KEPT months and QUARTERS_KEPT quarters
 * whose settle date has arrived. Newest first within each kind.
 */
export function periodsDue(today: string): ReportPeriod[] {
  const year = Number(today.slice(0, 4));
  const month1 = Number(today.slice(5, 7));
  const months: ReportPeriod[] = [];
  for (let back = 1; months.length < MONTHS_KEPT && back < 24; back += 1) {
    const period = monthPeriod(year, month1 - back);
    if (settleDate(period) <= today) months.push(period);
  }
  const quarters: ReportPeriod[] = [];
  const currentQuarter = Math.floor((month1 - 1) / 3) + 1;
  for (let back = 1; quarters.length < QUARTERS_KEPT && back < 12; back += 1) {
    const period = quarterPeriod(year, currentQuarter - back);
    if (settleDate(period) <= today) quarters.push(period);
  }
  return [...months, ...quarters];
}

/** Today's calendar date in Eastern time, where the team works. */
export function todayEastern(now: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/New_York",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}
