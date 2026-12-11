import { NextResponse } from "next/server";
import { parseMasterSheet } from "@/lib/clients/master-sheet";
import { MasterSheetRefreshError, refreshMasterSheetFromDrive, replaceMasterSheet } from "@/lib/clients/master-sheet-refresh";
import { getProfile } from "@/lib/auth/profile";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { loadSheetRoster } from "@/lib/basecamp/sheet-roster";
import { describeIssues, syncStrategistsFromSheet } from "@/lib/clients/sheet-strategists";
import { runTrackingStep } from "@/lib/clients/tracking-sheet-sync";
import { recordSheetIssuesSafely } from "@/lib/clients/sheet-issues";
import type { SupabaseClient } from "@supabase/supabase-js";

export const maxDuration = 300;

/**
 * Refresh the master sheet.
 *
 * With no body it pulls the sheet straight from Drive, which is the normal
 * path — Tom edits the sheet, presses the button. A `csv` body still works as a
 * fallback for when Drive access is broken or the sheet has moved.
 *
 * Replaces every row rather than merging: the sheet is the source of truth, and
 * a practice dropping off it is information — merging would keep a stale row
 * alive forever and quietly turn a removed practice into a permanent "on the
 * sheet" answer.
 *
 * Like the morning job, a refresh also rewrites who sees which client from the
 * sheet's Strategist column (lib/clients/sheet-strategists.ts), and reads the
 * tracking sheet, copying services and hours when that is turned on.
 */

/**
 * Runs the strategist update and the tracking sheet step after a refresh and
 * says what happened, in words.
 */
async function updateWhoSees(admin: SupabaseClient, readBy: string | null) {
  const roster = await loadSheetRoster(admin);
  let changed = 0;
  const problems: string[] = [];
  try {
    const result = await syncStrategistsFromSheet(admin, roster);
    changed = result.updated;
    problems.push(...result.failed.map((line) => `Could not update ${line}`), ...describeIssues(result.plan.issues));
  } catch (error) {
    problems.push(`Who sees which client was not updated: ${error instanceof Error ? error.message : "unknown error"}`);
  }
  const tracking = roster.error
    ? { imported: null, copying: false, updated: 0, flagsClosed: 0, problems: [`The tracking sheet step was skipped: ${roster.error}`] }
    : await runTrackingStep(admin, roster, readBy);
  const issues = roster.error ? null : await recordSheetIssuesSafely(admin, roster);
  return {
    changed,
    problems: [...problems, ...tracking.problems, ...(issues?.problems ?? [])],
    tracking: { read: tracking.imported, copying: tracking.copying, changed: tracking.updated },
  };
}
export async function POST(request: Request) {
  const supabase = await createClient();
  const profile = await getProfile(supabase);
  if (profile?.role !== "admin") {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const body = (await request.json().catch(() => ({}))) as { csv?: string };
  const csv = (body.csv ?? "").trim();

  const admin = createAdminClient();
  try {
    if (csv) {
      const imported = await replaceMasterSheet(admin, parseMasterSheet(csv), profile.email);
      return NextResponse.json({ ok: true, imported, source: "upload", duplicates: [], strategists: await updateWhoSees(admin, profile.email) });
    }
    const { imported, duplicates } = await refreshMasterSheetFromDrive(admin, profile.email);
    return NextResponse.json({ ok: true, imported, source: "drive", duplicates, strategists: await updateWhoSees(admin, profile.email) });
  } catch (error) {
    const status = error instanceof MasterSheetRefreshError ? error.status : 500;
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Could not refresh the master sheet." },
      { status },
    );
  }
}
