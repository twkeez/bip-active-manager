import type { RosterEntry } from "@/lib/basecamp/sheet-roster";
import { normalizeClientName } from "@/lib/clients/normalize-name";
import { isServiceActive, norm } from "@/lib/clients/service-active";

/**
 * THE TRACKING SHEET DECIDES EACH CLIENT'S SERVICES AND HOURS (Tom, Dec 11 2026:
 * "The master sheet or the marketing services tracking sheet are the points of
 * truth the app should feed off of").
 *
 * "Marketing Services Tracking 2026", tab "Marketing Services", lists every
 * marketing client with its strategist, package hours, strategist hours and
 * the five services. The morning job reads it once and stores a copy
 * (tracking_sheet_accounts). When copying is turned on, the same job writes
 * those values onto each client, and the app no longer lets anyone edit them:
 * a wrong value is fixed on the sheet, and the "This looks wrong" button tells
 * the people who keep the sheet.
 *
 * Everything in this file is pure: it reads nothing and writes nothing.
 */

// --- The sheet ----------------------------------------------------------------

/** One account row of the Marketing Services tab, as typed. */
export type TrackingAccount = {
  /** Row number on the sheet, for pointing people at it. */
  row: number;
  account: string;
  normalizedName: string;
  strategist: string | null;
  totalPackageHours: string | null;
  hoursForStrategist: string | null;
  blog: string | null;
  smm: string | null;
  seo: string | null;
  ppc: string | null;
  orm: string | null;
};

/** Header text (lower case, single spaces) → field. The sheet's own wording. */
const HEADERS = {
  account: "account",
  strategist: "marketing strategist",
  totalPackageHours: "total package hours",
  hoursForStrategist: "hours for strategist",
  blog: "blog",
  smm: "smm",
  seo: "seo",
  ppc: "ppc",
  orm: "orm",
} as const;

type HeaderKey = keyof typeof HEADERS;

function headerText(cell: string | undefined): string {
  return norm(cell).toLowerCase();
}

function cellOrNull(value: string | undefined): string | null {
  const text = norm(value);
  return text ? text : null;
}

/**
 * Reads the account rows. Columns are found by their header text, not by
 * position, so a moved column still reads right and a renamed one fails loudly
 * instead of copying the wrong thing.
 */
export function parseTrackingSheet(grid: readonly (readonly string[])[]): TrackingAccount[] {
  const headerIndex = grid.findIndex((row) => row.some((cell) => headerText(cell) === HEADERS.account));
  if (headerIndex === -1) {
    throw new Error('Could not find the header row: no column is headed "Account".');
  }
  const header = grid[headerIndex].map(headerText);
  const columns = {} as Record<HeaderKey, number>;
  const missing: string[] = [];
  for (const key of Object.keys(HEADERS) as HeaderKey[]) {
    const index = header.indexOf(HEADERS[key]);
    if (index === -1) missing.push(HEADERS[key]);
    columns[key] = index;
  }
  if (missing.length > 0) {
    throw new Error(`The header row is missing ${missing.map((m) => `"${m}"`).join(", ")}. Nothing was copied.`);
  }

  const accounts: TrackingAccount[] = [];
  for (let i = headerIndex + 1; i < grid.length; i += 1) {
    const row = grid[i];
    const account = norm(row[columns.account]);
    if (!account) continue;
    accounts.push({
      row: i + 1,
      account,
      normalizedName: normalizeClientName(account),
      strategist: cellOrNull(row[columns.strategist]),
      totalPackageHours: cellOrNull(row[columns.totalPackageHours]),
      hoursForStrategist: cellOrNull(row[columns.hoursForStrategist]),
      blog: cellOrNull(row[columns.blog]),
      smm: cellOrNull(row[columns.smm]),
      seo: cellOrNull(row[columns.seo]),
      ppc: cellOrNull(row[columns.ppc]),
      orm: cellOrNull(row[columns.orm]),
    });
  }
  return accounts;
}

// --- What the sheet's codes mean in the app -----------------------------------

/** The off value the app already uses for a service (SERVICE_OFF). */
export const OFF = "N";

/** The fields the sheet decides. Locked everywhere else in the app. */
export const SHEET_SERVICE_FIELDS = ["seo", "ppc", "smm", "orm", "blog"] as const;
export const SHEET_HOURS_FIELDS = ["total_package_hours", "hours_for_strategist"] as const;
export const SHEET_LOCKED_FIELDS = [...SHEET_SERVICE_FIELDS, ...SHEET_HOURS_FIELDS] as const;

export type SheetServiceField = (typeof SHEET_SERVICE_FIELDS)[number];
export type SheetHoursField = (typeof SHEET_HOURS_FIELDS)[number];
export type SheetField = (typeof SHEET_LOCKED_FIELDS)[number];

