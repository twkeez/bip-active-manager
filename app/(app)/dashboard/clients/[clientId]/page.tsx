import { notFound, redirect } from "next/navigation";
import ClientWorkspace from "@/components/dashboard/client-workspace";
import { loadClientWorkspaceData } from "@/lib/dashboard/load-client-workspace-data";
import { loadClientBackground } from "@/lib/dashboard/load-client-background";
import { getProfile, isAdmin } from "@/lib/auth/profile";
import { createClient } from "@/lib/supabase/server";

type Params = Promise<{ clientId: string }>;
type SearchParams = Promise<{ tab?: string }>;

/**
 * The client page. Since the Dec 14, 2026 slim-down it is one alert-first page
 * plus the Connections screen (?tab=connections). Every other ?tab= link (the
 * older tab set, and the hidden old workspace's tabs) lands back on the page,
 * so old bookmarks and links still open the client. Onboarding goes to the
 * Onboarding page, which holds the same workspace. The SEO audit due alert is
 * off until an audit schedule is decided; the schedule table and seoAuditDueOf
 * are kept for it.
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
    return <ClientWorkspace {...data} view="connections" isAdminUser={admin} background={null} />;
  }

  const background = await loadClientBackground(supabase, clientId);
  return (
    <ClientWorkspace
      {...data}
      view="page"
      isAdminUser={admin}
      background={background}
    />
  );
}
