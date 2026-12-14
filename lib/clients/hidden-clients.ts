import type { SupabaseClient } from "@supabase/supabase-js";
import type { LoadedSheetRoster } from "@/lib/basecamp/sheet-roster";
import { fetchAllRows } from "@/lib/data-integrity/fetch-all";

/**
 * Hiding a client (Tom, Dec 14). Nothing is deleted: a hidden client keeps
 * every record and drops out of the client lists and the morning jobs, which
 * read clients with `.is("hidden_at", null)`. An admin brings it back from the
 * Team page.
 *
 * Hiding is by hand, never automatic. The Team page lists the clients that
 * aren't on the Master Sheet at all so an admin can hide them, but a client
 * being onboarded or in a website build can be missing from the sheet for a
 * while and still be real work.
 */

export type HideableClient = {
  id: number;
  account_name: string;
  onboarding_status: string | null;
  hidden_at: string | null;
  hidden_by: string | null;
};

export type HiddenPanelData = {
  /** Set when the panel can't be worked out. Never an empty list passed off as real. */
  error: string | null;
  /** The database step hasn't been run yet, so nothing can be hidden. */
  setupNeeded: boolean;
  /** Shown clients that aren't on the Master Sheet at all, with or without a Package. */
  notOnSheet: Array<{ id: number; name: string; onboarding: boolean }>;
  hidden: Array<{ id: number; name: string; hiddenAt: string; hiddenBy: string | null }>;
};

const EMPTY: Omit<HiddenPanelData, "error" | "setupNeeded"> = { notOnSheet: [], hidden: [] };

/** Client ids the Master Sheet names: matched Package rows, name look-alikes it can't tell apart, and no-Package rows. */
export function clientIdsOnSheet(roster: Pick<LoadedSheetRoster, "entries" | "noPackageClientIds">): Set<number> {
  const ids = new Set<number>(roster.noPackageClientIds);
  for (const entry of roster.entries) {
    if (entry.clientId != null) ids.add(entry.clientId);
    // Several clients share the name: any of them could be the one, so none is offered for hiding.
    if (entry.state === "ambiguous") for (const c of entry.candidates) ids.add(c.clientId);
  }
  return ids;
}

export function planHiddenPanel(
  clients: HideableClient[],
  roster: Pick<LoadedSheetRoster, "entries" | "noPackageClientIds">,
): Omit<HiddenPanelData, "error" | "setupNeeded"> {
  const onSheet = clientIdsOnSheet(roster);
  const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name);
  const notOnSheet = clients
    .filter((c) => c.hidden_at == null && !onSheet.has(c.id))
    .map((c) => ({ id: c.id, name: c.account_name, onboarding: c.onboarding_status === "active" }))
    .sort(byName);
  const hidden = clients
    .filter((c): c is HideableClient & { hidden_at: string } => c.hidden_at != null)
    .map((c) => ({ id: c.id, name: c.account_name, hiddenAt: c.hidden_at, hiddenBy: c.hidden_by }))
    .sort(byName);
  return { notOnSheet, hidden };
}

export function isMissingHiddenColumn(message: string): boolean {
  return /hidden_at|hidden_by/.test(message);
}

export async function loadHiddenPanel(admin: SupabaseClient, roster: LoadedSheetRoster): Promise<HiddenPanelData> {
  let clients: HideableClient[];
  try {
    clients = await fetchAllRows<HideableClient>(
      (from, to) =>
        admin.from("clients").select("id,account_name,onboarding_status,hidden_at,hidden_by").order("id").range(from, to),
      "clients",
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (isMissingHiddenColumn(message)) return { ...EMPTY, error: null, setupNeeded: true };
    return { ...EMPTY, error: `Could not read the clients: ${message}`, setupNeeded: false };
  }
  const plan = planHiddenPanel(clients, roster);
  // Without the sheet, every client would look missing from it. Still show the hidden ones.
  if (roster.error) return { ...EMPTY, hidden: plan.hidden, error: `Can't tell which clients are on the Master Sheet: ${roster.error}`, setupNeeded: false };
  return { ...plan, error: null, setupNeeded: false };
}