export const SHEET_FIELD_LABELS: Record<SheetField, string> = {
  seo: "SEO",
  ppc: "PPC",
  smm: "Social media",
  orm: "Reviews (ORM)",
  blog: "Blog posts",
  total_package_hours: "Package hours",
  hours_for_strategist: "Strategist hours",
};

/** F, P, PP as the app spells them. */
const LEVELS: Record<string, string> = {
  f: "Foundation",
  p: "Premium",
  pp: "Premium Plus",
};

/** Read as "this service is off". */
const OFF_CODES = new Set(["n", "0", "no", "none", "-"]);

export type Translated = { ok: true; value: string | null } | { ok: false; reason: string };

/** SEO, PPC, social media and reviews: F / P / PP, or N (or 0) for off. */
export function translateLevel(code: string | null): Translated {
  const key = norm(code).toLowerCase();
  if (!key || OFF_CODES.has(key)) return { ok: true, value: OFF };
  const level = LEVELS[key];
  if (level) return { ok: true, value: level };
  return { ok: false, reason: `"${norm(code)}" isn't F, P, PP or N` };
}

/** Blog: the number of posts a month; 0 means off. */
export function translateBlog(code: string | null): Translated {
  const key = norm(code).toLowerCase();
  if (!key || OFF_CODES.has(key)) return { ok: true, value: OFF };
  if (/^\d+$/.test(key)) return { ok: true, value: String(Number(key)) };
  return { ok: false, reason: `"${norm(code)}" isn't a number of posts` };
}

/** Hours: a number, or blank. */
export function translateHours(text: string | null): { ok: true; value: number | null } | { ok: false; reason: string } {
  const key = norm(text);
  if (!key) return { ok: true, value: null };
  const value = Number(key.replace(/,/g, ""));
  if (Number.isFinite(value) && value >= 0) return { ok: true, value };
  return { ok: false, reason: `"${key}" isn't a number of hours` };
}

// --- Comparing with what the app holds ----------------------------------------

export type ClientSheetValues = {
  seo: string | null;
  ppc: string | null;
  smm: string | null;
  orm: string | null;
  blog: string | null;
  total_package_hours: number | null;
  hours_for_strategist: number | null;
};

export type ClientForSheet = ClientSheetValues & {
  id: number;
  account_name: string;
  onboarding_status: string | null;
};

/** Two service values say the same thing: both off, or the same level. */
export function sameService(a: string | null, b: string | null): boolean {
  const aOn = isServiceActive(a);
  const bOn = isServiceActive(b);
  if (!aOn || !bOn) return aOn === bOn;
  return norm(a).toLowerCase() === norm(b).toLowerCase();
}

function sameHours(a: number | string | null, b: number | null): boolean {
  const left = a == null || a === "" ? null : Number(a);
  if (left == null || b == null) return left == null && b == null;
  return Math.abs(left - b) < 0.001;
}

export function sameField(field: SheetField, a: ClientSheetValues[SheetField], b: ClientSheetValues[SheetField]): boolean {
  if (field === "total_package_hours" || field === "hours_for_strategist") {
    return sameHours(a as number | null, b as number | null);
  }
  return sameService(a as string | null, b as string | null);
}

/** "SEO Premium Plus, PPC Foundation, Blog 1 a month", or "No services". */
export function describeServices(values: ClientSheetValues): string {
  const parts: string[] = [];
  for (const field of ["seo", "ppc", "smm", "orm"] as const) {
    if (isServiceActive(values[field])) parts.push(`${SHEET_FIELD_LABELS[field]} ${norm(values[field])}`);
  }
  if (isServiceActive(values.blog)) parts.push(`Blog ${norm(values.blog)} a month`);
  return parts.length > 0 ? parts.join(", ") : "No services";
}

/** "6 package / 4.5 strategist", or "No hours". */
export function describeHours(values: Pick<ClientSheetValues, SheetHoursField>): string {
  const fmt = (n: number | null) => (n == null ? "none" : String(Number(n)));
  if (values.total_package_hours == null && values.hours_for_strategist == null) return "No hours";
  return `${fmt(values.total_package_hours)} package / ${fmt(values.hours_for_strategist)} strategist`;
}

// --- The plan -------------------------------------------------------------------

export type ServiceChange = {
  clientId: number;
  clientName: string;
  /**
   * Where the new values come from: the tracking sheet, the Master Sheet
   * listing the practice with no Package, or the practice not being on the
   * Master Sheet at all. The last two both mean no services and no hours.
   */
  source: "sheet" | "no_package" | "not_on_sheet";
  /** The sheet row, when source is "sheet". */
  sheetAccount: string | null;
  before: ClientSheetValues;
  after: ClientSheetValues;
  /** Only the fields that change, to write. */
  update: Partial<ClientSheetValues>;
  /** A service turned on or off, so onboarding steps may need adding or removing. */
  servicesChanged: boolean;
};

