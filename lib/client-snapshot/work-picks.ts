import type { SupabaseClient } from "@supabase/supabase-js";
import type { ReportPeriod } from "@/lib/reporting/periods/dates";

/**
 * Client Snapshot step 2 (Tom, Dec 14 2026: "Build step 2"): a strategist
 * ticks which of our Basecamp posts show under "What we did". Nothing shows
 * unless ticked, so a private note, a personal address or a one-off billing
 * message never reaches the client page by default.
 *
 * Picks are kept per client and period (supabase/migrations/
 * 20261215120000_snapshot_work_picks.sql), as Basecamp recording ids.
 */

export type WorkPicks = { recordingIds: number[]; updatedAt: string; updatedBy: string };

const TABLE = "client_snapshot_work_picks";

export const PICKS_TABLE_MISSING =
  "Picking posts for “What we did” isn't set up yet: run supabase/migrations/20261215120000_snapshot_work_picks.sql.";

function failed(context: string, error: { message: string; code?: string } | null): never {
  const message = error?.message ?? "unknown error";
  if (error?.code === "42P01" || /could not find the table|does not exist/i.test(message)) throw new Error(PICKS_TABLE_MISSING);
  throw new Error(`${context}: ${message}`);
}

/** The saved picks for this client and period, or null when none were ever saved. */
export async function readWorkPicks(admin: SupabaseClient, clientId: number, period: ReportPeriod): Promise<WorkPicks | null> {
  const { data, error } = await admin
    .from(TABLE)
    .select("recording_ids,updated_at,updated_by_email")
    .eq("client_id", clientId)
    .eq("period_start", period.start)
    .maybeSingle();
  if (error) failed("Could not read the ticked posts", error);
  if (!data) return null;
  return {
    recordingIds: ((data.recording_ids as (number | string)[] | null) ?? []).map(Number),
    updatedAt: data.updated_at as string,
    updatedBy: data.updated_by_email as string,
  };
}

/**
 * Which requested ids can be saved: each must be one of the period's own posts.
 * Throws on anything else, so a stale page can't tick a post from another month.
 */
export function validPicks(requested: unknown, candidateIds: number[]): number[] {
  if (!Array.isArray(requested)) throw new Error("Ticked posts must be a list.");
  const allowed = new Set(candidateIds);
  const ids = [...new Set(requested.map(Number))];
  const unknown = ids.filter((id) => !Number.isSafeInteger(id) || !allowed.has(id));
  if (unknown.length) {
    throw new Error(
      `${unknown.length} ticked post${unknown.length === 1 ? " isn't" : "s aren't"} one of this period's posts. Reload the page and tick again.`,
    );
  }
  return ids.sort((a, b) => a - b);
}

export async function saveWorkPicks(
  admin: SupabaseClient,
  clientId: number,
  period: ReportPeriod,
  recordingIds: number[],
  email: string,
): Promise<WorkPicks> {
  const { data, error } = await admin
    .from(TABLE)
    .upsert(
      {
        client_id: clientId,
        period_start: period.start,
        period_end: period.end,
        recording_ids: recordingIds,
        updated_at: new Date().toISOString(),
        updated_by_email: email,
      },
      { onConflict: "client_id,period_start" },
    )
    .select("recording_ids,updated_at,updated_by_email")
    .single();
  if (error || !data) failed("Could not save the ticked posts", error);
  return {
    recordingIds: ((data.recording_ids as (number | string)[] | null) ?? []).map(Number),
    updatedAt: data.updated_at as string,
    updatedBy: data.updated_by_email as string,
  };
}
