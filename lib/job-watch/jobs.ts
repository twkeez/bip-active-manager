// Every scheduled job, and how long it can go without a run before that
// counts as "did not run".
//
// Since 2026-09-29 Vercel Cron (vercel.json) runs these on the minute, so a
// threshold is the longest normal gap plus a little slack. (Under GitHub
// Actions they had to be a day or more: it dropped and delayed runs, with gaps
// up to 24.3h on the half-hourly Basecamp watch.)

export type WatchedJob = {
  key: string;
  name: string;
  /** When it is meant to run, in plain words. */
  schedule: string;
  overdueAfterHours: number;
  /** When the job was first scheduled, if after run recording began: it can't be overdue before its first run is due. */
  watchedFrom?: string;
};

export const WATCHED_JOBS: WatchedJob[] = [
  // Once a day at 11:00 UTC (6 AM Eastern in winter, 7 AM in summer) since
  // Dec 14, 2026 (Tom: one morning pull per source is enough). Longest normal
  // gap: 24h; plus two hours of slack.
  { key: "basecamp-watch", name: "Basecamp watch", schedule: "every morning at 6 AM Eastern", overdueAfterHours: 26 },
  { key: "routines", name: "Routines", schedule: "hourly", overdueAfterHours: 3 },
  { key: "ads-sync", name: "Google Ads sync", schedule: "nightly", overdueAfterHours: 26 },
  { key: "social-sync", name: "Social sync", schedule: "nightly", overdueAfterHours: 26 },
  { key: "seo-sync", name: "Search Console sync", schedule: "nightly", overdueAfterHours: 26 },
  { key: "ga4-sync", name: "Google Analytics sync", schedule: "nightly", overdueAfterHours: 26 },
  { key: "gbp-sync", name: "Business Profile sync", schedule: "nightly", overdueAfterHours: 26 },
  // Daily at 09:40 UTC from go-live (Dec 2026): deletes synced copies
  // nothing reads (lib/maintenance/prune.ts). watchedFrom is set to its first
  // scheduled run so it isn't "overdue" before it has had a chance to run.
  {
    key: "prune",
    name: "Database cleanup",
    schedule: "every morning, after the syncs",
    overdueAfterHours: 26,
    watchedFrom: "2026-12-15T09:40:00Z",
  },
  {
    key: "review-alerts",
    name: "Review Pulse alerts",
    schedule: "nightly, after the Business Profile sync",
    overdueAfterHours: 26,
    watchedFrom: "2026-12-11T09:45:00Z",
  },
  // Monthly on the 2nd at 10:30 UTC: a month plus a day of slack.
  {
    key: "review-competitors",
    name: "Review Pulse competitors",
    schedule: "on the 2nd of each month",
    overdueAfterHours: 32 * 24,
    watchedFrom: "2027-01-02T10:30:00Z",
  },
  // Monthly on the 3rd at 10:30 UTC: a month plus a day of slack.
  {
    key: "review-themes",
    name: "Review Pulse themes",
    schedule: "on the 3rd of each month",
    overdueAfterHours: 32 * 24,
    watchedFrom: "2027-01-03T10:30:00Z",
  },
  // Maps rank tracker: its schedule was stopped on 2026-11-25 (Tom: "Kill the
  // maps rank tracker for now"). Its Run now button still works. To turn it
  // back on, restore its line in vercel.json ("40 12 * * *") and this entry:
  // { key: "maps-rank", name: "Maps rank tracker", schedule: "daily check; each client every two weeks", overdueAfterHours: 26 },
  // Hourly 07:05-12:05 UTC on the 1st. Longest normal gap: the 1st at 12:05 to
  // the next 1st at 07:05, 30 days 19h in a 31-day month; plus a day of slack.
  {
    key: "organic-rank",
    name: "Monthly organic rankings",
    schedule: "on the 1st of each month",
    overdueAfterHours: 32 * 24,
    watchedFrom: "2026-12-01T07:00:00Z",
  },
  { key: "master-sheet", name: "Master Sheet roster refresh", schedule: "every morning", overdueAfterHours: 26 },
  // Daily at 11:30 UTC: pulls each settled month and quarter once, for
  // reports (lib/reporting/periods/pull.ts). Most mornings nothing is due.
  // watchedFrom is its first scheduled run after go-live.
  {
    key: "report-periods",
    name: "Stored report periods",
    schedule: "every morning; last month is pulled on the 5th",
    overdueAfterHours: 26,
    watchedFrom: "2026-12-15T11:30:00Z",
  },
  { key: "job-watch", name: "Job watchdog", schedule: "hourly", overdueAfterHours: 3 },
  // Mondays 11:20 UTC (7:20 AM Eastern in summer, 6:20 AM in winter): a week plus slack.
  { key: "help-desk-report", name: "Help Desk Report", schedule: "weekly, Monday morning", overdueAfterHours: 170 },
];

/** Vercel stops a job at 800s at most. A run still open well after that was killed. */
export const TIMEOUT_AFTER_MINUTES = 16;

export function jobName(key: string): string {
  return WATCHED_JOBS.find((job) => job.key === key)?.name ?? key;
}
