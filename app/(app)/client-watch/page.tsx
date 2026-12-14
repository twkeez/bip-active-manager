import { redirect } from "next/navigation";
import RosterCheck from "@/components/basecamp/roster-check";
import ResponseReportView from "@/components/basecamp/response-report-view";
import FollowupsView from "@/components/followups/followups-view";
import ClientWatchTabs from "@/components/poobah/client-watch-tabs";
import OutOfDateNotes, { type OutOfDateNote } from "@/components/poobah/out-of-date-notes";
import PoobahListView from "@/components/poobah/poobah-list-view";
import { loadRosterReport } from "@/lib/basecamp/load-roster-report";
import { STATUS_FILTERS, type StatusFilter } from "@/lib/basecamp/response-report";
import { fetchAllRows } from "@/lib/data-integrity/fetch-all";
import type { FollowupRow } from "@/lib/followups/followups";
import { loadFollowups } from "@/lib/followups/load";
import { notebookHref, notesByClient, type ClientNote } from "@/lib/poobah/notes";
import { listWatches } from "@/lib/poobah/store";
import type { PoobahSummary } from "@/lib/poobah/types";
import { loadWatchViewer } from "@/lib/poobah/viewer";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

/**
 * Client Watch: the Response Report and Poobah Client Watch as one page
 * (Dec 14, 2026; Tom: "Build it all", from the merge plan). The who's-waiting
 * report is on top, one row per Master Sheet client with a Package, and each
 * row opens that client's notes. Admins see every client, plus the Other
 * notebooks and Follow-ups tabs. Anyone else sees their own clients (the
 * Master Sheet's Strategist column, through the clients table's rule) and
 * can edit those clients' notes.
 */
export default async function ClientWatchPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string; tab?: string }>;
}) {
  const supabase = await createClient();
  const viewer = await loadWatchViewer(supabase);
  if (!viewer) redirect("/login?next=/client-watch");
  const { status, tab } = await searchParams;
  const admin = createAdminClient();

  // Notes for every client. Read with the service role, then cut down to the
  // viewer's clients below.
  let watches: PoobahSummary[] = [];
  let notesError: string | null = null;
  try {
    watches = await listWatches(admin);
  } catch (error) {
    notesError = `The client notes couldn't be read, so none are shown: ${error instanceof Error ? error.message : String(error)}`;
  }

  // The report is read with the service role for everyone, so a strategist
  // sees the same numbers an admin does, then cut down to their clients.
  const report = await loadRosterReport(admin);
  const mine = viewer.isAdmin ? report.rows : report.rows.filter((row) => row.client_id != null && viewer.clientIds!.has(row.client_id));
  const allNotes = notesByClient(watches);
  const notes: Record<number, ClientNote> = {};
  for (const row of mine) if (row.client_id != null && allNotes[row.client_id]) notes[row.client_id] = allNotes[row.client_id];

  const outOfDate: OutOfDateNote[] = [];
  const listed = new Set<number>();
  for (const row of mine) {
    if (row.client_id == null || listed.has(row.client_id)) continue;
    const note = notes[row.client_id];
    if (note?.freshness.state !== "out_of_date") continue;
    listed.add(row.client_id);
    outOfDate.push({
      clientId: row.client_id,
      name: row.account_name,
      strategist: viewer.isAdmin ? row.marketing_strategist : null,
      reason: note.freshness.reason,
      href: notebookHref(row.client_id, note),
    });
  }
  outOfDate.sort((a, b) => (a.strategist ?? "").localeCompare(b.strategist ?? "") || a.name.localeCompare(b.name));

  const notesProblem = notesError ? (
    <p className="rounded-md border border-red-500/40 bg-red-500/10 px-3 py-2 text-sm text-red-200">{notesError}</p>
  ) : null;
  const initialStatus = STATUS_FILTERS.includes(status as StatusFilter) ? (status as StatusFilter) : null;

  if (!viewer.isAdmin) {
    return (
      <ResponseReportView
        rows={mine}
        rosterApplied={report.rosterApplied}
        ignored={[]}
        staff={[]}
        openFollowups={[]}
        lastSyncedAt={report.lastSyncedAt}
        loadError={report.loadError}
        initialStatus={initialStatus}
        notes={notes}
        canManage={false}
        tabs={
          <>
            {notesProblem}
            <OutOfDateNotes notes={outOfDate} open />
          </>
        }
      />
    );
  }

  // Admins: Clients | Other notebooks | Follow-ups.
  const followups = await loadFollowups(supabase);
  const rosterClientIds = new Set(report.rows.map((row) => row.client_id).filter((id): id is number => id != null));
  const otherWatches = watches.filter((watch) => watch.client_id == null || !rosterClientIds.has(watch.client_id));
  const active = tab === "followups" ? "followups" : tab === "other" ? "other" : "clients";
  const tabs = <ClientWatchTabs active={active} otherNotebooks={otherWatches.length} openFollowups={followups.open.length} />;

  if (active === "followups") {
    return <FollowupsView open={followups.open} done={followups.done} loadError={followups.loadError} tabs={tabs} />;
  }

  if (active === "other") {
    let clients: { id: number; name: string }[] = [];
    let loadError = notesError;
    try {
      const rows = await fetchAllRows<{ id: number; account_name: string | null; public_name: string | null }>(
        (from, to) => admin.from("clients").select("id,account_name,public_name").is("hidden_at", null).order("id").range(from, to),
        "clients",
      );
      clients = rows
        .map((row) => ({ id: row.id, name: row.public_name?.trim() || row.account_name?.trim() || `Client ${row.id}` }))
        .sort((a, b) => a.name.localeCompare(b.name));
    } catch (error) {
      loadError = loadError ?? (error instanceof Error ? error.message : "Could not load the client list.");
    }
    return <PoobahListView watches={otherWatches} clients={clients} loadError={loadError} tabs={tabs} />;
  }

  const [staffResult, followupResult] = await Promise.all([
    // Profiles are RLS-restricted to your own row, so the teammate list for
    // "Notify strategist" is read with the service role (names and emails only).
    admin.from("profiles").select("full_name,email").not("email", "is", null),
    // Your own notes only: scheduled client-update reminders live on Follow-ups.
    supabase.from("strategist_followups").select("*").eq("state", "open").eq("kind", "note"),
  ]);
  const staff = ((staffResult.data ?? []) as { full_name: string | null; email: string | null }[])
    .filter((person) => person.email)
    .map((person) => ({ name: person.full_name?.trim() || person.email!, email: person.email!.toLowerCase() }))
    .sort((a, b) => a.name.localeCompare(b.name));

  return (
    <ResponseReportView
      rows={report.rows}
      otherRows={report.otherRows}
      excludedRows={report.excludedRows}
      rosterApplied={report.rosterApplied}
      ignored={report.ignored}
      staff={staff}
      openFollowups={(followupResult.data ?? []) as FollowupRow[]}
      lastSyncedAt={report.lastSyncedAt}
      loadError={report.loadError}
      initialStatus={initialStatus}
      notes={notes}
      canManage
      tabs={
        <>
          {tabs}
          {notesProblem}
          <RosterCheck roster={report.roster} integrity={report.integrity} />
          <OutOfDateNotes notes={outOfDate} open={false} />
        </>
      }
    />
  );
}
