import type { SupabaseClient } from "@supabase/supabase-js";
import type { LoadedSheetRoster, SheetRoster } from "@/lib/basecamp/sheet-roster";
import { normalizeClientName } from "@/lib/clients/normalize-name";
import { previewStrategistSync, type StrategistIssues } from "@/lib/clients/sheet-strategists";
import { SHEET_FIELD_LABELS, type SheetField, type TrackingIssues } from "@/lib/clients/tracking-sheet";
import { alertPeopleIds, previewServiceSync } from "@/lib/clients/tracking-sheet-sync";
import { fetchAllRows } from "@/lib/data-integrity/fetch-all";
import { getMasterSheetId, getTrackingSheetId } from "@/lib/google/master-sheet-source";

/**
 * Sheet issues: rows on the Master Sheet or the tracking sheet that the
 * morning read couldn't match, kept as a list the sheet keepers (the people
 * ticked under "Who gets the emails" on the Team page) see on Home.
 *
 * Each read works the issues out again from the stored copies. A new one is
 * opened; one that's gone from the sheet closes by itself. "Fixed on the
 * sheet" closes it now, and the next read opens it again if the sheet still
 * shows it. "Not a problem" keeps it closed for as long as the row stays the
 * same.
 */

export const SHEET_ISSUES_SQL = "supabase/migrations/20261211210000_sheet_issues.sql";

/**
 * "build" is the Client Services Tracking sheet (websites in build). The app
 * doesn't read it; its issues are logged by hand and closed by a person.
 * "wiring" is Project Wiring: a Master Sheet client with no Basecamp project
 * linked, or a Basecamp project more than one client record points at. Moved
 * here from the Response Report on Dec 14, 2026 (Tom: "Plan both", then
 * "Build it all").
 */
export type SheetName = "tracking" | "master" | "build" | "wiring";

export const WIRING_ISSUES_SQL = "supabase/migrations/20261214140000_sheet_issues_wiring.sql";

export type FoundIssue = { key: string; sheet: SheetName; text: string };

const norm = (value: string) => normalizeClientName(value);

/** Tracking sheet rows the read couldn't use. Same cases as the Team page's list. */
export function trackingIssueList(issues: TrackingIssues): FoundIssue[] {
  const out: FoundIssue[] = [];
  for (const a of issues.unmatchedAccounts) {
    const onMaster = a.reason.startsWith("On the Master Sheet");
    out.push({
      key: `tracking:unmatched:${norm(a.account)}`,
      sheet: "tracking",
      text: onMaster
        ? `Row ${a.row}, "${a.account}", is on the Master Sheet but isn't matched to one client in the app, so its services and hours aren't used.`
        : `Row ${a.row}, "${a.account}", doesn't match any practice with a Package on the Master Sheet, so its services and hours aren't used.`,
    });
  }
  for (const u of issues.unreadable) {
    out.push({
      key: `tracking:unreadable:${norm(u.account)}:${u.field}`,
      sheet: "tracking",
      text: `Row ${u.row}, "${u.account}", ${SHEET_FIELD_LABELS[u.field as SheetField]}: ${u.reason}, so the client keeps what it has.`,
    });
  }
  for (const c of issues.conflicting) {
    out.push({
      key: `tracking:conflict:${c.clientId}`,
      sheet: "tracking",
      text: `${c.clientName} has two rows that disagree (${c.accounts.join("; ")}), so the client keeps what it has.`,
    });
  }
  for (const r of issues.rosterWithoutRow) {
    out.push({
      key: `tracking:no-row:${r.clientId}`,
      sheet: "tracking",
      text: `${r.clientName} is on the Master Sheet but has no row here, so its services and hours aren't checked.`,
    });
  }
  return out;
}

