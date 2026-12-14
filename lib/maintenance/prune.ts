import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * Nightly cleanup of synced copies nothing reads (Tom, Dec 14: "Lets get rid
 * of things we aren't actively using."). The rules live in the database
 * function public.prune_old_sync_copies
 * (supabase/migrations/20261214180000_prune_old_sync_copies.sql), so the
 * one-time cleanup Tom runs and this nightly job delete exactly the same
 * things. Each call deletes one small batch; this keeps calling until the
 * function says it is done or the time budget runs out (the rest waits for
 * the next night).
 */

export type PruneTotals = {
  done: boolean;
  calls: number;
  searchConsoleCopiesDeleted: number;
  searchConsoleCopiesTrimmed: number;
  searchRowsDeleted: number;
  analyticsCopiesDeleted: number;
  adsCopiesDeleted: number;
  jobLogRowsDeleted: number;
  left: Record<string, number>;
};

type PruneResult = Record<string, number | boolean>;

const BATCH = 20;

export async function pruneOldSyncCopies(
  admin: SupabaseClient,
  budgetMs = 240_000,
): Promise<PruneTotals> {
  const started = Date.now();
  const totals: PruneTotals = {
    done: false,
    calls: 0,
    searchConsoleCopiesDeleted: 0,
    searchConsoleCopiesTrimmed: 0,
    searchRowsDeleted: 0,
    analyticsCopiesDeleted: 0,
    adsCopiesDeleted: 0,
    jobLogRowsDeleted: 0,
    left: {},
  };
  const num = (value: unknown) => (typeof value === "number" ? value : 0);

  while (Date.now() - started < budgetMs) {
    const { data, error } = await admin.rpc("prune_old_sync_copies", { max_copies: BATCH });
    if (error) {
      // Most likely the database step that creates the function hasn't run.
      throw new Error(`Database cleanup failed: ${error.message}`);
    }
    const result = (data ?? {}) as PruneResult;
    totals.calls += 1;
    totals.searchConsoleCopiesDeleted += num(result.search_console_copies_deleted);
    totals.searchConsoleCopiesTrimmed += num(result.search_console_copies_trimmed);
    totals.searchRowsDeleted += num(result.search_rows_deleted);
    totals.analyticsCopiesDeleted += num(result.analytics_copies_deleted);
    totals.adsCopiesDeleted += num(result.ads_copies_deleted);
    totals.jobLogRowsDeleted += num(result.job_log_rows_deleted);
    totals.left = {
      searchConsoleCopiesToDelete: num(result.search_console_copies_left_to_delete),
      searchConsoleCopiesToTrim: num(result.search_console_copies_left_to_trim),
      analyticsCopies: num(result.analytics_copies_left),
      adsCopies: num(result.ads_copies_left),
      jobLogRows: num(result.job_log_rows_left),
    };
    if (result.done === true) {
      totals.done = true;
      break;
    }
  }
  return totals;
}
