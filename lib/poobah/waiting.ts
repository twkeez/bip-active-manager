import type { SupabaseClient } from "@supabase/supabase-js";
import type { ResponseReportRow } from "@/lib/basecamp/load-response-report";
import { shapeRow, type ShapedReportRow } from "@/lib/basecamp/response-report";

/** One client's "who is waiting on whom", for its Client Watch page. */
export type ClientWaiting = {
  /** Null when the client has no Basecamp project linked, or nothing was read for it. */
  row: ShapedReportRow | null;
  /** When Basecamp was last read (the morning read, or a Sync Basecamp press). */
  lastSyncedAt: string | null;
  error: string | null;
};

/**
 * Reads just this client's rows from the basecamp_response_report view (the
 * same view the list uses), so opening one client doesn't load everyone. When
 * a client somehow has more than one project, the one with the newest post is
 * shown.
 */
export async function loadClientWaiting(admin: SupabaseClient, clientId: number): Promise<ClientWaiting> {
  const [report, sync] = await Promise.all([
    admin.from("basecamp_response_report").select("*").eq("client_id", clientId),
    admin.from("basecamp_sync_state").select("last_synced_at").eq("id", 1).maybeSingle(),
  ]);
  const lastSyncedAt = (sync.data as { last_synced_at: string | null } | null)?.last_synced_at ?? null;
  if (report.error) return { row: null, lastSyncedAt, error: `Could not read Basecamp for this client: ${report.error.message}` };
  const newest = (row: ResponseReportRow) => [row.last_client_at, row.last_internal_at].filter(Boolean).sort().at(-1) ?? "";
  const rows = ((report.data ?? []) as ResponseReportRow[]).sort((a, b) => newest(b).localeCompare(newest(a)));
  return {
    row: rows[0] ? shapeRow(rows[0]) : null,
    lastSyncedAt,
    error: sync.error ? `Could not read when Basecamp was last read: ${sync.error.message}` : null,
  };
}
