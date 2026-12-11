import { NextResponse } from "next/server";
import { requireAdminRole } from "@/lib/auth/guard";
import { loadSheetRoster } from "@/lib/basecamp/sheet-roster";
import { recordSheetIssuesSafely } from "@/lib/clients/sheet-issues";
import { describeTrackingIssues } from "@/lib/clients/tracking-sheet";
import {
  ALERT_PEOPLE_SETTING,
  applyServiceSync,
  COPY_SETTING,
  refreshTrackingSheet,
  writeSetting,
} from "@/lib/clients/tracking-sheet-sync";
import { createAdminClient } from "@/lib/supabase/admin";

export const maxDuration = 300;

/**
 * The Team page's tracking sheet controls (admins only):
 *
 *   read        read the sheet from Google now and store the copy, then update the
 *               sheet issues list on Home; changes no client
 *   turn_on     turn copying on and copy the stored copy onto clients now
 *   turn_off    stop copying; clients keep what they have
 *   alert_people  who gets "This looks wrong" emails ({ ids: string[] })
 *   close_report  mark a "This looks wrong" report fixed or not needed ({ id, status })
 */

type Body = { action?: string; ids?: unknown; id?: unknown; status?: unknown };

export async function POST(req: Request) {
  const auth = await requireAdminRole();
  if ("response" in auth) return auth.response;
  const by = auth.profile.email ?? auth.profile.id;

  let body: Body;
  try {
    body = (await req.json()) as Body;
  } catch {
    return NextResponse.json({ error: "Invalid request body" }, { status: 400 });
  }

  const admin = createAdminClient();
  try {
    switch (body.action) {
      case "read": {
        const { imported } = await refreshTrackingSheet(admin, by);
        // Update the sheet issues list on Home from the copy just read.
        const roster = await loadSheetRoster(admin);
        const issues = roster.error
          ? { opened: 0, closed: 0, problems: [`Sheet issues weren't updated: ${roster.error}`] }
          : await recordSheetIssuesSafely(admin, roster);
        return NextResponse.json({ ok: true, imported, issues });
      }
      case "turn_on": {
        const roster = await loadSheetRoster(admin);
        if (roster.error) return NextResponse.json({ error: roster.error }, { status: 409 });
        await writeSetting(admin, COPY_SETTING, { on: true }, by);
        const result = await applyServiceSync(admin, roster);
        return NextResponse.json({
          ok: result.failed.length === 0,
          updated: result.updated,
          failed: result.failed,
          reportsClosed: result.flagsClosed,
          toFix: describeTrackingIssues(result.plan.issues),
        });
      }
      case "turn_off": {
        await writeSetting(admin, COPY_SETTING, { on: false }, by);
        return NextResponse.json({ ok: true });
      }
      case "alert_people": {
        if (!Array.isArray(body.ids) || body.ids.some((id) => typeof id !== "string")) {
          return NextResponse.json({ error: "Send a list of people." }, { status: 400 });
        }
        await writeSetting(admin, ALERT_PEOPLE_SETTING, [...new Set(body.ids as string[])], by);
        return NextResponse.json({ ok: true });
      }
      case "close_report": {
        const id = Number(body.id);
        if (!Number.isInteger(id) || (body.status !== "fixed" && body.status !== "dismissed")) {
          return NextResponse.json({ error: "Say which report, and fixed or not needed." }, { status: 400 });
        }
        const { data, error } = await admin
          .from("sheet_fix_requests")
          .update({ status: body.status, closed_at: new Date().toISOString(), closed_by: by })
          .eq("id", id)
          .eq("status", "open")
          .select("id")
          .maybeSingle();
        if (error) return NextResponse.json({ error: error.message }, { status: 500 });
        if (!data) return NextResponse.json({ error: "That report is already closed." }, { status: 404 });
        return NextResponse.json({ ok: true });
      }
      default:
        return NextResponse.json({ error: "Unknown action" }, { status: 400 });
    }
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Something went wrong." }, { status: 500 });
  }
}
