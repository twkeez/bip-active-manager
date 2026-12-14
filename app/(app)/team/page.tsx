import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getProfile } from "@/lib/auth/profile";
import { parseGrants } from "@/lib/auth/sections";
import TeamManager, { type SheetPreview, type TeamMember } from "@/components/team/team-manager";
import { loadSheetRoster } from "@/lib/basecamp/sheet-roster";
import { describeIssues, previewStrategistSync, sheetNameFor } from "@/lib/clients/sheet-strategists";
import { loadTrackingPanel } from "@/lib/clients/tracking-panel";
import { loadHiddenPanel } from "@/lib/clients/hidden-clients";

type ProfileRow = Omit<TeamMember, "grants" | "sheetName" | "matchName" | "sheetClients"> & {
  section_grants?: unknown;
  sheet_name?: string | null;
};

export default async function TeamPage() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const profile = await getProfile(supabase);
  if (profile?.role !== "admin") redirect("/dashboard");

  // Service-role read so we can also surface invited-but-not-yet-confirmed users.
  // section_grants comes from a migration applied by hand; until it is, read
  // without it and say on the page that section access can't be saved yet.
  const admin = createAdminClient();
  const read = (columns: string) =>
    admin.from("profiles").select(columns).order("full_name", { ascending: true }).returns<ProfileRow[]>();

  // Both optional columns ship as SQL run by hand; read without whichever is
  // missing and say so on the page rather than failing it.
  let grantsColumn = true;
  let sheetNameColumn = true;
  let result = await read("id, email, full_name, role, section_grants, sheet_name");
  if (result.error?.code === "42703" && /sheet_name/.test(result.error.message)) {
    sheetNameColumn = false;
    result = await read("id, email, full_name, role, section_grants");
  }
  if (result.error?.code === "42703") {
    grantsColumn = false;
    result = await read(sheetNameColumn ? "id, email, full_name, role, sheet_name" : "id, email, full_name, role");
  }
  if (result.error) throw new Error(`Could not read the team: ${result.error.message}`);

  // What the next sheet refresh would do, worked out from the stored copy of the
  // sheet (no Google read). Shown, never applied, from here.
  const roster = await loadSheetRoster(admin);
  let preview: SheetPreview;
  try {
    const plan = await previewStrategistSync(admin, roster);
    preview = {
      error: null,
      clientsPerPerson: Object.fromEntries(plan.clientsPerPerson),
      changes: plan.changes.map((change) => ({
        clientName: change.clientName,
        before: change.before.marketing_strategist,
        after: change.after.marketing_strategist,
        peopleBefore: change.before.strategist_user_ids.length,
        peopleAfter: change.after.strategist_user_ids.length,
      })),
      namesToFix: describeIssues(plan.issues),
      noStrategist: plan.issues.noStrategist,
      unmatchedPractices: plan.issues.unmatchedPractices,
    };
  } catch (error) {
    preview = {
      error: error instanceof Error ? error.message : "Could not work out who the sheet gives each client to.",
      clientsPerPerson: {},
      changes: [],
      namesToFix: [],
      noStrategist: [],
      unmatchedPractices: [],
    };
  }

  // What copying services and hours from the tracking sheet would change, from
  // the stored copies (no Google read). Applied only when copying is on.
  const tracking = await loadTrackingPanel(admin, roster);

  // Clients not on the Master Sheet, to hide by hand, and the hidden ones, to bring back.
  const hiddenClients = await loadHiddenPanel(admin, roster);

  const members: TeamMember[] = (result.data ?? []).map(({ section_grants, sheet_name, ...member }) => ({
    ...member,
    grants: member.role === "strategist" ? parseGrants(section_grants) : [],
    sheetName: sheet_name ?? null,
    matchName: sheetNameFor({ sheet_name: sheet_name ?? null, full_name: member.full_name, email: member.email }),
    sheetClients: preview.clientsPerPerson[member.id] ?? 0,
  }));

  return (
    <TeamManager
      initialMembers={members}
      currentUserId={user.id}
      grantsColumn={grantsColumn}
      sheetNameColumn={sheetNameColumn}
      preview={preview}
      tracking={tracking}
      hiddenClients={hiddenClients}
    />
  );
}
