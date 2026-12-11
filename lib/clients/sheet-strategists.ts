import type { SupabaseClient } from "@supabase/supabase-js";
import { PLACEHOLDER_STRATEGISTS, type LoadedSheetRoster, type RosterEntry } from "@/lib/basecamp/sheet-roster";
import { fetchAllRows } from "@/lib/data-integrity/fetch-all";

/**
 * THE MASTER SHEET DECIDES WHO SEES WHICH CLIENT (Tom, Dec 11 2026: "I want the
 * master sheet to be the source of truth for this tool").
 *
 * What a strategist can open is decided in the database by the clients table's
 * access rule: an admin, or someone listed in strategist_user_id /
 * strategist_user_ids. Those fields used to be filled by hand and by a one-off
 * script, so they drifted from the sheet. Now every refresh of the sheet's
 * stored copy (the morning job and the Refresh button) rewrites them from the
 * sheet's Strategist column (column I). The app never edits them otherwise.
 *
 * Nothing here reads Google: it works from the stored copy of the sheet that
 * the refresh just wrote (master_sheet_practices, via loadSheetRoster).
 *
 * People are matched to the sheet by the name they go by there: the "Name on
 * the Master Sheet" saved on the Team page, or else the first word of their
 * profile name, or else of their email. The only thing the app settles itself
 * is a name it can't match, and it never guesses: a name that fits nobody, or
 * fits two people, gives nobody access and is listed as a name to fix.
 */

/** A person who can be named in the sheet's Strategist column. */
export type SheetPerson = {
  id: string;
  email: string | null;
  full_name: string | null;
  /** Set on the Team page. Null means "use the first word of their name". */
  sheet_name: string | null;
};

/** What a client's assignment fields hold now. */
export type ClientAssignment = {
  id: number;
  account_name: string;
  marketing_strategist: string | null;
  strategist_user_id: string | null;
  strategist_user_ids: string[] | null;
};

export type AssignmentValues = {
  marketing_strategist: string | null;
  strategist_user_id: string | null;
  strategist_user_ids: string[];
};

export type AssignmentChange = {
  clientId: number;
  clientName: string;
  before: AssignmentValues;
  after: AssignmentValues;
};

export type StrategistIssues = {
  /** A Strategist name no person goes by, with the practices that carry it. */
  unknownNames: Array<{ name: string; practices: string[] }>;
  /** A Strategist name two or more people go by. Gives access to none of them. */
  sharedNames: Array<{ name: string; people: string[]; practices: string[] }>;
  /** Practices whose Strategist is blank or a placeholder such as NEED. */
  noStrategist: string[];
  /** Sheet practices with a Package that match no client record, or several. */
  unmatchedPractices: string[];
};

export type StrategistPlan = {
  changes: AssignmentChange[];
  issues: StrategistIssues;
  /** Clients the sheet gives each person, by person id. */
  clientsPerPerson: Map<string, number>;
  /** Clients matched to the sheet. Everything else ends up with no strategist (admins only). */
  matchedClients: number;
};

/** The name a person goes by in the Strategist column, lower case. Null when there is nothing to go on. */
export function sheetNameFor(person: Pick<SheetPerson, "sheet_name" | "full_name" | "email"> | null): string | null {
  if (!person) return null;
  const saved = person.sheet_name?.trim();
  if (saved) return saved.toLowerCase();
  const fromName = person.full_name?.trim().split(/\s+/)[0] ?? "";
  const fromEmail = person.email?.split("@")[0]?.split(/[._-]/)[0] ?? "";
  const name = (fromName || fromEmail).trim().toLowerCase();
  return name || null;
}

/** "Melissa/Stephanie" → ["Melissa", "Stephanie"]. Separators as the Home page already reads them. */
export function strategistParts(value: string | null | undefined): string[] {
  return (value ?? "")
    .split(/[/&,+]/)
    .map((part) => part.trim())
    .filter(Boolean);
}

