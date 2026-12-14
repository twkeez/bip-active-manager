import { NextResponse } from "next/server";
import { requireAdminRole } from "@/lib/auth/guard";
import { runSearchConsoleAccessCheck, type SiteToCheck } from "@/lib/seo/access-check";
import { createAdminClient } from "@/lib/supabase/admin";

/**
 * Admin-only, read-only: for each client whose stored Search Console pull for
 * a month is not complete, what Google and the site itself show about access,
 * grouped by what would fix it. Changes nothing and verifies nothing (see
 * lib/seo/access-check.ts). Asked for by Tom, Dec 14 2026.
 */

export const maxDuration = 800;

export async function POST(req: Request) {
  const auth = await requireAdminRole();
  if ("response" in auth) return auth.response;
  const body = (await req.json().catch(() => ({}))) as { month?: unknown };
  const month = typeof body.month === "string" && /^\d{4}-\d{2}$/.test(body.month) ? body.month : "2026-11";

  const admin = createAdminClient();
  const startedAt = Date.now();
  try {
    const { data: periods, error: periodsError } = await admin
      .from("report_periods")
      .select("id, client_id")
      .eq("kind", "month")
      .eq("start_date", `${month}-01`);
    if (periodsError) throw new Error(periodsError.message);
    const periodIds = (periods ?? []).map((p) => p.id as number);
    const clientByPeriod = new Map((periods ?? []).map((p) => [p.id as number, p.client_id as number]));

    const sources: Array<{ period_id: number; status: string; error: string | null }> = [];
    for (let i = 0; i < periodIds.length; i += 200) {
      const { data, error } = await admin
        .from("report_period_sources")
        .select("period_id, status, error")
        .eq("source", "search_console")
        .in("period_id", periodIds.slice(i, i + 200));
      if (error) throw new Error(error.message);
      sources.push(...((data ?? []) as typeof sources));
    }
    const notComplete = sources.filter((s) => s.status !== "completed");
    const clientIds = [...new Set(notComplete.map((s) => clientByPeriod.get(s.period_id)).filter((id): id is number => id != null))];

    const { data: clients, error: clientsError } = await admin
      .from("clients")
      .select("id, account_name, sc_url, website, ga4_property_id")
      .in("id", clientIds.length ? clientIds : [-1]);
    if (clientsError) throw new Error(clientsError.message);
    const errorByClient = new Map(notComplete.map((s) => [clientByPeriod.get(s.period_id), `${s.status}: ${s.error ?? ""}`.slice(0, 300)]));

    const sites: SiteToCheck[] = (clients ?? [])
      .map((c) => ({
        clientId: c.id as number,
        accountName: String(c.account_name ?? ""),
        propertyUrl: String(c.sc_url || c.website || ""),
        website: String(c.website || c.sc_url || "").replace(/^sc-domain:/, ""),
        ga4PropertyId: (c.ga4_property_id as string | null) ?? null,
        storedError: errorByClient.get(c.id as number) ?? null,
      }))
      .sort((a, b) => a.accountName.localeCompare(b.accountName));

    const report = await runSearchConsoleAccessCheck(admin, sites);
    return NextResponse.json({ ok: true, month, ...report, ms: Date.now() - startedAt });
  } catch (error) {
    return NextResponse.json({ ok: false, error: error instanceof Error ? error.message : "Check failed", ms: Date.now() - startedAt }, { status: 500 });
  }
}
