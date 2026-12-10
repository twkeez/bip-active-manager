import { NextResponse } from "next/server";
import { cronSecretConfigured, isAuthorizedCronRequest } from "@/lib/cron/authorize";
import { watchedCronRoute } from "@/lib/job-watch/record";
import { runReviewThemes } from "@/lib/reviews/themes";
import { createAdminClient } from "@/lib/supabase/admin";

/**
 * Review Pulse themes, monthly (the 3rd). For every ORM practice: pull its
 * newest 100 Google reviews (about 1.5¢), then Claude summarises the last 12
 * months of review text (about 5¢). 207 when any practice failed; the job
 * watchdog tells Tom.
 */

export const maxDuration = 800;

async function handle(request: Request) {
  if (!isAuthorizedCronRequest(request)) {
    return NextResponse.json({ error: "Unauthorized", configured: cronSecretConfigured() }, { status: 401 });
  }
  const startedAt = Date.now();
  try {
    const summary = await runReviewThemes(createAdminClient());
    const failedText = summary.results.filter((r) => !r.ok).map((r) => `${r.name}: ${r.detail}`).join(" | ");
    return NextResponse.json(
      {
        ok: summary.failed === 0,
        ...summary,
        results: summary.results.filter((r) => !r.ok),
        ...(summary.failed > 0 ? { error: failedText.slice(0, 280) } : {}),
        ms: Date.now() - startedAt,
      },
      { status: summary.failed === 0 ? 200 : 207 },
    );
  } catch (error) {
    return NextResponse.json(
      { ok: false, error: error instanceof Error ? error.message : "Review themes failed", ms: Date.now() - startedAt },
      { status: 500 },
    );
  }
}

export const GET = watchedCronRoute("review-themes", handle);
export const POST = GET;
