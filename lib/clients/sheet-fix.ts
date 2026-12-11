import type { SupabaseClient } from "@supabase/supabase-js";
import { sendGmailAs, userIdForEmail } from "@/lib/email/gmail-send";
import { alertRecipient } from "@/lib/job-watch/notify";
import { SHEET_FIELD_LABELS, type SheetField } from "@/lib/clients/tracking-sheet";
import { alertPeopleIds } from "@/lib/clients/tracking-sheet-sync";

/**
 * "This looks wrong": a report that the tracking sheet may need fixing for one
 * client and one field (Tom, Dec 11 2026: "a strategist wants to do social
 * media for a client but the sheet doesn't list social media, that would need
 * updated on the sheet if that ends up being factually correct").
 *
 * The app never changes the value itself. It saves the report, lists it on the
 * Team page, and emails the people ticked there (Tom and Elyse to start) from
 * Tom's Gmail. The report closes when the sheet's value changes, or when an
 * admin marks it fixed or not needed.
 */

export type SheetFixReport = {
  clientId: number;
  clientName: string;
  field: SheetField;
  sheetValue: string;
  suggested: string;
  note: string;
  reportedBy: string;
};

export function sheetFixEmail(report: SheetFixReport, appUrl: string): { subject: string; body: string } {
  const label = SHEET_FIELD_LABELS[report.field];
  const lines = [
    `${report.reportedBy} thinks the Marketing Services Tracking sheet may be wrong for ${report.clientName}.`,
    "",
    `${label} on the sheet: ${report.sheetValue}`,
    `${report.reportedBy} says it should be: ${report.suggested || "(not given)"}`,
  ];
  if (report.note) lines.push(`Note: ${report.note}`);
  lines.push(
    "",
    "If it's right, change it on the sheet and the app picks it up the next morning; the report closes on its own then.",
    "If the sheet is right, mark the report as not needed on the Team page.",
  );
  if (appUrl) lines.push("", `${appUrl}/team`);
  return { subject: `Tracking sheet check: ${report.clientName}, ${label}`, body: lines.join("\n") };
}

/** Emails the people ticked on the Team page, from the alert sender's Gmail. Throws when it can't. */
export async function sendSheetFixEmail(admin: SupabaseClient, report: SheetFixReport): Promise<string> {
  const ids = await alertPeopleIds(admin);
  if (ids.length === 0) throw new Error("No one is ticked to get these emails on the Team page.");
  const { data, error } = await admin.from("profiles").select("email").in("id", ids);
  if (error) throw new Error(`Could not look up who to email: ${error.message}`);
  const to = [...new Set((data ?? []).map((p) => (p as { email: string | null }).email?.trim()).filter(Boolean))].join(", ");
  if (!to) throw new Error("The people ticked to get these emails have no email address.");

  const sender = alertRecipient();
  const appUrl = (process.env.NEXT_PUBLIC_APP_URL ?? "").replace(/\/$/, "");
  await sendGmailAs(admin, await userIdForEmail(admin, sender), { to, ...sheetFixEmail(report, appUrl) });
  return to;
}
