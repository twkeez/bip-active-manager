import type { SupabaseClient } from "@supabase/supabase-js";
import type { LoadedSheetRoster } from "@/lib/basecamp/sheet-roster";
import { loadOpenReports, type SheetReport } from "@/lib/clients/sheet-issues";
import { describeHours, describeServices, describeTrackingIssues, type ServiceChange } from "@/lib/clients/tracking-sheet";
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
    source: ServiceChange["source"];
    servicesBefore: string;
    servicesAfter: string;
    hoursBefore: string;
    hoursAfter: string;
    servicesChanged: boolean;
  }>;
  toFix: string[];
  onboardingNotOnSheet: string[];
  reports: SheetReport[];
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

export async function loadTrackingPanel(admin: SupabaseClient, roster: LoadedSheetRoster): Promise<TrackingPanelData> {
  // The switches and the reports first: they work even before the first read.
  let copyOn = false;
  let alertPeople: string[] = [];
  try {
    [copyOn, alertPeople] = await Promise.all([isCopyingOn(admin), alertPeopleIds(admin)]);
  } catch (error) {
    return { ...EMPTY, error: error instanceof Error ? error.message : "Could not read the tracking sheet settings." };
  }

  let reports: SheetReport[] = [];
  let reportError: string | null = null;
  try {
    reports = await loadOpenReports(admin);
  } catch (error) {
    reportError = error instanceof Error ? error.message : "Could not read the reports.";
  }

  const base = { ...EMPTY, copyOn, alertPeople, reports };
  if (reportError) return { ...base, error: reportError };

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
