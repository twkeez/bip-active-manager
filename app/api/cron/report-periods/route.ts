import { NextResponse } from "next/server";
import { cronSecretConfigured, isAuthorizedCronRequest } from "@/lib/cron/authorize";
import { watchedCronRoute } from "@/lib/job-watch/record";
import { runReportPeriodPull } from "@/lib/reporting/periods/pull";
import { nightlyOutcome } from "@/lib/sync/nightly-response";
import { createAdminClient } from "@/lib/supabase/admin";

/**
 * Stored report periods, every morning.
 *
 * Pulls each settled calendar month and quarter once (on the 5th of the next
 * month) from Google Analytics, Search Console and Google Ads, and stores it
 * for reports (lib/reporting/periods/pull.ts). Most mornings nothing is due
 * and it finishes at once. 207 when a pull failed, was refused or was not
 * reached in time, so the job watchdog emails Tom.
 */

export const maxDuration = 800;

async function handle(request: Request) {
  if (!isAuthorizedCronRequest(request)) {
    return NextResponse.json({ error: "Unauthorized", configured: cronSecretConfigured() }, { status: 401 });
  }
  const startedAt = Date.now();
  try {
    const summary = await runReportPeriodPull(createAdminClient(), { startedAt });
    const outcome = nightlyOutcome(summary);
    return NextResponse.json(
      {
        ok: outcome.complete,
        ...summary,
        ...(outcome.summaryText ? { error: outcome.summaryText } : {}),
        results: summary.results.filter((result) => result.status !== "ok"),
        ms: Date.now() - startedAt,
      },
      { status: outcome.complete ? 200 : 207 },
    );
  } catch (error) {
    return NextResponse.json(
      { ok: false, error: error instanceof Error ? error.message : "Report period pull failed", ms: Date.now() - startedAt },
      { status: 500 },
    );
  }
}

// Vercel Cron calls with GET (vercel.json); POST stays for manual runs.
export const GET = watchedCronRoute("report-periods", handle);
export const POST = GET;
