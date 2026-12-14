"use client";

import type { ReactNode } from "react";
import { Fragment, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { BellRing, Crown, ExternalLink } from "lucide-react";
import NotifyStrategistDialog, { type StaffOption } from "@/components/basecamp/notify-strategist-dialog";
import RowActionsMenu, { type RowAction } from "@/components/basecamp/row-actions-menu";
import { StatTile, StatTiles } from "@/components/ui/stat-tile";
import { ErrorState } from "@/components/ui/feedback";
import { ToolPage } from "@/components/ui/tool-page";
import { openableBasecampUrl } from "@/lib/basecamp/display";
import type { ResponseReportRow } from "@/lib/basecamp/load-response-report";
import { ACCOUNT_STATUS_LABEL, type AccountStatus } from "@/lib/clients/account-status";
import type { BasecampProjectIgnoreRow } from "@/lib/clients/basecamp-project-ignores";
import { isOverdue, openForLabel, type FollowupRow } from "@/lib/followups/followups";
import { resolveStrategistContacts } from "@/lib/onboarding/expectation-people";
import { calendarDate } from "@/lib/poobah/format";
import { CLIENT_WATCH_NAME, notebookHref, type ClientNote } from "@/lib/poobah/notes";
import {
  groupByWait,
  HEARD_THRESHOLDS,
  notHeardRows,
  internalAuthors,
  isDismissed,
  reportTiles,
  shapeAndSort,
  summarizeReport,
  WAIT_THRESHOLDS,
  waitTone,
  type ReportStatus,
  type ShapedReportRow,
  type StatusFilter,
  type WaitTone,
  nextSort,
  sortReportRows,
  type SortKey,
  type SortState,
} from "@/lib/basecamp/response-report";

const COLUMN_COUNT = 6;

const WAIT_CLASS: Record<WaitTone, string> = {
  overdue: "bg-red-500/15 text-red-200",
  aging: "bg-amber-500/15 text-amber-100",
  fresh: "bg-bip-fill text-bip-muted",
};

function basecampProjectUrl(projectId: string): string {
  return `https://basecamp.com/2175055/projects/${projectId}`;
}

function waitLabel(days: number): string {
  return days === 1 ? "1 day" : `${days} days`;
}

const STOP_REASONS = ["No longer a client", "Internal / not a client project", "Other"] as const;

const STATUS_LABEL: Record<ReportStatus, string> = {
  awaiting_us: "Client spoke last",
  awaiting_client: "We spoke last",
  no_contact: "No messages",
};

/**
 * The Basecamp history held goes back 180 days (the 2026-09-27 backfill). A
 * project with nothing in it but older activity on record is quiet, not
 * empty, and is labelled that way.
 */
const HISTORY_DAYS = 180;

function statusLabel(r: ShapedReportRow): string {
  if (r.status === "no_contact" && r.last_activity_at) return `No activity in ${HISTORY_DAYS} days`;
  return STATUS_LABEL[r.status];
}

const STATUS_CLASS: Record<ReportStatus, string> = {
  awaiting_us: "bg-amber-500/10 text-amber-300",
  awaiting_client: "bg-emerald-500/10 text-emerald-400",
  no_contact: "bg-bip-fill text-bip-muted",
};

function fmtDate(value: string | null): string {
  if (!value) return "—";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
}

function fmtSync(value: string | null): string {
  if (!value) return "never";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "unknown";
  return d.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

function Side({
  who,
  at,
  url,
  title,
}: {
  who: string | null;
  at: string | null;
  url: string | null;
  title: string | null;
}) {
  const href = openableBasecampUrl(url);
  return (
    <div className="min-w-0">
      <p className="truncate text-sm text-bip-text">
        {who || <span className="text-bip-muted">Unattributed</span>}
        {at && <span className="text-xs text-bip-muted"> · {fmtDate(at)}</span>}
      </p>
      {href && (
        <a
          href={href}
          target="_blank"
          rel="noopener noreferrer"
          className="flex max-w-full items-center gap-1 text-xs text-bip-accent hover:underline"
          title={title?.trim() ? `${title.trim()} (opens in Basecamp)` : "Open this thread in Basecamp"}
        >
          <span className="truncate">{title?.trim() || "Open thread"}</span>
          <ExternalLink size={10} className="shrink-0" />
        </a>
      )}
    </div>
  );
}

/**
 * The notebook under a client's name: its status date, whether it's out of
 * date, open items, and the status itself in two lines (as the old Poobah
 * Client Watch list showed it; Tom, Dec 14: "Put them back").
 */
function NoteLine({ note }: { note: ClientNote | undefined }) {
  if (!note || !note.statusDay) {
    return (
      <p className="truncate text-[11px] text-bip-muted">
        No status yet{note && note.openItems > 0 ? ` · ${note.openItems} open ${note.openItems === 1 ? "item" : "items"}` : ""}
      </p>
    );
  }
  const outOfDate = note.freshness.state === "out_of_date";
  return (
    <p className="truncate text-[11px] text-bip-muted">
      Status {calendarDate(note.statusDay)}
      {outOfDate && (
        <span className="ml-1 rounded-full bg-amber-500/15 px-1.5 font-medium text-amber-100" title={note.freshness.state === "out_of_date" ? note.freshness.reason : undefined}>
          out of date
        </span>
      )}
      {note.openItems > 0 && ` · ${note.openItems} open ${note.openItems === 1 ? "item" : "items"}`}
    </p>
  );
}

function NoteBlock({ note }: { note: ClientNote | undefined }) {
  const text = note?.status?.trim();
  return (
    <>
      <NoteLine note={note} />
      {text && (
        <p className="mt-0.5 line-clamp-2 whitespace-normal break-words text-xs text-bip-text/90" title={text}>
          {text}
        </p>
      )}
    </>
  );
}

export default function ResponseReportView({
  rows,
  otherRows = [],
  excludedRows = [],
  rosterApplied = false,
  ignored,
  staff,
  openFollowups,
  lastSyncedAt,
  loadError,
  initialStatus,
  tabs,
  notes = {},
  canManage = true,
}: {
  /** Tabs and checks shown above the report. */
  tabs?: ReactNode;
  /** Each client's Client Watch notebook, by client id. A client with none opens the page that starts one. */
  notes?: Record<number, ClientNote>;
  /**
   * Admins: Notify, dismiss, low contact, cancelling/former and stop tracking.
   * Strategists see the report and open notebooks, without those.
   */
  canManage?: boolean;
  /** From ?status= in the address; the page opens on "Waiting on us" otherwise. */
  initialStatus?: StatusFilter | null;
  /** Master Sheet clients with a Package, or every project when the roster could not be read. */
  rows: ResponseReportRow[];
  /** Basecamp projects that are not on the Master Sheet roster. */
  otherRows?: ResponseReportRow[];
  /** Roster clients marked cancelling or former: off the report, listed at the bottom. */
  excludedRows?: ResponseReportRow[];
  /** True when `rows` is the Master Sheet roster. */
  rosterApplied?: boolean;
  ignored: BasecampProjectIgnoreRow[];
  staff: StaffOption[];
  openFollowups: FollowupRow[];
  lastSyncedAt: string | null;
  loadError: string | null;
}) {
  const router = useRouter();
  const [status, setStatusState] = useState<StatusFilter>(initialStatus ?? "awaiting_us");
  const [showDismissed, setShowDismissed] = useState(false);
  // The roster is the report; projects off the sheet are a separate list.
  const [scope, setScope] = useState<"roster" | "other">("roster");
  // Keep the chosen tab in the address so a reload or a shared link keeps it,
  // without a navigation that would re-fetch the whole report.
  function setStatus(next: StatusFilter) {
    setScope("roster");
    setStatusState(next);
    const url = new URL(window.location.href);
    url.searchParams.set("status", next);
    window.history.replaceState(null, "", url);
  }
  const [author, setAuthor] = useState<string>("all");
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<SortState>(null);
  // Stop tracking: the row being confirmed, its reason, and rows hidden
  // locally while the server catches up.
  const [confirming, setConfirming] = useState<string | null>(null);
  const [reason, setReason] = useState<string>(STOP_REASONS[0]);
  const [busy, setBusy] = useState<string | null>(null);
  const [hidden, setHidden] = useState<Set<string>>(new Set());
  const [actionError, setActionError] = useState<string | null>(null);
  const [showIgnored, setShowIgnored] = useState(false);
  const [showExcluded, setShowExcluded] = useState(false);
  const [notifying, setNotifying] = useState<ShapedReportRow | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // The newest open follow-up per project, for the "Asked …" tag.
  const followupByProject = useMemo(() => {
    const map = new Map<string, FollowupRow>();
    for (const followup of openFollowups) {
      const projectId = followup.basecamp_project_id;
      if (!projectId) continue;
      const current = map.get(projectId);
      if (!current || followup.sent_at > current.sent_at) map.set(projectId, followup);
    }
    return map;
  }, [openFollowups]);

  const staffProfiles = useMemo(
    () => staff.map((person) => ({ full_name: person.name, email: person.email })),
    [staff],
  );
  function suggestedRecipient(row: ShapedReportRow): string | null {
    return (
      resolveStrategistContacts(row.marketing_strategist, staffProfiles).find((contact) => contact.email)
        ?.email ?? null
    );
  }

  async function stopTracking(row: ResponseReportRow) {
    setBusy(row.basecamp_project_id);
    setActionError(null);
    try {
      const res = await fetch("/api/basecamp/projects/ignore", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          projectId: row.basecamp_project_id,
          projectName: row.basecamp_project_name,
          reason,
        }),
      });
      if (!res.ok) {
        const payload = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(payload.error ?? "Could not stop tracking that project.");
      }
      setHidden((prev) => new Set(prev).add(row.basecamp_project_id));
      setConfirming(null);
      router.refresh();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Could not stop tracking that project.");
    } finally {
      setBusy(null);
    }
  }

  async function restore(projectId: string) {
    setBusy(projectId);
    setActionError(null);
    try {
      const res = await fetch("/api/basecamp/projects/ignore", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ projectId }),
      });
      if (!res.ok) {
        const payload = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(payload.error ?? "Could not restore that project.");
      }
      setHidden((prev) => {
        const next = new Set(prev);
        next.delete(projectId);
        return next;
      });
      router.refresh();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Could not restore that project.");
    } finally {
      setBusy(null);
    }
  }

  const shaped = useMemo(
    () => shapeAndSort(rows.filter((row) => !hidden.has(row.basecamp_project_id))),
    [rows, hidden],
  );
  const shapedOther = useMemo(
    () => shapeAndSort(otherRows.filter((row) => !hidden.has(row.basecamp_project_id))),
    [otherRows, hidden],
  );
  const showingOther = scope === "other" && shapedOther.length > 0;
  const summary = useMemo(() => summarizeReport(shaped), [shaped]);
  const tiles = useMemo(() => reportTiles(shaped), [shaped]);
  const authors = useMemo(() => internalAuthors(shaped), [shaped]);

  const visible = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return (showingOther ? shapedOther : shaped).filter((r: ShapedReportRow) => {
      if (!showingOther && status === "not_heard" && !r.notHeard) return false;
      if (!showingOther && status !== "all" && status !== "not_heard" && r.status !== status) return false;
      if (author !== "all" && r.last_internal_author !== author) return false;
      if (
        needle &&
        !r.account_name.toLowerCase().includes(needle) &&
        !r.basecamp_project_name.toLowerCase().includes(needle)
      ) {
        return false;
      }
      return true;
    });
  }, [shaped, shapedOther, showingOther, status, author, query]);

  const filters: { key: StatusFilter; label: string; count: number }[] = [
    { key: "awaiting_us", label: "Waiting on us", count: tiles.waitingOnUs },
    { key: "not_heard", label: "Haven't heard from us", count: tiles.notHeard },
    { key: "awaiting_client", label: "Waiting on client", count: summary.awaitingClient },
    { key: "no_contact", label: `No activity in ${HISTORY_DAYS} days`, count: summary.noContact },
    { key: "all", label: "All", count: summary.total },
  ];

  // Dismissed rows never sit among rows that need action: their own group.
  // "Haven't heard from us" is one list, quietest first, and keeps a dismissed
  // client message in it: the flag is about our silence, not their question.
  const flaggedView = !showingOther && status === "not_heard";
  const activeRows = sortReportRows(flaggedView ? notHeardRows(visible) : visible.filter((r) => !isDismissed(r)), sort);
  const dismissedRows = flaggedView ? [] : sortReportRows(visible.filter((r) => isDismissed(r)), sort);
  // The age bands only make sense in the report's own order; a chosen sort is one flat list.
  const ageGroups = !showingOther && status === "awaiting_us" && !sort ? groupByWait(activeRows) : null;

  const sortHeader = (key: SortKey, label: string) => {
    const active = sort?.key === key ? sort.direction : null;
    return (
      <th className="px-3 py-2 font-medium" aria-sort={active === "asc" ? "ascending" : active === "desc" ? "descending" : "none"}>
        <button
          type="button"
          onClick={() => setSort((current) => nextSort(current, key))}
          className={`inline-flex items-center gap-1 uppercase tracking-wide hover:text-bip-text ${active ? "text-bip-text" : ""}`}
          title={active ? "Click to reverse; click again for the report's own order" : `Sort by ${label.toLowerCase()}`}
        >
          {label}
          <span aria-hidden="true" className={active ? "" : "opacity-30"}>
            {active === "asc" ? "▲" : active === "desc" ? "▼" : "↕"}
          </span>
        </button>
      </th>
    );
  };

  async function setDismissed(row: ShapedReportRow, dismiss: boolean) {
    if (row.client_id == null) return;
    setBusy(row.basecamp_project_id);
    setActionError(null);
    try {
      const res = await fetch("/api/basecamp/acknowledge", {
        method: dismiss ? "POST" : "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ clientId: row.client_id, forOccurredAt: row.last_client_at }),
      });
      if (!res.ok) {
        const payload = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(payload.error ?? (dismiss ? "Could not dismiss." : "Could not undo the dismissal."));
      }
      setNotice(dismiss ? `${row.account_name} dismissed.` : `${row.account_name} is waiting on us again.`);
      router.refresh();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Could not update the dismissal.");
    } finally {
      setBusy(null);
    }
  }

  async function setAccountStatus(
    row: Pick<ResponseReportRow, "client_id" | "account_name" | "basecamp_project_id">,
    next: AccountStatus,
  ) {
    if (row.client_id == null) return;
    if (
      next !== "active" &&
      !window.confirm(
        `Mark ${row.account_name} as ${ACCOUNT_STATUS_LABEL[next].toLowerCase()}? It comes off Client Watch and moves to the Excluded list at the bottom, where it can be put back.`,
      )
    ) {
      return;
    }
    setBusy(row.basecamp_project_id);
    setActionError(null);
    try {
      const res = await fetch(`/api/clients/${row.client_id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ account_status: next }),
      });
      if (!res.ok) {
        const payload = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(payload.error ?? "Could not save the client's status.");
      }
      setNotice(
        next === "active"
          ? `${row.account_name} is back on the report.`
          : `${row.account_name} marked ${ACCOUNT_STATUS_LABEL[next].toLowerCase()} and moved to Excluded.`,
      );
      router.refresh();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Could not save the client's status.");
    } finally {
      setBusy(null);
    }
  }

  async function setLowContact(row: ShapedReportRow, lowContact: boolean) {
    if (row.client_id == null) return;
    setBusy(row.basecamp_project_id);
    setActionError(null);
    try {
      const res = await fetch(`/api/clients/${row.client_id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ is_low_contact: lowContact }),
      });
      if (!res.ok) {
        const payload = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(payload.error ?? "Could not save low contact.");
      }
      setNotice(
        lowContact
          ? `${row.account_name} is now low contact: ${HEARD_THRESHOLDS.relaxedDays} days before "haven't heard from us".`
          : `${row.account_name} is no longer low contact.`,
      );
      router.refresh();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Could not save low contact.");
    } finally {
      setBusy(null);
    }
  }

  function rowActions(r: ShapedReportRow): RowAction[] {
    const noClient = r.client_id == null;
    const actions: RowAction[] = [
      { label: "Open in Basecamp", href: basecampProjectUrl(r.basecamp_project_id) },
    ];
    if (!noClient) actions.push({ label: "Open client page", onSelect: () => router.push(`/dashboard/clients/${r.client_id}`) });
    if (isDismissed(r)) {
      actions.push({ label: "Undo dismiss", onSelect: () => void setDismissed(r, false) });
    } else {
      actions.push({
        label: "Dismiss",
        onSelect: () => void setDismissed(r, true),
        disabled: noClient || r.status !== "awaiting_us",
        disabledReason: noClient
          ? "Dismiss is saved on the client record, and this project has none. Link it on Project Wiring, or use Stop tracking."
          : "Only a project waiting on us can be dismissed.",
      });
    }
    if (!noClient) {
      actions.push(
        r.is_low_contact === true
          ? { label: "Remove low contact", onSelect: () => void setLowContact(r, false) }
          : { label: `Mark low contact (${HEARD_THRESHOLDS.relaxedDays}-day limit)`, onSelect: () => void setLowContact(r, true) },
      );
    }
    if (r.on_roster === true) {
      actions.push(
        { label: "Mark cancelling…", onSelect: () => void setAccountStatus(r, "cancelling") },
        { label: "Mark former client…", tone: "danger", onSelect: () => void setAccountStatus(r, "former") },
      );
    }
    actions.push({
      label: "Stop tracking…",
      tone: "danger",
      onSelect: () => {
        setReason(STOP_REASONS[0]);
        setConfirming(r.row_key ?? r.basecamp_project_id);
      },
      disabled: r.on_roster === true,
      disabledReason:
        "This client is on the Master Sheet with a Package. To take it off the report, mark it cancelling or a former client.",
    });
    return actions;
  }

  function renderRow(r: ShapedReportRow) {
    const followup = followupByProject.get(r.basecamp_project_id);
    const now = new Date();
    return (
      <tr key={r.row_key ?? r.basecamp_project_id} className="border-b border-bip-border last:border-0 hover:bg-bip-fill/50">
        <td className="min-w-0 px-3 py-2 align-top">
          {r.client_id != null ? (
            <Link
              href={notebookHref(r.client_id, notes[r.client_id])}
              title={`Open ${r.account_name}'s Client Watch page`}
              className="block truncate text-sm font-medium text-bip-text hover:text-bip-accent"
            >
              {r.account_name}
            </Link>
          ) : (
            <a
              href={basecampProjectUrl(r.basecamp_project_id)}
              target="_blank"
              rel="noopener noreferrer"
              title={`${r.account_name} (opens in Basecamp)`}
              className="block truncate text-sm font-medium text-bip-text hover:text-bip-accent"
            >
              {r.account_name}
            </a>
          )}
          {r.client_id != null && <NoteBlock note={notes[r.client_id]} />}
          <p className="truncate text-xs text-bip-muted">
            {r.client_id == null ? "No client record" : r.marketing_strategist || "\u00a0"}
            {r.is_low_contact === true && " · Low contact"}
          </p>
          {r.shares_project_with && r.shares_project_with.length > 0 && (
            <p className="truncate text-[11px] text-bip-muted" title={`Same Basecamp project as ${r.shares_project_with.join(", ")}`}>
              Shares a Basecamp project with {r.shares_project_with.join(", ")}
            </p>
          )}
          {r.read_problem && (
            <p className="truncate text-[11px] font-medium text-red-200" title={r.read_problem}>
              Could not be read: {r.read_problem}
            </p>
          )}
          {r.on_ignore_list && (
            <p className="truncate text-[11px] text-amber-200" title="The project is on the Not tracked list, but the Master Sheet says to cover this client.">
              On the Not tracked list; shown because the sheet covers it
            </p>
          )}
        </td>
        <td className="min-w-0 px-3 py-2 align-top">
          {r.waitingDays == null ? (
            <span className="text-xs text-bip-muted" title={r.last_activity_at ? "Last Basecamp activity" : undefined}>
              {r.last_activity_at ? `Last active ${fmtDate(r.last_activity_at)}` : "—"}
            </span>
          ) : (
            <span
              className={`inline-block whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium tabular-nums ${
                WAIT_CLASS[r.status === "awaiting_us" && !r.acknowledged ? waitTone(r.waitingDays) : "fresh"]
              }`}
              title={
                r.status === "awaiting_us"
                  ? "Days since the client's last message"
                  : r.status === "awaiting_client"
                    ? "Days since our last reply"
                    : undefined
              }
            >
              {waitLabel(r.waitingDays)}
            </span>
          )}
          {followup && (
            <Link
              href="/client-watch?tab=followups"
              title={`Follow-up sent to ${followup.recipient_email}`}
              className={`mt-1 block w-fit max-w-full truncate rounded-full px-2 py-0.5 text-[11px] font-medium ${
                isOverdue(followup, now) ? "bg-red-500/15 text-red-200" : "bg-sky-500/15 text-sky-100"
              }`}
            >
              Asked {followup.recipient_name ?? followup.recipient_email} · {openForLabel(followup.sent_at, now)}
            </Link>
          )}
        </td>
        <td className="min-w-0 px-3 py-2 align-top">
          <Side
            who={r.last_internal_author}
            at={r.last_internal_at}
            url={r.last_internal_thread_url}
            title={r.last_internal_thread_title}
          />
        </td>
        <td className="min-w-0 px-3 py-2 align-top">
          <Side
            who={r.last_client_author}
            at={r.last_client_at}
            url={r.last_client_thread_url}
            title={r.last_client_thread_title}
          />
        </td>
        <td className="min-w-0 px-3 py-2 align-top">
          <span
            className={`inline-block whitespace-nowrap rounded-full px-2 py-0.5 text-[10px] font-medium ${STATUS_CLASS[r.status]}`}
          >
            {statusLabel(r)}
          </span>
          {r.notHeard && r.on_roster !== false && (
            <span
              className="mt-1 block w-fit whitespace-nowrap rounded-full bg-red-500/15 px-2 py-0.5 text-[10px] font-medium text-red-200"
              title={`${
                r.quietDays == null
                  ? `No post from us in the last ${HISTORY_DAYS} days.`
                  : `Our last post was ${r.quietDays} days ago.`
              } Limit for this client: ${r.heardLimitDays} days${
                r.relaxedReason === "low_contact" ? " (low contact)" : r.relaxedReason === "alex" ? " (Alex's client)" : ""
              }.`}
            >
              Not heard from us · {r.quietDays == null ? `${HISTORY_DAYS}d+` : `${r.quietDays}d`}
            </span>
          )}
        </td>
        <td className="px-3 py-2 text-right align-top">
          {confirming === (r.row_key ?? r.basecamp_project_id) ? (
            <div className="space-y-1.5 text-left" role="group" aria-label={`Stop tracking ${r.account_name}`}>
              <select
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                className="w-full rounded-md border border-bip-border bg-bip-page px-1.5 py-1 text-[11px] text-bip-text"
                aria-label="Why stop tracking"
                autoFocus
              >
                {STOP_REASONS.map((option) => (
                  <option key={option} value={option}>
                    {option}
                  </option>
                ))}
              </select>
              <div className="flex gap-1">
                <button
                  onClick={() => void stopTracking(r)}
                  disabled={busy === r.basecamp_project_id}
                  className="flex-1 rounded-md bg-bip-accent px-2 py-1 text-[11px] font-medium text-black disabled:opacity-50"
                >
                  {busy === r.basecamp_project_id ? "…" : "Stop tracking"}
                </button>
                <button
                  onClick={() => setConfirming(null)}
                  className="flex-1 rounded-md border border-bip-border px-2 py-1 text-[11px] text-bip-muted hover:text-bip-text"
                >
                  Cancel
                </button>
              </div>
            </div>
          ) : !canManage ? (
            <a
              href={basecampProjectUrl(r.basecamp_project_id)}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex h-7 items-center gap-1 rounded-md border border-bip-border px-2 text-xs text-bip-text hover:border-bip-accent"
              title="Open this client's Basecamp project"
            >
              Basecamp
              <ExternalLink size={11} />
            </a>
          ) : (
            <div className="flex items-center justify-end gap-1.5">
              <button
                onClick={() => {
                  setNotice(null);
                  setNotifying(r);
                }}
                className="inline-flex h-7 items-center gap-1 rounded-md border border-bip-border px-2 text-xs text-bip-text hover:border-bip-accent"
                title="Email a teammate about this client and track it on Follow-ups"
              >
                <BellRing size={12} />
                Notify
              </button>
              <RowActionsMenu actions={rowActions(r)} label={`More actions for ${r.account_name}`} />
            </div>
          )}
        </td>
      </tr>
    );
  }

  return (
    <ToolPage
      title={CLIENT_WATCH_NAME}
      icon={Crown}
      maxWidth="6xl"
      description={
        rosterApplied
          ? `${canManage ? "Every Master Sheet client with a Package" : "Your Master Sheet clients with a Package"}: who is waiting on whom in Basecamp, and each client's notes. Click a client to open its page. ${summary.total} clients${
              excludedRows.length ? ` · ${excludedRows.length} excluded as cancelling or former` : ""
            }${canManage ? ` · ${shapedOther.length} other Basecamp projects kept apart` : ""} · Basecamp last read ${fmtSync(lastSyncedAt)}.`
          : `Every Basecamp project with who spoke last, when we last replied and who replied, and when the client last reached out. ${summary.total} projects · Basecamp last read ${fmtSync(lastSyncedAt)}.`
      }
    >
      {tabs}
      {loadError ? (
        <ErrorState message={loadError} />
      ) : (
        <>
          <StatTiles>
            <StatTile label="Waiting on us" value={tiles.waitingOnUs} />
            <StatTile
              label={`Waiting ${WAIT_THRESHOLDS.overdueDays}+ days`}
              value={tiles.waitingOverdue}
              tone={tiles.waitingOverdue > 0 ? "danger" : undefined}
            />
            <StatTile
              label="Oldest wait"
              value={tiles.oldest ? waitLabel(tiles.oldest.days) : "—"}
              sub={tiles.oldest?.name}
            />
            <StatTile
              label="Haven't heard from us"
              value={tiles.notHeard}
              sub={`${HEARD_THRESHOLDS.standardDays}+ days; ${HEARD_THRESHOLDS.relaxedDays}+ for low contact and Alex's`}
              tone={tiles.notHeard > 0 ? "danger" : undefined}
            />
          </StatTiles>

          {actionError && <p className="text-sm text-red-400">{actionError}</p>}
          {notice && (
            <p className="text-sm text-emerald-400">
              {notice}{" "}
              <Link href="/client-watch?tab=followups" className="underline">
                See follow-ups
              </Link>
            </p>
          )}

          <div className="flex flex-wrap items-center gap-2">
            {filters.map((f) => (
              <button
                key={f.key}
                onClick={() => setStatus(f.key)}
                className={`rounded-md border px-2.5 py-1 text-xs transition-colors ${
                  !showingOther && status === f.key
                    ? "border-bip-accent text-bip-text"
                    : "border-bip-border text-bip-muted hover:text-bip-text"
                }`}
              >
                {f.label} <span className="tabular-nums text-bip-muted">{f.count}</span>
              </button>
            ))}

            {shapedOther.length > 0 && (
              <button
                onClick={() => setScope("other")}
                title="Basecamp projects with no Master Sheet client behind them. Not counted in the numbers above."
                className={`rounded-md border px-2.5 py-1 text-xs transition-colors ${
                  showingOther ? "border-bip-accent text-bip-text" : "border-bip-border text-bip-muted hover:text-bip-text"
                }`}
              >
                Not on the Master Sheet <span className="tabular-nums text-bip-muted">{shapedOther.length}</span>
              </button>
            )}

            <select
              value={author}
              onChange={(e) => setAuthor(e.target.value)}
              className="rounded-md border border-bip-border bg-bip-card px-2 py-1 text-xs text-bip-text"
              aria-label="Filter by who replied last"
            >
              <option value="all">Anyone on our side</option>
              {authors.map((name) => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
            </select>

            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search projects…"
              className="rounded-md border border-bip-border bg-bip-card px-2 py-1 text-xs text-bip-text placeholder:text-bip-muted"
            />
          </div>

          {showingOther && (
            <p className="text-xs text-bip-muted">
              These {shapedOther.length} Basecamp projects have no Master Sheet client with a Package behind them
              (onboarding, website-only, former clients, our own projects). They are not counted in the tiles or tabs
              above.
            </p>
          )}

          {flaggedView && (
            <p className="text-xs text-bip-muted">
              We spoke last (or not at all) and our last post is {HEARD_THRESHOLDS.standardDays} or more days old;{" "}
              {HEARD_THRESHOLDS.relaxedDays} or more for low-contact clients and clients whose Strategist on the sheet is
              Alex. Clients waiting on us are not repeated here. Basecamp history goes back {HISTORY_DAYS} days.
            </p>
          )}

          {/* Its own scroll area, so the header can stay put while the rows scroll
              and a narrow screen scrolls the table sideways, not the page. */}
          <div className="max-h-[calc(100vh-16rem)] overflow-auto rounded-xl border border-bip-border bg-bip-card">
            {/* Fixed layout so the table fits the page: long names truncate
                instead of pushing the Basecamp button off-screen. */}
            <table className="w-full table-fixed text-left">
              <colgroup>
                <col />
                <col className="w-24" />
                <col />
                <col />
                <col className="w-36" />
                <col className="w-32" />
              </colgroup>
              <thead className="sticky top-0 z-10 bg-bip-card shadow-[0_1px_0_rgba(255,255,255,0.08)]">
                <tr className="border-b border-bip-border text-[11px] uppercase tracking-wide text-bip-muted">
                  {sortHeader("project", "Project")}
                  {sortHeader("waiting", "Waiting")}
                  {sortHeader("our_reply", "Last reply from us")}
                  {sortHeader("client_message", "Last message from client")}
                  {sortHeader("status", "Status")}
                  <th className="px-3 py-2" />
                </tr>
              </thead>
              <tbody>
                {ageGroups
                  ? ageGroups.map((group) => (
                      <Fragment key={group.label}>
                        <tr className="border-b border-bip-border bg-bip-fill/40">
                          <td colSpan={COLUMN_COUNT} className="px-3 py-1.5 text-[11px] font-semibold uppercase tracking-wide">
                            <span className={group.tone === "overdue" ? "text-red-200" : group.tone === "aging" ? "text-amber-100" : "text-bip-muted"}>
                              {group.label}
                            </span>{" "}
                            <span className="tabular-nums text-bip-muted">· {group.rows.length}</span>
                          </td>
                        </tr>
                        {group.rows.map((r) => renderRow(r))}
                      </Fragment>
                    ))
                  : activeRows.map((r) => renderRow(r))}
                {activeRows.length === 0 && (
                  <tr>
                    <td colSpan={COLUMN_COUNT} className="px-4 py-8 text-center text-sm text-bip-muted">
                      No projects match those filters.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          {dismissedRows.length > 0 && (
            <div className="rounded-xl border border-bip-border bg-bip-card">
              <button
                onClick={() => setShowDismissed((open) => !open)}
                aria-expanded={showDismissed}
                className="flex w-full items-center justify-between px-4 py-2.5 text-left text-sm text-bip-muted hover:text-bip-text"
              >
                <span>
                  Dismissed <span className="tabular-nums">({dismissedRows.length})</span>
                  <span className="ml-2 text-xs">client spoke last, marked as needing no reply</span>
                </span>
                <span className="text-xs">{showDismissed ? "Hide" : "Show"}</span>
              </button>
              {showDismissed && (
                <div className="overflow-x-auto border-t border-bip-border">
                  <table className="w-full table-fixed text-left">
                    <colgroup>
                      <col />
                      <col className="w-24" />
                      <col />
                      <col />
                      <col className="w-36" />
                      <col className="w-32" />
                    </colgroup>
                    <tbody>{dismissedRows.map((r) => renderRow(r))}</tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {notifying && (
            <NotifyStrategistDialog
              row={notifying}
              staff={staff}
              suggestedEmail={suggestedRecipient(notifying)}
              onClose={() => setNotifying(null)}
              onSent={() => {
                setNotice(`Sent. ${notifying.account_name} is now on your follow-up list.`);
                setNotifying(null);
                router.refresh();
              }}
            />
          )}

          {excludedRows.length > 0 && (
            <div className="rounded-xl border border-bip-border bg-bip-card">
              <button
                onClick={() => setShowExcluded((open) => !open)}
                aria-expanded={showExcluded}
                className="flex w-full items-center justify-between px-4 py-2.5 text-left text-sm text-bip-muted hover:text-bip-text"
              >
                <span>
                  Excluded <span className="tabular-nums">({excludedRows.length})</span>
                  <span className="ml-2 text-xs">on the Master Sheet, marked cancelling or former; not in the numbers above</span>
                </span>
                <span className="text-xs">{showExcluded ? "Hide" : "Show"}</span>
              </button>
              {showExcluded && (
                <ul className="border-t border-bip-border">
                  {excludedRows.map((row) => (
                    <li
                      key={row.row_key ?? row.basecamp_project_id}
                      className="flex items-center justify-between gap-3 border-b border-bip-border px-4 py-2 last:border-0"
                    >
                      <div className="min-w-0">
                        <p className="truncate text-sm text-bip-text">{row.account_name}</p>
                        <p className="truncate text-xs text-bip-muted">
                          {[
                            ACCOUNT_STATUS_LABEL[row.account_status ?? "active"],
                            row.marketing_strategist,
                            row.account_status_changed_by,
                            row.account_status_changed_at ? fmtDate(row.account_status_changed_at) : null,
                          ]
                            .filter(Boolean)
                            .join(" · ")}
                        </p>
                      </div>
                      <button
                        onClick={() => void setAccountStatus(row, "active")}
                        disabled={busy === row.basecamp_project_id}
                        className="shrink-0 rounded-md border border-bip-border px-2 py-1 text-xs text-bip-muted hover:text-bip-text disabled:opacity-50"
                      >
                        {busy === row.basecamp_project_id ? "…" : "Put back on the report"}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}

          {ignored.length > 0 && (
            <div className="rounded-xl border border-bip-border bg-bip-card">
              <button
                onClick={() => setShowIgnored((open) => !open)}
                className="flex w-full items-center justify-between px-4 py-2.5 text-left text-sm text-bip-muted hover:text-bip-text"
              >
                <span>
                  Not tracked <span className="tabular-nums">({ignored.length})</span>
                </span>
                <span className="text-xs">{showIgnored ? "Hide" : "Show"}</span>
              </button>
              {showIgnored && (
                <ul className="border-t border-bip-border">
                  {ignored.map((row) => (
                    <li
                      key={row.basecamp_project_id}
                      className="flex items-center justify-between gap-3 border-b border-bip-border px-4 py-2 last:border-0"
                    >
                      <div className="min-w-0">
                        <p className="truncate text-sm text-bip-text">{row.project_name}</p>
                        <p className="truncate text-xs text-bip-muted">
                          {[row.reason, row.ignored_by, fmtDate(row.ignored_at)].filter(Boolean).join(" · ")}
                        </p>
                      </div>
                      <button
                        onClick={() => void restore(row.basecamp_project_id)}
                        disabled={busy === row.basecamp_project_id}
                        className="shrink-0 rounded-md border border-bip-border px-2 py-1 text-xs text-bip-muted hover:text-bip-text disabled:opacity-50"
                      >
                        {busy === row.basecamp_project_id ? "…" : "Restore"}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </>
      )}
    </ToolPage>
  );
}