export type TrackingIssues = {
  /** Sheet accounts that reach no client through the Master Sheet. */
  unmatchedAccounts: Array<{ account: string; row: number; reason: string }>;
  /** Clients on the Master Sheet roster with no row on the tracking sheet. Left as they are. */
  rosterWithoutRow: Array<{ clientId: number; clientName: string; practiceName: string }>;
  /** Cells the app can't read. That field is left as it is. */
  unreadable: Array<{ account: string; row: number; field: SheetField; reason: string }>;
  /** Two sheet rows point at one client and disagree. Left as it is. */
  conflicting: Array<{ clientId: number; clientName: string; accounts: string[] }>;
  /** Being onboarded and not on either sheet yet. Left as they are. */
  onboardingNotOnSheet: Array<{ clientId: number; clientName: string }>;
};

export type TrackingPlan = {
  changes: ServiceChange[];
  issues: TrackingIssues;
  /** Clients the sheet speaks for. */
  matchedClients: number;
};

function valuesOf(client: ClientSheetValues): ClientSheetValues {
  return {
    seo: client.seo,
    ppc: client.ppc,
    smm: client.smm,
    orm: client.orm,
    blog: client.blog,
    total_package_hours: client.total_package_hours == null ? null : Number(client.total_package_hours),
    hours_for_strategist: client.hours_for_strategist == null ? null : Number(client.hours_for_strategist),
  };
}

/** What the sheet row says, field by field, with the cells it couldn't read. */
function sheetValues(account: TrackingAccount): {
  values: Partial<ClientSheetValues>;
  unreadable: Array<{ field: SheetField; reason: string }>;
} {
  const values: Partial<ClientSheetValues> = {};
  const unreadable: Array<{ field: SheetField; reason: string }> = [];
  for (const field of ["seo", "ppc", "smm", "orm"] as const) {
    const t = translateLevel(account[field]);
    if (t.ok) values[field] = t.value;
    else unreadable.push({ field, reason: t.reason });
  }
  const blog = translateBlog(account.blog);
  if (blog.ok) values.blog = blog.value;
  else unreadable.push({ field: "blog", reason: blog.reason });
  const total = translateHours(account.totalPackageHours);
  if (total.ok) values.total_package_hours = total.value;
  else unreadable.push({ field: "total_package_hours", reason: total.reason });
  const strategist = translateHours(account.hoursForStrategist);
  if (strategist.ok) values.hours_for_strategist = strategist.value;
  else unreadable.push({ field: "hours_for_strategist", reason: strategist.reason });
  return { values, unreadable };
}

function sameValues(a: Partial<ClientSheetValues>, b: Partial<ClientSheetValues>): boolean {
  return SHEET_LOCKED_FIELDS.every((field) => {
    const inA = field in a;
    const inB = field in b;
    if (inA !== inB) return false;
    return !inA || sameField(field, a[field] ?? null, b[field] ?? null);
  });
}

const ALL_OFF: ClientSheetValues = {
  seo: OFF,
  ppc: OFF,
  smm: OFF,
  orm: OFF,
  blog: OFF,
  total_package_hours: null,
  hours_for_strategist: null,
};

/**
 * Works out every client's services and hours from the sheet.
 *
 * - A sheet account is tied to a client through the Master Sheet roster: the
 *   Master row with the same practice name (the Master Sheet copies its Package
 *   column from this sheet by that name), and that row's client.
 * - A client the sheet speaks for gets the sheet's values. A cell the app
 *   can't read (such as "F/P") leaves that one field as it is and is listed.
 * - A client on the roster with no row here is left as it is and listed.
 * - A client with no Package on the Master Sheet, or not on it at all, has no
 *   marketing services: everything is turned off and its hours cleared. The
 *   sheet wins outright (Tom, Dec 11). The one exception is a client being
 *   onboarded, which is left alone until it lands on the sheet.
 */