export function isPlaceholderStrategist(value: string): boolean {
  return PLACEHOLDER_STRATEGISTS.has(value.trim().toLowerCase());
}

function sameIds(a: readonly string[], b: readonly string[]): boolean {
  if (a.length !== b.length) return false;
  const set = new Set(a);
  return b.every((id) => set.has(id));
}

function label(person: SheetPerson): string {
  return person.full_name?.trim() || person.email || person.id;
}

/**
 * Works out every client's assignment from the sheet. Pure: reads nothing,
 * writes nothing.
 *
 * - A client matched to a sheet row gets the people its Strategist names, and
 *   its Strategist text as the sheet has it ("Daniel/Tom").
 * - A client on no sheet row with a Package gets nobody and no Strategist
 *   text, so only admins open it. The sheet wins outright; the one-time
 *   backup table keeps what was there before (Tom, Dec 11).
 */
export function planStrategistAssignments(
  entries: readonly RosterEntry[],
  clients: readonly ClientAssignment[],
  people: readonly SheetPerson[],
): StrategistPlan {
  const byName = new Map<string, SheetPerson[]>();
  for (const person of people) {
    const name = sheetNameFor(person);
    if (!name) continue;
    byName.set(name, [...(byName.get(name) ?? []), person]);
  }

  const unknown = new Map<string, Set<string>>();
  const shared = new Map<string, Set<string>>();
  const noStrategist: string[] = [];
  const unmatchedPractices: string[] = [];
  const wanted = new Map<number, { ids: string[]; texts: string[] }>();

  for (const entry of entries) {
    if (entry.clientId == null) {
      unmatchedPractices.push(entry.practiceName);
      continue;
    }
    const slot = wanted.get(entry.clientId) ?? { ids: [], texts: [] };
    wanted.set(entry.clientId, slot);
    const text = entry.strategist?.trim() ?? "";
    if (text && !slot.texts.includes(text)) slot.texts.push(text);

    const parts = strategistParts(text);
    if (parts.length === 0 || parts.every(isPlaceholderStrategist)) {
      noStrategist.push(entry.practiceName);
      continue;
    }
    for (const part of parts) {
      if (isPlaceholderStrategist(part)) continue;
      const found = byName.get(part.toLowerCase()) ?? [];
      if (found.length === 0) {
        unknown.set(part, (unknown.get(part) ?? new Set()).add(entry.practiceName));
      } else if (found.length > 1) {
        shared.set(part, (shared.get(part) ?? new Set()).add(entry.practiceName));
      } else if (!slot.ids.includes(found[0].id)) {
        slot.ids.push(found[0].id);
      }
    }
  }

  const changes: AssignmentChange[] = [];
  const clientsPerPerson = new Map<string, number>();
  for (const client of clients) {
    const slot = wanted.get(client.id);
    const ids = slot?.ids ?? [];
    for (const id of ids) clientsPerPerson.set(id, (clientsPerPerson.get(id) ?? 0) + 1);

    const before: AssignmentValues = {
      marketing_strategist: client.marketing_strategist,
      strategist_user_id: client.strategist_user_id,
      strategist_user_ids: client.strategist_user_ids ?? [],
    };
    // Keep the single legacy field on the person it already names when the sheet
    // still names them, so it doesn't flip between people for no reason.
    const primary =
      client.strategist_user_id && ids.includes(client.strategist_user_id) ? client.strategist_user_id : (ids[0] ?? null);
    const after: AssignmentValues = {
      marketing_strategist: slot ? slot.texts.join("; ") || null : null,
      strategist_user_id: primary,
      strategist_user_ids: ids,
    };
    const changed =
      (before.marketing_strategist?.trim() || null) !== (after.marketing_strategist?.trim() || null) ||
      before.strategist_user_id !== after.strategist_user_id ||
      !sameIds(before.strategist_user_ids, after.strategist_user_ids);
    if (changed) changes.push({ clientId: client.id, clientName: client.account_name, before, after });
  }

  return {
    changes,
    issues: {
      unknownNames: [...unknown].map(([name, practices]) => ({ name, practices: [...practices].sort() })),
      sharedNames: [...shared].map(([name, practices]) => ({
        name,
        people: (byName.get(name.toLowerCase()) ?? []).map(label),
        practices: [...practices].sort(),
      })),
      noStrategist: [...new Set(noStrategist)].sort(),
      unmatchedPractices: [...new Set(unmatchedPractices)].sort(),
    },
    clientsPerPerson,
    matchedClients: wanted.size,
  };
}

