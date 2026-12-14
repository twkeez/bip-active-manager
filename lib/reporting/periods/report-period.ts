import type { MonthKey } from "@/lib/reporting/monthly";
import { monthPeriod, previousPeriod, quarterPeriod, settleDate, type ReportPeriod } from "./dates";

/**
 * Which stored period a client's report shows.
 *
 * Every client is reported by calendar month unless set to quarterly (Tom, Dec
 * 14 2026: "Calendar month", then "Add quarterly"). The setting lives on the
 * client (clients.report_cadence). A quarterly client's report for a month is
 * the quarter that month falls in, and it is due in the quarter's last month
 * (March, June, September, December).
 */

export type ReportCadence = "month" | "quarter";
export const REPORT_CADENCES: ReportCadence[] = ["month", "quarter"];
export const CADENCE_LABELS: Record<ReportCadence, string> = { month: "Monthly", quarter: "Quarterly" };

/** The stored value, or monthly when it is anything else (including not set). */
export function parseCadence(value: unknown): ReportCadence {
  return value === "quarter" ? "quarter" : "month";
}

const MONTH_NAMES = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

function parts(month: MonthKey): { year: number; month1: number } {
  return { year: Number(month.slice(0, 4)), month1: Number(month.slice(5, 7)) };
}

/** The period a report for `month` covers: that month, or the quarter it falls in. */
export function periodForMonth(month: MonthKey, cadence: ReportCadence): ReportPeriod {
  const { year, month1 } = parts(month);
  return cadence === "quarter" ? quarterPeriod(year, Math.floor((month1 - 1) / 3) + 1) : monthPeriod(year, month1);
}

/** Whether a report is due for `month`: every month, or a quarter's last month. */
export function isReportDue(month: MonthKey, cadence: ReportCadence): boolean {
  return cadence === "month" || parts(month).month1 % 3 === 0;
}

/** The month a quarterly client's next report is due, from `month` on: "December". */
export function nextQuarterEndName(month: MonthKey): string {
  const { month1 } = parts(month);
  return MONTH_NAMES[Math.ceil(month1 / 3) * 3 - 1];
}

/** "November 2026", or "Q4 2026 (October to December)". */
export function periodTitle(period: ReportPeriod): string {
  const year = Number(period.start.slice(0, 4));
  const first = MONTH_NAMES[Number(period.start.slice(5, 7)) - 1];
  if (period.kind === "month") return `${first} ${year}`;
  const last = MONTH_NAMES[Number(period.end.slice(5, 7)) - 1];
  return `${period.label.slice(5)} ${year} (${first} to ${last})`;
}

/** "October 2026" or "Q3 2026": what the report compares against. */
export function previousTitle(period: ReportPeriod): string {
  const previous = previousPeriod(period);
  return previous.kind === "month" ? periodTitle(previous) : `${previous.label.slice(5)} ${previous.start.slice(0, 4)}`;
}

/** "Dec 5, 2026": a calendar date, written the way the team reads it. */
export function shortCalendarDate(date: string): string {
  const [y, m, d] = date.split("-").map(Number);
  return `${MONTH_NAMES[m - 1].slice(0, 3)} ${d}, ${y}`;
}

export type PeriodTiming =
  | { state: "open"; settles: string }
  | { state: "settling"; settles: string }
  | { state: "settled"; settles: string };

/**
 * Where the period stands on `today` (Eastern calendar date): still running,
 * closed but not yet settled (pulled on the 5th), or settled and due to be
 * stored.
 */
export function periodTiming(period: ReportPeriod, today: string): PeriodTiming {
  const settles = settleDate(period);
  if (today <= period.end) return { state: "open", settles };
  if (today < settles) return { state: "settling", settles };
  return { state: "settled", settles };
}
