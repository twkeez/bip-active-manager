import type { SupabaseClient } from "@supabase/supabase-js";
import type { LoadedSheetRoster } from "@/lib/basecamp/sheet-roster";
import { syncOnboardingItemsToServices } from "@/lib/clients/onboarding";
import {
  describeTrackingIssues,
  parseTrackingSheet,
  planServiceSync,
  sameField,
  SHEET_LOCKED_FIELDS,
  type ClientForSheet,
  type SheetField,
  type TrackingAccount,
  type TrackingPlan,
} from "@/lib/clients/tracking-sheet";
import { fetchAllRows } from "@/lib/data-integrity/fetch-all";
import { fetchTrackingSheetRows } from "@/lib/google/master-sheet-source";

/**
 * Reading and writing for the tracking sheet (lib/clients/tracking-sheet.ts).
 *
 * One Google read a day: the morning job (and the admin's "Read it now"
 * button) replaces the stored copy. Everything else, the Team page preview
 * and the copy onto clients, works from that stored copy.
 */

export const TRACKING_SQL = "supabase/migrations/20261211200000_tracking_sheet.sql";

/** Fewer accounts than this looks like a partial read; nothing is replaced. */
export const MIN_TRACKING_ACCOUNTS = 25;

/** A copy older than this isn't used to change clients. */
export const TRACKING_STALE_AFTER_HOURS = 36;

function isMissingTable(error: { code?: string; message: string }): boolean {
  return error.code === "42P01" || error.code === "PGRST205" || /does not exist|schema cache/.test(error.message);
}

function setupError(): Error {
  return new Error(`The tracking sheet tables aren't in the database yet (run ${TRACKING_SQL}).`);
}

// --- The stored copy ------------------------------------------------------------

type StoredAccount = {
  sheet_row: number;
  account: string;
  normalized_name: string;
  strategist: string | null;
  total_package_hours: string | null;
  hours_for_strategist: string | null;
  blog: string | null;
  smm: string | null;
  seo: string | null;
  ppc: string | null;
  orm: string | null;
  read_at: string;
  read_by: string | null;
};

/** Reads the sheet from Google and replaces the stored copy. */
export async function refreshTrackingSheet(admin: SupabaseClient, readBy: string | null): Promise<{ imported: number }> {
  const accounts = parseTrackingSheet(await fetchTrackingSheetRows());
  if (accounts.length < MIN_TRACKING_ACCOUNTS) {
    throw new Error(
      `Only ${accounts.length} accounts found on the tracking sheet, which looks like a partial read. Yesterday's copy was kept.`,
    );
  }

  const { error: clearError } = await admin.from("tracking_sheet_accounts").delete().gte("id", 0);
  if (clearError) throw isMissingTable(clearError) ? setupError() : new Error(clearError.message);

  const readAt = new Date().toISOString();
  const payload = accounts.map((a) => ({
    sheet_row: a.row,
    account: a.account,
    normalized_name: a.normalizedName,
    strategist: a.strategist,
    total_package_hours: a.totalPackageHours,
    hours_for_strategist: a.hoursForStrategist,
    blog: a.blog,
    smm: a.smm,
    seo: a.seo,
    ppc: a.ppc,
    orm: a.orm,
    read_at: readAt,
    read_by: readBy,
  }));
  for (let i = 0; i < payload.length; i += 250) {
    const { error } = await admin.from("tracking_sheet_accounts").insert(payload.slice(i, i + 250));
    if (error) {
      throw new Error(
        `The stored copy of the tracking sheet is now incomplete (${i} of ${payload.length} saved): ${error.message}. Read it again.`,
      );
    }
  }
  return { imported: payload.length };
}

export type TrackingCopy = { accounts: TrackingAccount[]; readAt: string | null; readBy: string | null };

