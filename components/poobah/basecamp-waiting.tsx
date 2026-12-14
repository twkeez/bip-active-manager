import { ExternalLink } from "lucide-react";
import { openableBasecampUrl } from "@/lib/basecamp/display";
import { HEARD_THRESHOLDS } from "@/lib/basecamp/response-report";
import { whenEastern } from "@/lib/poobah/format";
import type { ClientWaiting } from "@/lib/poobah/waiting";

function days(n: number): string {
  return n === 1 ? "1 day" : `${n} days`;
}

function Side({ label, who, at, url, title }: { label: string; who: string | null; at: string | null; url: string | null; title: string | null }) {
  const href = openableBasecampUrl(url);
  return (
    <div className="min-w-0">
      <p className="text-xs text-bip-muted">{label}</p>
      {at ? (
        <>
          <p className="text-sm text-bip-text">
            {who || "Unattributed"} <span className="text-xs text-bip-muted">· {whenEastern(at)}</span>
          </p>
          {href && (
            <a href={href} target="_blank" rel="noopener noreferrer" className="flex items-center gap-1 text-xs text-bip-accent hover:underline">
              <span className="truncate">{title?.trim() || "Open thread"}</span>
              <ExternalLink size={10} className="shrink-0" />
            </a>
          )}
        </>
      ) : (
        <p className="text-sm text-bip-muted">Nothing in the last 180 days</p>
      )}
    </div>
  );
}

/** The client's Basecamp "who is waiting on whom", from the morning read. Read-only. */
export default function BasecampWaiting({ waiting }: { waiting: ClientWaiting }) {
  const { row } = waiting;
  let headline: string;
  if (!row) headline = "No Basecamp project is linked to this client, so there's nothing to show.";
  else if (row.status === "no_contact") headline = "No messages either way in the last 180 days.";
  else if (row.status === "awaiting_us")
    headline = row.acknowledged
      ? "The client spoke last, and someone marked it as needing no reply."
      : `Waiting on us: the client spoke last, ${days(row.waitingDays ?? 0)} ago.`;
  else headline = `Waiting on the client: we spoke last, ${days(row.waitingDays ?? 0)} ago.`;
  return (
    <section className="space-y-2 rounded-xl border border-bip-border bg-bip-card p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-xs font-medium uppercase tracking-wide text-bip-muted">Basecamp</h2>
        <span className="text-xs text-bip-muted">read {waiting.lastSyncedAt ? whenEastern(waiting.lastSyncedAt) : "never"}</span>
      </div>
      <p className="text-sm text-bip-text">{headline}</p>
      {row?.notHeard && (
        <p className="text-sm text-red-200">
          Haven&apos;t heard from us:{" "}
          {row.quietDays == null ? "no post from us in the last 180 days" : `our last post was ${days(row.quietDays)} ago`} (limit{" "}
          {row.heardLimitDays} days{row.heardLimitDays === HEARD_THRESHOLDS.relaxedDays ? ", relaxed for this client" : ""}).
        </p>
      )}
      {row && row.status !== "no_contact" && (
        <div className="grid gap-3 sm:grid-cols-2">
          <Side label="Last from us" who={row.last_internal_author} at={row.last_internal_at} url={row.last_internal_thread_url} title={row.last_internal_thread_title} />
          <Side label="Last from the client" who={row.last_client_author} at={row.last_client_at} url={row.last_client_thread_url} title={row.last_client_thread_title} />
        </div>
      )}
      {waiting.error && <p className="text-xs text-red-200">{waiting.error}</p>}
      <p className="text-xs text-bip-muted">Only Basecamp is read here: email, calls and meetings aren&apos;t counted.</p>
    </section>
  );
}
