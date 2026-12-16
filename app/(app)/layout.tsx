import { redirect } from "next/navigation";
import { activeViewAs, createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import Sidebar from "@/components/layout/sidebar";
import { getProfile } from "@/lib/auth/profile";
import { getAppMode } from "@/lib/auth/app-mode";
import { readAccess } from "@/lib/auth/access";
import ViewAsBanner from "@/components/layout/view-as-banner";
import type { ViewAsPerson } from "@/components/layout/view-as-picker";
import DataWarningBanner from "@/components/data-integrity/data-warning-banner";
import { isActiveWarning, loadOpenWarnings } from "@/lib/data-integrity/warnings";

export default async function AppLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect("/login");
  }

  // While an admin views as someone (lib/auth/view-as.ts), supabase reads as
  // that person, so this is their profile, role and sections: the sidebar is
  // theirs.
  const profile = await getProfile(supabase);
  const role = profile?.role ?? "strategist";
  const view = await activeViewAs();

  // Sections an admin granted this person (lib/auth/sections.ts). If they
  // can't be read the sidebar shows the plain strategist view; proxy.ts
  // reports the failure on the pages themselves.
  const access = await readAccess(supabase, user.id);
  const grants = access.ok ? access.access.grants : [];

  // The View as list, for an admin who isn't viewing anyone already.
  let people: ViewAsPerson[] | null = null;
  let peopleError: string | null = null;
  if (!view && role === "admin" && getAppMode() === "full") {
    const { data, error } = await createAdminClient()
      .from("profiles")
      .select("id, full_name, email, role")
      .order("full_name");
    if (error) peopleError = `The team list couldn't be read: ${error.message}`;
    else
      people = (data ?? [])
        .filter((row) => row.id !== user.id)
        .map((row) => ({ id: row.id, name: row.full_name || row.email, role: row.role === "admin" ? "admin" : "strategist" }));
  }

  const activeWarnings = (await loadOpenWarnings(supabase)).filter((warning) => isActiveWarning(warning));

  return (
    <div className="flex h-screen overflow-hidden">
      <Sidebar
        role={role}
        userName={profile?.full_name ?? ""}
        people={people}
        peopleError={peopleError}
        appMode={getAppMode()}
        grants={grants}
      />
      <main className="flex flex-1 flex-col overflow-y-auto">
        {view && <ViewAsBanner name={view.name} expiresAt={view.expiresAt} />}
        <DataWarningBanner warnings={activeWarnings} showLink={getAppMode() === "full"} />
        {children}
      </main>
    </div>
  );
}