/** Master Sheet names the read couldn't match. Same cases as the Team page's names to fix. */
export function masterIssueList(issues: StrategistIssues): FoundIssue[] {
  const out: FoundIssue[] = [];
  for (const { name, practices } of issues.unknownNames) {
    out.push({
      key: `master:unknown-name:${name.toLowerCase()}`,
      sheet: "master",
      text: `No one on the Team page goes by "${name}" in the Strategist column (${practices.join(", ")}), so no one gets ${
        practices.length === 1 ? "that practice" : "those practices"
      }.`,
    });
  }
  for (const { name, people, practices } of issues.sharedNames) {
    out.push({
      key: `master:shared-name:${name.toLowerCase()}`,
      sheet: "master",
      text: `"${name}" in the Strategist column fits ${people.join(" and ")}, so neither gets ${practices.join(", ")}.`,
    });
  }
  for (const practice of issues.unmatchedPractices) {
    out.push({
      key: `master:unmatched:${norm(practice)}`,
      sheet: "master",
      text: `"${practice}" has a Package but doesn't match one client in the app.`,
    });
  }
  for (const practice of issues.noStrategist) {
    out.push({
      key: `master:no-strategist:${norm(practice)}`,
      sheet: "master",
      text: `"${practice}" has no strategist in the Strategist column (blank or a placeholder such as NEED), so only admins see it.`,
    });
  }
  return out;
}

/** Basecamp links to fix on Project Wiring. Same cases the Response Report used to list. */
export function wiringIssueList(roster: Pick<SheetRoster, "entries" | "sharedProjects">): FoundIssue[] {
  const out: FoundIssue[] = [];
  for (const entry of roster.entries) {
    if (entry.state !== "no_project" || entry.clientId == null) continue;
    const named = entry.clientName && entry.clientName !== entry.practiceName ? ` (client "${entry.clientName}")` : "";
    out.push({
      key: `wiring:no-project:${entry.clientId}`,
      sheet: "wiring",
      text: `"${entry.practiceName}"${named} has no Basecamp project linked, so Client Watch can't show who is waiting on whom.`,
    });
  }
  for (const project of roster.sharedProjects) {
    if (project.kind !== "problem") continue;
    const who = project.claimants
      .map((c) => `${c.clientName} (#${c.clientId}${c.practiceName ? "" : ", not a Master Sheet client"})`)
      .join(" and ");
    out.push({
      key: `wiring:shared-project:${project.projectId}`,
      sheet: "wiring",
      text: `Basecamp project ${project.projectId} has more than one client record pointing at it: ${who}. Usually one is a duplicate record to unlink.`,
    });
  }
  return out;
}

type StoredIssue = { id: number; issue_key: string; sheet: SheetName; text: string; status: string };

export type IssueChanges = {
  /** New rows to open. */
  open: FoundIssue[];
  /** Open rows still found, with new wording where it changed. */
  seen: Array<{ id: number; text: string | null }>;
  /** Open rows the sheet no longer shows. */
  gone: number[];
};

/**
 * What a read does to the stored list. A sheet passed as null couldn't be
 * worked out this time, so its open issues are left as they are.
 */
export function planIssueChanges(
  stored: StoredIssue[],
  found: { tracking: FoundIssue[] | null; master: FoundIssue[] | null; wiring?: FoundIssue[] | null },
): IssueChanges {
  const openByKey = new Map<string, StoredIssue>();
  const dismissed = new Set<string>();
  for (const row of stored) {
    if (row.status === "open") openByKey.set(row.issue_key, row);
    else if (row.status === "dismissed") dismissed.add(row.issue_key);
  }

  const changes: IssueChanges = { open: [], seen: [], gone: [] };
  const current = new Set<string>();
  for (const issue of [...(found.tracking ?? []), ...(found.master ?? []), ...(found.wiring ?? [])]) {
    if (current.has(issue.key)) continue;
    current.add(issue.key);
    const open = openByKey.get(issue.key);
    if (open) changes.seen.push({ id: open.id, text: open.text === issue.text ? null : issue.text });
    else if (!dismissed.has(issue.key)) changes.open.push(issue);
  }
  for (const row of openByKey.values()) {
    if (current.has(row.issue_key)) continue;
    // Only a sheet that was read this time can say an issue is gone. The
    // build sheet isn't read, so its issues stay until a person closes them.
    if (row.sheet === "build" || (found[row.sheet] ?? null) === null) continue;
    changes.gone.push(row.id);
  }
  return changes;
}

function isMissingTable(error: { code?: string; message: string }): boolean {
  return error.code === "42P01" || error.code === "PGRST205" || /does not exist|schema cache/.test(error.message);
}

function setupError(): Error {
  return new Error(`The sheet issues list isn't in the database yet (run ${SHEET_ISSUES_SQL}).`);
}

export type IssueSyncResult = { opened: number; closed: number; problems: string[] };

/**
 * Works the issues out from the stored copies of both sheets (no Google read)
 * and the Basecamp links on client records, and updates the list. Run after
 * each read: the morning job, the Refresh button and "Read it now".
 */
