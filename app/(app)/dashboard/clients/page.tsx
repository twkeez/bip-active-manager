import { createClient } from "@/lib/supabase/server";
import { redirect } from "next/navigation";
import { ClientsDirectory } from "@/components/clients/clients-directory";
import type { ClientRow } from "@/lib/types/client";
import SheetIssuesBox from "@/components/home/sheet-issues-box";
import { getAppMode } from "@/lib/auth/app-mode";
import { getProfile } from "@/lib/auth/profile";
import { loadSheetIssuesBox, sheetLinks } from "@/lib/clients/sheet-issues";
import { createAdminClient } from "@/lib/supabase/admin";

export default async function ClientsPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  // The redesigned directory needs identity, strategist, lifecycle state and
  // the five service flags — nothing else. Signals, thread previews and
  // freshness are deliberately not loaded here any more.
  const { data, error } = await supabase
    .from("clients")
    .select(
      "id, account_name, marketing_strategist, onboarding_status, awaiting_website_launch, seo, ppc, smm, orm, blog, tier",
    )
    .is("hidden_at", null)
    .order("account_name", { ascending: true });

  if (error) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center p-8">
        <p className="max-w-md text-center text-sm text-red-500">
          Could not load clients: {error.message}
        </p>
      </div>
    );
  }

  // Sheet issues live on Home. An admin or sheet keeper who can't open Home
  // (not an admin, or on the team app) sees them here, where their app opens.
  const profile = await getProfile(supabase);
  const isAdmin = profile?.role === "admin";
  const homeReachable = isAdmin && getAppMode() === "full";
  const sheetIssues = homeReachable ? null : await loadSheetIssuesBox(createAdminClient(), { id: user.id, isAdmin });
  const hasIssues = sheetIssues && (sheetIssues.error || sheetIssues.issues.length > 0 || sheetIssues.reports.length > 0);

  return (
    <>
      {hasIssues && (
        <div className="mx-auto w-full max-w-[1230px] px-[34px] pt-[30px]">
          <SheetIssuesBox box={sheetIssues} sheetLinks={sheetLinks()} />
        </div>
      )}
      <ClientsDirectory clients={(data ?? []) as ClientRow[]} />
    </>
  );
}
