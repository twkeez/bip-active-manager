import { redirect } from "next/navigation";
import HomeView from "@/components/home/home-view";
import { getProfile } from "@/lib/auth/profile";
import { loadRosterReport } from "@/lib/basecamp/load-roster-report";
import { buildHomeSummary, chooseHomeView, strategistNames, viewerSheetNames } from "@/lib/home/home-summary";
import { loadMonthlyList } from "@/lib/reporting/monthly-list";
import { defaultReportMonth } from "@/lib/reporting/monthly";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { loadSheetIssuesBox, sheetLinks } from "@/lib/clients/sheet-issues";

export const dynamic = "force-dynamic";

/**
 * Home: where a strategist starts the day. Who's waiting on us (the Response
 * Report's Basecamp data) and last month's reports (Monthly reports), for the
 * viewer's own clients (by the Master Sheet's Strategist column) or for everyone. Read-only; every action happens on the
 * page each line links to.
 */
export default async function HomePage({ searchParams }: { searchParams: Promise<{ view?: string }> }) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const profile = await getProfile(supabase);
  const isAdmin = profile?.role === "admin";
  const month = defaultReportMonth();

  const [report, monthly, sheetIssues] = await Promise.all([
    loadRosterReport(supabase),
    loadMonthlyList(supabase, month, isAdmin),
    // Only the sheet keepers get a box; null for everyone else.
    loadSheetIssuesBox(createAdminClient(), { id: user.id, isAdmin }),
  ]);

  // My clients: roster clients whose Strategist on the Master Sheet names you.
  // The Name on the Master Sheet column ships as SQL run by hand; until it is,
  // this falls back to the first word of your name.
  const { data: sheetNameRow, error: sheetNameError } = await supabase
    .from("profiles")
    .select("sheet_name")
    .eq("id", user.id)
    .maybeSingle<{ sheet_name: string | null }>();
  const names = viewerSheetNames(profile ? { ...profile, sheet_name: sheetNameRow?.sheet_name ?? null } : null);
  const sheetStrategist = new Map<number, string | null>();
  const mine = new Set<number>();
  for (const entry of report.roster.entries) {
    if (entry.clientId == null) continue;
    if (!sheetStrategist.has(entry.clientId)) sheetStrategist.set(entry.clientId, entry.strategist);
    if (strategistNames(entry.strategist, names)) mine.add(entry.clientId);
  }
  // Without the sheet there's no way to tell whose clients are whose: say so and show everyone.
  const sheetNameUnreadable = sheetNameError && sheetNameError.code !== "42703" ? sheetNameError.message : null;
  const mineError = report.roster.error
    ? `The Master Sheet couldn't be read, so this shows everyone. ${report.roster.error}`
    : sheetNameUnreadable
      ? `Your Name on the Master Sheet couldn't be read, so this shows everyone. ${sheetNameUnreadable}`
    : names.length === 0
      ? "Your profile has no name to look for in the Master Sheet's Strategist column, so this shows everyone."
      : null;

  const { view: requested } = await searchParams;
  const view = mineError ? "all" : chooseHomeView(requested, mine.size);

  const summary = buildHomeSummary({
    reportRows: report.rows,
    monthlyRows: monthly.error ? [] : monthly.rows,
    view,
    mine,
    sheetStrategist,
  });

  return (
    <HomeView
      summary={summary}
      view={view}
      mineCount={mine.size}
      mineError={mineError}
      sheetName={names[0] ?? null}
      month={month}
      reportLoad={{
        rosterApplied: report.rosterApplied,
        lastSyncedAt: report.lastSyncedAt,
        loadError: report.loadError,
      }}
      monthlyLoad={{ error: monthly.error, warnings: monthly.warnings, statesTracked: monthly.statesTracked }}
      sheetIssues={sheetIssues}
      sheetLinks={sheetLinks()}
    />
  );
}