export async function loadTrackingCopy(admin: SupabaseClient): Promise<TrackingCopy> {
  const rows = await fetchAllRows<StoredAccount>(
    (from, to) => admin.from("tracking_sheet_accounts").select("*").order("sheet_row").order("id").range(from, to),
    "tracking_sheet_accounts",
  ).catch((error: Error) => {
    throw isMissingTable(error) ? setupError() : error;
  });
  return {
    accounts: rows.map((r) => ({
      row: r.sheet_row,
      account: r.account,
      normalizedName: r.normalized_name,
      strategist: r.strategist,
      totalPackageHours: r.total_package_hours,
      hoursForStrategist: r.hours_for_strategist,
      blog: r.blog,
      smm: r.smm,
      seo: r.seo,
      ppc: r.ppc,
      orm: r.orm,
    })),
    readAt: rows[0]?.read_at ?? null,
    readBy: rows[0]?.read_by ?? null,
  };
}

// --- Settings ---------------------------------------------------------------------

export const COPY_SETTING = "tracking_copy_services";
export const ALERT_PEOPLE_SETTING = "sheet_fix_alert_people";

export async function readSetting<T>(admin: SupabaseClient, key: string): Promise<T | null> {
  const { data, error } = await admin.from("app_settings").select("value").eq("key", key).maybeSingle();
  if (error) throw isMissingTable(error) ? setupError() : new Error(error.message);
  return (data?.value as T | undefined) ?? null;
}

export async function writeSetting(admin: SupabaseClient, key: string, value: unknown, by: string | null): Promise<void> {
  const { error } = await admin
    .from("app_settings")
    .upsert({ key, value, updated_at: new Date().toISOString(), updated_by: by }, { onConflict: "key" });
  if (error) throw isMissingTable(error) ? setupError() : new Error(error.message);
}

/** Whether the morning job copies the sheet onto clients. Off until an admin turns it on. */
export async function isCopyingOn(admin: SupabaseClient): Promise<boolean> {
  const value = await readSetting<{ on?: boolean }>(admin, COPY_SETTING);
  return value?.on === true;
}

export async function alertPeopleIds(admin: SupabaseClient): Promise<string[]> {
  const value = await readSetting<unknown>(admin, ALERT_PEOPLE_SETTING);
  return Array.isArray(value) ? value.filter((id): id is string => typeof id === "string") : [];
}

// --- The plan and applying it --------------------------------------------------

export async function loadClientsForSheet(admin: SupabaseClient): Promise<ClientForSheet[]> {
  return fetchAllRows<ClientForSheet>(
    (from, to) =>
      admin
        .from("clients")
        .select("id, account_name, onboarding_status, seo, ppc, smm, orm, blog, total_package_hours, hours_for_strategist")
        // A hidden client is left exactly as it was hidden.
        .is("hidden_at", null)
        .order("id")
        .range(from, to),
    "clients",
  );
}

export type TrackingPreview = TrackingPlan & { copy: Omit<TrackingCopy, "accounts">; accounts: number };

/** What copying would do now, from the stored copies of both sheets. Writes nothing. */
export async function previewServiceSync(admin: SupabaseClient, roster: LoadedSheetRoster): Promise<TrackingPreview> {
  if (roster.error) throw new Error(roster.error);
  const [copy, clients] = await Promise.all([loadTrackingCopy(admin), loadClientsForSheet(admin)]);
  if (copy.accounts.length === 0) {
    throw new Error("The tracking sheet hasn't been read yet. It's read each morning, or press Read it now.");
  }
  const plan = planServiceSync(copy.accounts, roster.entries, clients, roster.noPackageClientIds);
  return { ...plan, copy: { readAt: copy.readAt, readBy: copy.readBy }, accounts: copy.accounts.length };
}

export type ServiceSyncResult = {
  plan: TrackingPreview;
  updated: number;
  /** Clients whose update failed, with the reason. Those keep what they had. */
  failed: string[];
  /** "This looks wrong" reports closed because the sheet's value changed. */
  flagsClosed: number;
};

/**
 * Writes the sheet's services and hours onto clients. Refuses a copy that is
 * more than a day and a half old, so a broken morning read never re-applies
 * old values over a fix made since.
 */
