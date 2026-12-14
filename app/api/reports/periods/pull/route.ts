import { NextResponse } from "next/server";
import { requireAdminRole } from "@/lib/auth/guard";
import { runReportPeriodPull, type ReportSource } from "@/lib/reporting/periods/pull";
import { createAdminClient } from "@/lib/supabase/admin";

/**
 * An admin's run of the stored-period pull, for one source. Same work as the
 * 6:30 AM job (app/api/cron/report-periods): only what is missing, incomplete
 * or stored under an older version is pulled, so running it again adds no
 * duplicates. Added Dec 14 2026 to pull Google Ads again once auction
 * insights were dropped, without waiting for the next morning.
 */

export const maxDuration = 800;

const SOURCES: readonly ReportSource[] = ["ga4", "search_console", "google_ads"];

export async function POST(req: Request) {
  const auth = await requireAdminRole();
  if ("response" in auth) return auth.response;

  let body: { source?: unknown };
  try {
    body = (await req.json()) as { source?: unknown };
  } catch {
    return NextResponse.json({ error: "Invalid request body" }, { status: 400 });
  }
  const source = SOURCES.find((s) => s === body.source);
  if (!source) return NextResponse.json({ error: "Name one source: ga4, search_console or google_ads." }, { status: 400 });

  const startedAt = Date.now();
  try {
    const summary = await runReportPeriodPull(createAdminClient(), { startedAt, onlySources: [source] });
    return NextResponse.json({
      ok: summary.failed === 0 && summary.blocked === 0 && summary.deferred === 0,
      ...summary,
      results: summary.results.filter((result) => result.status !== "ok"),
      ms: Date.now() - startedAt,
    });
  } catch (error) {
    return NextResponse.json(
      { ok: false, error: error instanceof Error ? error.message : "Report period pull failed", ms: Date.now() - startedAt },
      { status: 500 },
    );
  }
}
