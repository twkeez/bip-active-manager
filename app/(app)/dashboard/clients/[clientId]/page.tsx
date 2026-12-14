import { notFound, redirect } from "next/navigation";
import ClientWorkspace from "@/components/dashboard/client-workspace";
import { loadClientWorkspaceData } from "@/lib/dashboard/load-client-workspace-data";
import { loadClientBackground } from "@/lib/dashboard/load-client-background";
import { getProfile, isAdmin } from "@/lib/auth/profile";
import { seoAuditDueOf } from "@/lib/site-audit/seo-audit-schedule";
import { createClient } from "@/lib/supabase/server";

type Params = Promise<{ clientId: string }>;
type SearchParams = Promise<{ tab?: string }>;

/**
 * The client page. Since the Dec 14, 2026 slim-down it is one alert-first page
 * plus the Connections screen (?tab=connections). Every other ?tab= link (the
 * older tab set, and the hidden old workspace's tabs) lands back on the page,
 * so old bookmarks and links still open the client. Onboarding goes to the
 * Onboarding page, which holds the same workspace.
 */
export default async function ClientWorkspacePage({
  params,
  searchParams,
}: {
  params: Params;
  searchParams: SearchParams;
}) {
  const { clientId: clientIdRaw } = await params;
  const query = await searchParams;
  const clientId = Number(clientIdRaw);
  if (!Number.isInteger(clientId) || clientId <= 0) {
    notFound();
  }
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    redirect("/login");
  }
  const profile = await getProfile(supabase);
  const admin = isAdmin(profile);

  const tab = query.tab?.trim();
  if (tab && tab !== "connections") {
    if (tab === "onboarding" && admin) redirect(`/onboarding?client=${clientId}`);
    redirect(`/dashboard/clients/${clientId}`);
  }

  const data = await loadClientWorkspaceData(supabase, clientId);
  if (!data) {
    notFound();
  }

  if (tab === "connections") {
    return <ClientWorkspace {...data} view="connections" isAdminUser={admin} background={null} seoAuditDue={null} />;
  }

  const background = await loadClientBackground(supabase, clientId);
  // The viewer's own recurring SEO audit for this client (the table's rule
  // only returns schedules the viewer owns). Read failures show no alert
  // rather than a false one, and are logged.
  const { data: schedule, error: scheduleError } = await supabase
    .from("client_seo_audit_schedules")
    .select("next_due_at,last_completed_at,is_active")
    .eq("client_id", clientId)
    .eq("owner_user_id", user.id)
    .maybeSingle();
  if (scheduleError) console.error("[client page] SEO audit schedule read failed:", scheduleError.message);

  return (
    <ClientWorkspace
      {...data}
      view="page"
      isAdminUser={admin}
      background={background}
      seoAuditDue={seoAuditDueOf(schedule ?? null)}
    />
  );
}