export async function applyServiceSync(
  admin: SupabaseClient,
  roster: LoadedSheetRoster,
  now = Date.now(),
): Promise<ServiceSyncResult> {
  const plan = await previewServiceSync(admin, roster);
  const readAt = plan.copy.readAt ? Date.parse(plan.copy.readAt) : NaN;
  if (!Number.isFinite(readAt) || now - readAt > TRACKING_STALE_AFTER_HOURS * 3_600_000) {
    throw new Error("The stored copy of the tracking sheet is more than a day and a half old, so nothing was copied. Read it again first.");
  }

  let updated = 0;
  const failed: string[] = [];
  const changedFields = new Map<number, Partial<Record<SheetField, unknown>>>();
  for (const change of plan.changes) {
    const { error } = await admin.from("clients").update(change.update).eq("id", change.clientId);
    if (error) {
      failed.push(`${change.clientName} (#${change.clientId}): ${error.message}`);
      continue;
    }
    updated += 1;
    changedFields.set(change.clientId, change.update);
    if (change.servicesChanged) {
      // Same as changing the plan by hand: onboarding steps follow the services.
      try {
        await syncOnboardingItemsToServices(admin, change.clientId);
      } catch (error) {
        failed.push(
          `${change.clientName} (#${change.clientId}): services copied, but its onboarding steps weren't updated (${
            error instanceof Error ? error.message : "unknown error"
          })`,
        );
      }
    }
  }

  const flagsClosed = await closeFlagsTheSheetAnswered(admin, changedFields);
  return { plan, updated, failed, flagsClosed };
}

/** An open report is answered when the sheet's value for that field has since changed. */
async function closeFlagsTheSheetAnswered(
  admin: SupabaseClient,
  changed: Map<number, Partial<Record<SheetField, unknown>>>,
): Promise<number> {
  if (changed.size === 0) return 0;
  const { data, error } = await admin
    .from("sheet_fix_requests")
    .select("id, client_id, field, sheet_value")
    .eq("status", "open")
    .in("client_id", [...changed.keys()]);
  if (error || !data) return 0;
  const ids: number[] = [];
  for (const flag of data as Array<{ id: number; client_id: number; field: string; sheet_value: string | null }>) {
    const fields = changed.get(flag.client_id);
    const field = flag.field as SheetField;
    if (!fields || !SHEET_LOCKED_FIELDS.includes(field) || !(field in fields)) continue;
    const now = fields[field] as string | number | null;
    if (!sameField(field, flag.sheet_value as never, now as never)) ids.push(flag.id);
  }
  if (ids.length === 0) return 0;
  const { error: closeError } = await admin
    .from("sheet_fix_requests")
    .update({ status: "sheet_changed", closed_at: new Date().toISOString(), closed_by: "tracking sheet" })
    .in("id", ids);
  return closeError ? 0 : ids.length;
}

// --- The morning step ------------------------------------------------------------

export type TrackingStepResult = {
  imported: number | null;
  copying: boolean;
  /** Clients updated, when copying is on. */
  updated: number;
  flagsClosed: number;
  problems: string[];
};

/**
 * Run right after the Master Sheet's copy is refreshed (the morning job and the
 * Refresh button): read the tracking sheet once, and, when copying is on,
 * copy its services and hours onto clients. A failed read keeps yesterday's
 * copy and changes no client.
 */
export async function runTrackingStep(
  admin: SupabaseClient,
  roster: LoadedSheetRoster,
  readBy: string | null,
): Promise<TrackingStepResult> {
  const result: TrackingStepResult = { imported: null, copying: false, updated: 0, flagsClosed: 0, problems: [] };
  try {
    ({ imported: result.imported } = await refreshTrackingSheet(admin, readBy));
  } catch (error) {
    result.problems.push(`The tracking sheet wasn't read: ${error instanceof Error ? error.message : "unknown error"}`);
    return result;
  }
  try {
    result.copying = await isCopyingOn(admin);
    if (!result.copying) return result;
    const applied = await applyServiceSync(admin, roster);
    result.updated = applied.updated;
    result.flagsClosed = applied.flagsClosed;
    result.problems.push(
      ...applied.failed.map((line) => `Services not copied for ${line}`),
      ...describeTrackingIssues(applied.plan.issues),
    );
  } catch (error) {
    result.problems.push(`Services and hours weren't copied: ${error instanceof Error ? error.message : "unknown error"}`);
  }
  return result;
}
