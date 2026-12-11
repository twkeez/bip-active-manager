import type { SupabaseClient } from "@supabase/supabase-js";
import type { LoadedSheetRoster } from "@/lib/basecamp/sheet-roster";
import { describeHours, describeServices, describeTrackingIssues, SHEET_FIELD_LABELS, type SheetField } from "@/lib/clients/tracking-sheet";
import { alertPeopleIds, isCopyingOn, previewServiceSync } from "@/lib/clients/tracking-sheet-sync";

/** What the Team page shows about the tracking sheet. Worked out from stored copies; no Google read. */
export type TrackingPanelData = {
  error: string | null;
  copyOn: boolean;
  readAt: string | null;
  accounts: number;
  matchedClients: number;
  changes: Array<{
    clientId: number;
    clientName: string;
    source: "sheet" | "not_on_sheet";
    servicesBefore: string;
    servicesAfter: string;
    hoursBefore: string;
    hoursAfter: string;
    servicesChanged: boolean;
  }>;
  toFix: string[];
  onboardingNotOnSheet: string[];
  reports: Array<{
    id: number;
    clientName: string;
    field: string;
    sheetValue: string;
    suggested: string | null;
    note: string | null;
    by: string | null;
    createdAt: string;
    emailError: string | null;
  }>;
  alertPeople: string[];
};

const EMPTY: Omit<TrackingPanelData, "error"> = {
  copyOn: false,
  readAt: null,
  accounts: 0,
  matchedClients: 0,
  changes: [],
  toFix: [],
  onboardingNotOnSheet: [],
  reports: [],
  alertPeople: [],
};

type ReportRow = {
  id: number;
  field: string;
  sheet_value: string | null;
  suggested_value: string | null;
  note: string | null;
  requested_by_name: string | null;
  created_at: string;
  email_error: string | null;
  clients: { account_name: string } | Array<{ account_name: string }> | null;
};

export async function loadTrackingPanel(admin: SupabaseClient, roster: LoadedSheetRoster): Promise<TrackingPanelData> {
  // The switches and the reports first: they work even before the first read.
  let copyOn = false;
  let alertPeople: string[] = [];
  try {
    [copyOn, alertPeople] = await Promise.all([isCopyingOn(admin), alertPeopleIds(admin)]);
  } catch (error) {
    return { ...EMPTY, error: error instanceof Error ? error.message : "Could not read the tracking sheet settings." };
  }

  const { data: reportRows, error: reportError } = await admin
    .from("sheet_fix_requests")
    .select("id, field, sheet_value, suggested_value, note, requested_by_name, created_at, email_error, clients(account_name)")
    .eq("status", "open")
    .order("created_at", { ascending: true });
  const reports = ((reportRows ?? []) as ReportRow[]).map((r) => {
    const client = Array.isArray(r.clients) ? r.clients[0] : r.clients;
    return {
      id: r.id,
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

  const base = { ...EMPTY, copyOn, alertPeople, reports };
  if (reportError) return { ...base, error: `Could not read the "This looks wrong" reports: ${reportError.message}` };

  try {
    const plan = await previewServiceSync(admin, roster);
    return {
      ...base,
      error: null,
      readAt: plan.copy.readAt,
      accounts: plan.accounts,
      matchedClients: plan.matchedClients,
      changes: plan.changes.map((c) => ({
        clientId: c.clientId,
        clientName: c.clientName,
        source: c.source,
        servicesBefore: describeServices(c.before),
        servicesAfter: describeServices(c.after),
        hoursBefore: describeHours(c.before),
        hoursAfter: describeHours(c.after),
        servicesChanged: c.servicesChanged,
      })),
      toFix: describeTrackingIssues(plan.issues),
      onboardingNotOnSheet: plan.issues.onboardingNotOnSheet.map((c) => c.clientName),
    };
  } catch (error) {
    return { ...base, error: error instanceof Error ? error.message : "Could not work out what the tracking sheet would change." };
  }
}
