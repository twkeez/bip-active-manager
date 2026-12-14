import { todayEastern } from "./validate";

/**
 * When a Client Watch status is out of date (Tom, Dec 14, 2026: "Build it
 * all", from the merge plan). Nothing updates a status on its own: a person
 * edits it on the page, or Claude sets it through the connector. So the page
 * dates every status and flags one that is older than the newest log entry,
 * or older than STATUS_STALE_DAYS.
 */
export const STATUS_STALE_DAYS = 14;

export type StatusFreshness =
  | { state: "none" }
  | { state: "current" }
  | { state: "out_of_date"; reason: string };

/** Whole days from one YYYY-MM-DD to another. */
function daysFrom(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T12:00:00Z`) - Date.parse(`${from}T12:00:00Z`)) / 86_400_000);
}

/**
 * statusSetAt: when the current status was set (a timestamp). lastLogDate: the
 * newest log entry's date (YYYY-MM-DD). Compared as Eastern calendar dates, so
 * a log entry from the same day as the status doesn't count as newer.
 */
export function statusFreshness(
  statusSetAt: string | null,
  lastLogDate: string | null,
  now: Date = new Date(),
): StatusFreshness {
  if (!statusSetAt) return { state: "none" };
  const setDay = todayEastern(new Date(statusSetAt));
  if (lastLogDate && lastLogDate > setDay) {
    return { state: "out_of_date", reason: "There's a newer log entry than the status." };
  }
  const age = daysFrom(setDay, todayEastern(now));
  if (age > STATUS_STALE_DAYS) {
    return { state: "out_of_date", reason: `The status is ${age} days old.` };
  }
  return { state: "current" };
}
