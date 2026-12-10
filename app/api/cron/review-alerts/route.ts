import { NextResponse } from "next/server";
import { cronSecretConfigured, isAuthorizedCronRequest } from "@/lib/cron/authorize";
import { watchedCronRoute } from "@/lib/job-watch/record";
import { runReviewAlerts } from "@/lib/reviews/alert-job";
import { createAdminClient } from "@/lib/supabase/admin";

/**
 * Review Pulse alerts, nightly, after the Business Profile sync (09:10 UTC).
 *
 * For each ORM client whose Google review count went up, pulls the newest
 * reviews (DataForSEO, about 0.3 cents each) and emails an alert, with a
 * suggested reply, for any new one- or two-star review. Also alerts when the
 * shown rating drops a tenth. 207 when any practice failed; the job watchdog
 * tells Tom about failures, timeouts and missed runs.
 */

export const maxDuration = 800;

async function handle(request: Request) {
  if (!isAuthorizedCronRequest(request)) {
    return NextResponse.json({ error: "Unauthorized", configured: cronSecretConfigured() }, { status: 401 });
  }
  const startedAt = Date.now();
  try {
    const summary = await runReviewAlerts(createAdminClient());
    const failedText = summary.results.filter((r) => r.status === "failed").map((r) => `${r.name}: ${r.detail}`).join(" | ");
    return NextResponse.json(
      {
        ok: summary.failed === 0,
        ...summary,
        ...(summary.failed > 0 ? { error: failedText.slice(0, 280) } : {}),
        ms: Date.now() - startedAt,
      },
      { status: summary.failed === 0 ? 200 : 207 },
    );
  } catch (error) {
    return NextResponse.json(
      { ok: false, error: error instanceof Error ? error.message : "Review alerts failed", ms: Date.now() - startedAt },
      { status: 500 },
    );
  }
}

// Vercel Cron calls with GET (vercel.json); POST stays for manual runs.
export const GET = watchedCronRoute("review-alerts", handle);
export const POST = GET;