export async function recordSheetIssues(admin: SupabaseClient, roster: LoadedSheetRoster): Promise<IssueSyncResult> {
  const problems: string[] = [];
  let master: FoundIssue[] | null = null;
  let tracking: FoundIssue[] | null = null;
  try {
    master = masterIssueList((await previewStrategistSync(admin, roster)).issues);
  } catch (error) {
    problems.push(`Master Sheet issues weren't updated: ${error instanceof Error ? error.message : "unknown error"}`);
  }
  try {
    tracking = trackingIssueList((await previewServiceSync(admin, roster)).issues);
  } catch (error) {
    problems.push(`Tracking sheet issues weren't updated: ${error instanceof Error ? error.message : "unknown error"}`);
  }
  // Read straight from the roster, so it is only missing when the roster is.
  const wiring: FoundIssue[] | null = roster.error ? null : wiringIssueList(roster);
  if (master === null && tracking === null && wiring === null) return { opened: 0, closed: 0, problems };

  const stored = await fetchAllRows<StoredIssue>(
    (from, to) =>
      admin
        .from("sheet_issues")
        .select("id, issue_key, sheet, text, status")
        .in("status", ["open", "dismissed"])
        .order("id")
        .range(from, to),
    "sheet_issues",
  ).catch((error: Error) => {
    throw isMissingTable(error) ? setupError() : error;
  });

  const changes = planIssueChanges(stored, { tracking, master, wiring });
  const now = new Date().toISOString();

  // Until the wiring database step runs, the table refuses "wiring" rows; the
  // rest still go in, and the run says what's missing.
  const toOpen = changes.open.filter((i) => i.sheet !== "wiring");
  const wiringToOpen = changes.open.filter((i) => i.sheet === "wiring");
  const row = (i: FoundIssue) => ({ issue_key: i.key, sheet: i.sheet, text: i.text, first_seen_at: now, last_seen_at: now });
  if (toOpen.length > 0) {
    const { error } = await admin.from("sheet_issues").insert(toOpen.map(row));
    if (error) throw isMissingTable(error) ? setupError() : new Error(`New sheet issues weren't saved: ${error.message}`);
  }
  let openedWiring = wiringToOpen.length;
  if (wiringToOpen.length > 0) {
    const { error } = await admin.from("sheet_issues").insert(wiringToOpen.map(row));
    if (error) {
      openedWiring = 0;
      problems.push(
        error.code === "23514" || /sheet_issues_sheet_check/.test(error.message)
          ? `Project Wiring issues weren't saved: the database step ${WIRING_ISSUES_SQL} hasn't been run yet.`
          : `Project Wiring issues weren't saved: ${error.message}`,
      );
    }
  }
  if (changes.seen.length > 0) {
    const { error } = await admin.from("sheet_issues").update({ last_seen_at: now }).in("id", changes.seen.map((s) => s.id));
    if (error) problems.push(`Sheet issues weren't marked as seen: ${error.message}`);
    for (const s of changes.seen) {
      if (s.text === null) continue;
      const { error: textError } = await admin.from("sheet_issues").update({ text: s.text }).eq("id", s.id);
      if (textError) problems.push(`A sheet issue's wording wasn't updated: ${textError.message}`);
    }
  }
  if (changes.gone.length > 0) {
    const { error } = await admin
      .from("sheet_issues")
      .update({ status: "gone", closed_at: now, closed_by: "sheet read" })
      .in("id", changes.gone);
    if (error) problems.push(`Sheet issues that are gone weren't closed: ${error.message}`);
  }
  return { opened: toOpen.length + openedWiring, closed: changes.gone.length, problems };
}

/** recordSheetIssues for a job: never throws, says what went wrong instead. */
export async function recordSheetIssuesSafely(admin: SupabaseClient, roster: LoadedSheetRoster): Promise<IssueSyncResult> {
  try {
    return await recordSheetIssues(admin, roster);
  } catch (error) {
    return { opened: 0, closed: 0, problems: [`Sheet issues weren't updated: ${error instanceof Error ? error.message : "unknown error"}`] };
  }
}

// --- What Home shows ------------------------------------------------------------

export type SheetReport = {
  id: number;
  clientId: number | null;
  clientName: string;
  field: string;
  sheetValue: string;
  suggested: string | null;
  note: string | null;
  by: string | null;
  createdAt: string;
  emailError: string | null;
};

