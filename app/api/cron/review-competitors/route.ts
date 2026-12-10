import { NextResponse } from "next/server";
import { cronSecretConfigured, isAuthorizedCronRequest } from "@/lib/cron/authorize";
import { watchedCronRoute } from "@/lib/job-watch/record";
import { checkAllCompetitors } from "@/lib/reviews/competitors";
import { createAdminClient } from "@/lib/supabase/admin";

/**
 * Review Pulse competitors, monthly (the 2nd). For every ORM practice, the
 * vets Google Maps shows nearby, with their rating and review count: about
 * 0.2¢ a practice. 207 when any practice failed; the job watchdog tells Tom.
 */

export const maxDuration = 800;

async function handle(request: Request) {
  if (!isAuthorizedCronRequest(request)) {
    return NextResponse.json({ error: "Unauthorized", configured: cronSecretConfigured() }, { status: 401 });
  }
  const startedAt = Date.now();
  try {
    const summary = await checkAllCompetitors(createAdminClient());
    const failedText = summary.results.filter((r) => !r.ok).map((r) => `${r.name}: ${r.error}`).join(" | ");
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
      { ok: false, error: error instanceof Error ? error.message : "Competitor check failed", ms: Date.now() - startedAt },
      { status: 500 },
    );
  }
}

export const GET = watchedCronRoute("review-competitors", handle);
export const POST = GET;
