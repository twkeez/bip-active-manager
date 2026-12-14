import { NextResponse } from "next/server";
import { cronSecretConfigured, isAuthorizedCronRequest } from "@/lib/cron/authorize";
import { watchedCronRoute } from "@/lib/job-watch/record";
import { pruneOldSyncCopies } from "@/lib/maintenance/prune";
import { createAdminClient } from "@/lib/supabase/admin";

/**
 * Database cleanup, every morning at 09:40 UTC, after the Search Console
 * (08:10) and Google Analytics (08:40) syncs. Deletes the synced copies
 * nothing reads, so the database stays under the Supabase free plan's 500 MB.
 * What is kept is set in public.prune_old_sync_copies. When there is more
 * than one run's worth (the first nights), the rest waits for the next run;
 * that is reported, not treated as a failure. A database error is a failure,
 * and the job watchdog tells Tom.
 */

export const maxDuration = 300;

async function handle(request: Request) {
  if (!isAuthorizedCronRequest(request)) {
    return NextResponse.json({ error: "Unauthorized", configured: cronSecretConfigured() }, { status: 401 });
  }
  const startedAt = Date.now();
  try {
    const totals = await pruneOldSyncCopies(createAdminClient());
    return NextResponse.json({ ok: true, ...totals, ms: Date.now() - startedAt }, { status: 200 });
  } catch (error) {
    return NextResponse.json(
      { ok: false, error: error instanceof Error ? error.message : "Database cleanup failed", ms: Date.now() - startedAt },
      { status: 500 },
    );
  }
}

// Vercel Cron calls with GET (vercel.json); POST stays for manual runs.
export const GET = watchedCronRoute("prune", handle);
export const POST = GET;