export function planServiceSync(
  accounts: readonly TrackingAccount[],
  entries: readonly RosterEntry[],
  clients: readonly ClientForSheet[],
  /** Clients listed on the Master Sheet with no Package. */
  noPackageClientIds: readonly number[] = [],
): TrackingPlan {
  const noPackage = new Set(noPackageClientIds);
  const entriesByName = new Map<string, RosterEntry[]>();
  for (const entry of entries) {
    const key = normalizeClientName(entry.practiceName);
    entriesByName.set(key, [...(entriesByName.get(key) ?? []), entry]);
  }

  const issues: TrackingIssues = {
    unmatchedAccounts: [],
    rosterWithoutRow: [],
    unreadable: [],
    conflicting: [],
    onboardingNotOnSheet: [],
  };

  // What each client's sheet rows say. Several rows can reach one client.
  const wanted = new Map<number, Array<{ account: TrackingAccount; values: Partial<ClientSheetValues> }>>();
  const usedPractices = new Set<string>();
  for (const account of accounts) {
    const matches = entriesByName.get(account.normalizedName) ?? [];
    const withClient = matches.filter((entry) => entry.clientId != null);
    if (matches.length === 0) {
      issues.unmatchedAccounts.push({
        account: account.account,
        row: account.row,
        reason: "No practice on the Master Sheet with a Package has this name",
      });
      continue;
    }
    if (withClient.length === 0) {
      issues.unmatchedAccounts.push({
        account: account.account,
        row: account.row,
        reason: "On the Master Sheet, but not matched to one client in the app",
      });
      continue;
    }
    const { values, unreadable } = sheetValues(account);
    for (const problem of unreadable) issues.unreadable.push({ account: account.account, row: account.row, ...problem });
    for (const entry of withClient) {
      usedPractices.add(entry.practiceName);
      const id = entry.clientId as number;
      wanted.set(id, [...(wanted.get(id) ?? []), { account, values }]);
    }
  }

  const onRoster = new Map<number, RosterEntry>();
  for (const entry of entries) {
    if (entry.clientId != null && !onRoster.has(entry.clientId)) onRoster.set(entry.clientId, entry);
  }

  const changes: ServiceChange[] = [];
  for (const client of clients) {
    const before = valuesOf(client);
    const rows = wanted.get(client.id);
    let after: ClientSheetValues;
    let source: ServiceChange["source"];
    let sheetAccount: string | null = null;

    if (rows) {
      const first = rows[0];
      if (rows.some((r) => !sameValues(r.values, first.values))) {
        issues.conflicting.push({
          clientId: client.id,
          clientName: client.account_name,
          accounts: rows.map((r) => r.account.account),
        });
        continue;
      }
      after = { ...before, ...first.values };
      source = "sheet";
      sheetAccount = first.account.account;
    } else if (onRoster.has(client.id)) {
      const entry = onRoster.get(client.id) as RosterEntry;
      issues.rosterWithoutRow.push({ clientId: client.id, clientName: client.account_name, practiceName: entry.practiceName });
      continue;
    } else if (client.onboarding_status === "active") {
      const anyOn = SHEET_SERVICE_FIELDS.some((f) => isServiceActive(before[f]));
      if (anyOn) issues.onboardingNotOnSheet.push({ clientId: client.id, clientName: client.account_name });
      continue;
    } else {
      after = ALL_OFF;
      source = noPackage.has(client.id) ? "no_package" : "not_on_sheet";
    }

    const update: Partial<ClientSheetValues> = {};
    for (const field of SHEET_LOCKED_FIELDS) {
      if (!sameField(field, before[field], after[field])) {
        (update as Record<string, unknown>)[field] = after[field];
      }
    }
    if (Object.keys(update).length === 0) continue;
    const servicesChanged = SHEET_SERVICE_FIELDS.some((f) => isServiceActive(before[f]) !== isServiceActive(after[f]));
    changes.push({
      clientId: client.id,
      clientName: client.account_name,
      source,
      sheetAccount,
      before,
      after,
      update,
      servicesChanged,
    });
  }

  changes.sort((a, b) => a.clientName.localeCompare(b.clientName));
  issues.rosterWithoutRow.sort((a, b) => a.clientName.localeCompare(b.clientName));
  issues.onboardingNotOnSheet.sort((a, b) => a.clientName.localeCompare(b.clientName));
  return { changes, issues, matchedClients: wanted.size };
}

/** The issues as plain sentences, for the job result and the Team page. */
export function describeTrackingIssues(issues: TrackingIssues): string[] {
  const out: string[] = [];
  for (const a of issues.unmatchedAccounts) out.push(`Tracking sheet row ${a.row}, "${a.account}": ${a.reason.toLowerCase()}`);
  for (const u of issues.unreadable) {
    out.push(`Tracking sheet row ${u.row}, "${u.account}", ${SHEET_FIELD_LABELS[u.field]}: ${u.reason}, so it was left as it is`);
  }
  for (const c of issues.conflicting) out.push(`${c.clientName} has two tracking sheet rows that disagree (${c.accounts.join("; ")}), so it was left as it is`);
  for (const r of issues.rosterWithoutRow) out.push(`${r.clientName} is on the Master Sheet but has no row on the tracking sheet, so it was left as it is`);
  return out;
}
