import { statusFreshness, type StatusFreshness } from "./freshness";
import type { PoobahSummary } from "./types";
import { todayEastern } from "./validate";

/** The name the team sees for the merged page (Dec 14, 2026). The Claude connector keeps POOBAH_NAME. */
export const CLIENT_WATCH_NAME = "Client Watch";

/** One client's notebook, as shown on its Client Watch row. */
export type ClientNote = {
  watchId: number;
  status: string | null;
  statusSetAt: string | null;
  /** The Eastern calendar day the status was set (YYYY-MM-DD). */
  statusDay: string | null;
  openItems: number;
  lastLogDate: string | null;
  freshness: StatusFreshness;
};

/** Notebooks keyed by client id. A client can have at most one (poobah_watches.client_id is unique). */
export function notesByClient(watches: PoobahSummary[], now: Date = new Date()): Record<number, ClientNote> {
  const notes: Record<number, ClientNote> = {};
  for (const watch of watches) {
    if (watch.client_id == null) continue;
    notes[watch.client_id] = {
      watchId: watch.id,
      status: watch.status,
      statusSetAt: watch.status_set_at,
      statusDay: watch.status_set_at ? todayEastern(new Date(watch.status_set_at)) : null,
      openItems: watch.open_items,
      lastLogDate: watch.last_log_date,
      freshness: statusFreshness(watch.status_set_at, watch.last_log_date, now),
    };
  }
  return notes;
}

/** Where a client's row opens: its notebook, or the page that starts one. */
export function notebookHref(clientId: number, note: ClientNote | undefined): string {
  return note ? `/client-watch/${note.watchId}` : `/client-watch/client/${clientId}`;
}