type ReportRow = {
  id: number;
  client_id: number | null;
  field: string;
  sheet_value: string | null;
  suggested_value: string | null;
  note: string | null;
  requested_by_name: string | null;
  created_at: string;
  email_error: string | null;
  clients: { account_name: string } | Array<{ account_name: string }> | null;
};

/** Open "This looks wrong" reports, oldest first. */
export async function loadOpenReports(admin: SupabaseClient): Promise<SheetReport[]> {
  const data = await fetchAllRows<ReportRow>(
    (from, to) =>
      admin
        .from("sheet_fix_requests")
        .select("id, client_id, field, sheet_value, suggested_value, note, requested_by_name, created_at, email_error, clients(account_name)")
        .eq("status", "open")
        .order("created_at", { ascending: true })
        .order("id", { ascending: true })
        .range(from, to),
    "sheet_fix_requests",
  ).catch((error: Error) => {
    throw new Error(`Could not read the "This looks wrong" reports: ${error.message}`);
  });
  return data.map((r) => {
    const client = Array.isArray(r.clients) ? r.clients[0] : r.clients;
    return {
      id: r.id,
      clientId: r.client_id,
      clientName: client?.account_name ?? "Unknown client",
      field: SHEET_FIELD_LABELS[r.field as SheetField] ?? r.field,
      sheetValue: r.sheet_value || "off / none",
      suggested: r.suggested_value,
      note: r.note,
      by: r.requested_by_name,
      createdAt: r.created_at,
      emailError: r.email_error,
    };
  });
}

export type SheetIssuesBox = {
  error: string | null;
  issues: Array<{ id: number; sheet: SheetName; text: string; firstSeenAt: string }>;
  reports: SheetReport[];
};

/**
 * The Home box, for admins and the sheet keepers. Null for anyone else, so
 * nothing shows. When the settings can't be read, admins see why and others see nothing.
 */
export async function loadSheetIssuesBox(
  admin: SupabaseClient,
  viewer: { id: string; isAdmin: boolean },
): Promise<SheetIssuesBox | null> {
  let keepers: string[];
  try {
    keepers = await alertPeopleIds(admin);
  } catch (error) {
    return viewer.isAdmin
      ? { error: error instanceof Error ? error.message : "Could not read who sees sheet issues.", issues: [], reports: [] }
      : null;
  }
  // Admins (Tom, Dec 14: "an alert on admins home") and the sheet keepers.
  if (!viewer.isAdmin && !keepers.includes(viewer.id)) return null;

  const box: SheetIssuesBox = { error: null, issues: [], reports: [] };
  const problems: string[] = [];
  try {
    const rows = await fetchAllRows<{ id: number; sheet: SheetName; text: string; first_seen_at: string }>(
      (from, to) =>
        admin
          .from("sheet_issues")
          .select("id, sheet, text, first_seen_at")
          .eq("status", "open")
          .order("first_seen_at", { ascending: true })
          .order("id", { ascending: true })
          .range(from, to),
      "sheet_issues",
    );
    box.issues = rows.map((r) => ({ id: r.id, sheet: r.sheet, text: r.text, firstSeenAt: r.first_seen_at }));
  } catch (error) {
    const err = error as Error;
    problems.push(isMissingTable(err) ? setupError().message : `Could not read the sheet issues: ${err.message}`);
  }
  try {
    box.reports = await loadOpenReports(admin);
  } catch (e) {
    problems.push(e instanceof Error ? e.message : "Could not read the reports.");
  }
  box.error = problems.length ? problems.join(" ") : null;
  return box;
}

/** Where the box's sheet names link to. */
/** Client Services Tracking 2026, Active Projects tab: websites in build. */
const BUILD_SHEET_URL = "https://docs.google.com/spreadsheets/d/1w1Nn4a-rPb9JPRQ1PjB14EmyTgLRTjPyMTEDnQ2bg20/edit#gid=186351922";

export type SheetLinks = Record<SheetName, string>;

export function sheetLinks(): SheetLinks {
  return {
    wiring: "/basecamp-projects",
    master: `https://docs.google.com/spreadsheets/d/${getMasterSheetId()}/edit`,
    tracking: `https://docs.google.com/spreadsheets/d/${getTrackingSheetId()}/edit`,
    build: BUILD_SHEET_URL,
  };
}