/** The issues as plain sentences, for job results and the Team page. */
export function describeIssues(issues: StrategistIssues): string[] {
  const out: string[] = [];
  for (const { name, practices } of issues.unknownNames) {
    out.push(`No one goes by "${name}" on the Team page (${practices.length} practice${practices.length === 1 ? "" : "s"}: ${practices.join(", ")})`);
  }
  for (const { name, people, practices } of issues.sharedNames) {
    out.push(`"${name}" fits ${people.join(" and ")}, so neither gets ${practices.length === 1 ? "this practice" : "these practices"}: ${practices.join(", ")}`);
  }
  return out;
}

// --- Reading and writing -----------------------------------------------------

/** The sheet_name column ships as SQL that Tom runs; until then this says so. */
export const SHEET_NAME_SQL = "supabase/migrations/20261211170000_profile_sheet_name.sql";

export async function loadSheetPeople(admin: SupabaseClient): Promise<SheetPerson[]> {
  const { data, error } = await admin.from("profiles").select("id, email, full_name, sheet_name");
  if (error) {
    if (error.code === "42703" || /sheet_name/.test(error.message)) {
      throw new Error(`The "Name on the Master Sheet" column isn't in the database yet (run ${SHEET_NAME_SQL}).`);
    }
    throw new Error(`Could not read the team: ${error.message}`);
  }
  return (data ?? []) as SheetPerson[];
}

export async function loadClientAssignments(admin: SupabaseClient): Promise<ClientAssignment[]> {
  return fetchAllRows<ClientAssignment>(
    (from, to) =>
      admin
        .from("clients")
        .select("id, account_name, marketing_strategist, strategist_user_id, strategist_user_ids")
        .order("id")
        .range(from, to),
    "clients",
  );
}

/** Works out the plan from the stored sheet copy without writing anything. */
export async function previewStrategistSync(
  admin: SupabaseClient,
  roster: LoadedSheetRoster,
): Promise<StrategistPlan> {
  if (roster.error) throw new Error(roster.error);
  const [people, clients] = await Promise.all([loadSheetPeople(admin), loadClientAssignments(admin)]);
  if (people.every((person) => !sheetNameFor(person))) {
    throw new Error("No one on the Team page has a name to match against the sheet, so nothing was changed.");
  }
  return planStrategistAssignments(roster.entries, clients, people);
}

export type StrategistSyncResult = {
  plan: StrategistPlan;
  updated: number;
  /** Clients whose update failed, with the reason. Those keep yesterday's assignment. */
  failed: string[];
};

/**
 * Rewrites the assignment fields from the sheet. Only called right after the
 * stored copy was refreshed, so it never applies a stale or partial copy: when
 * the roster couldn't be built, it throws and every client keeps what it had.
 */
export async function syncStrategistsFromSheet(
  admin: SupabaseClient,
  roster: LoadedSheetRoster,
): Promise<StrategistSyncResult> {
  const plan = await previewStrategistSync(admin, roster);
  let updated = 0;
  const failed: string[] = [];
  for (const change of plan.changes) {
    const { error } = await admin.from("clients").update(change.after).eq("id", change.clientId);
    if (error) failed.push(`${change.clientName} (#${change.clientId}): ${error.message}`);
    else updated += 1;
  }
  return { plan, updated, failed };
}
