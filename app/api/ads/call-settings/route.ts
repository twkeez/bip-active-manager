import { NextResponse } from "next/server";
import { loadCallSettings } from "@/lib/ads/call-settings";
import { getProfile } from "@/lib/auth/profile";
import { isMonthKey } from "@/lib/reporting/monthly";
import { monthPeriod } from "@/lib/reporting/periods/dates";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

export const maxDuration = 300;

/**
 * Admins: each Google Ads account's call conversion settings, and what the
 * month's Leads were made of (?month=2026-11). Read-only.
 */
export async function GET(request: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ ok: false, error: "Sign in first." }, { status: 401 });
  const profile = await getProfile(supabase);
  if (profile?.role !== "admin") return NextResponse.json({ ok: false, error: "Admins only." }, { status: 403 });
  const month = new URL(request.url).searchParams.get("month");
  if (!isMonthKey(month)) return NextResponse.json({ ok: false, error: "Give ?month=YYYY-MM." }, { status: 400 });
  const period = monthPeriod(Number(month.slice(0, 4)), Number(month.slice(5, 7)));
  try {
    const accounts = await loadCallSettings(createAdminClient(), period.start, period.end);
    return NextResponse.json({ ok: true, month, accounts });
  } catch (error) {
    return NextResponse.json({ ok: false, error: error instanceof Error ? error.message : "Failed" }, { status: 500 });
  }
}
