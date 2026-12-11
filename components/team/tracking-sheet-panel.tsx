"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
import type { TrackingPanelData } from "@/lib/clients/tracking-panel";

type Person = { id: string; full_name: string | null; email: string | null };

/**
 * Services and hours come from the Marketing Services Tracking sheet
 * (lib/clients/tracking-sheet.ts). This shows what copying would change,
 * before anything is applied, and holds the switch that turns copying on.
 */
export default function TrackingSheetPanel({ tracking, people }: { tracking: TrackingPanelData; people: Person[] }) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirmOn, setConfirmOn] = useState(false);
  const [alertPeople, setAlertPeople] = useState<string[]>(tracking.alertPeople);

  async function act(action: string, extra: Record<string, unknown> = {}, done?: (payload: Record<string, unknown>) => string) {
    setBusy(action + String(extra.id ?? ""));
    setError(null);
    setMessage(null);
    try {
      const response = await fetch("/api/tracking-sheet", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, ...extra }),
      });
      const payload = (await response.json().catch(() => ({}))) as Record<string, unknown> & { error?: string };
      if (!response.ok) throw new Error(payload.error ?? `That didn't work (${response.status})`);
      if (done) setMessage(done(payload));
      router.refresh();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "That didn't work");
    } finally {
      setBusy(null);
      setConfirmOn(false);
    }
  }

  function readMessage(p: Record<string, unknown>): string {
    const issues = p.issues as { opened?: number; closed?: number; problems?: string[] } | undefined;
    const parts = [`Read the sheet: ${String(p.imported)} accounts. Nothing on any client changed.`];
    if (issues) {
      parts.push(`Sheet issues on Home: ${issues.opened ?? 0} new, ${issues.closed ?? 0} closed.`);
      if (issues.problems?.length) parts.push(issues.problems.join(" "));
    }
    return parts.join(" ");
  }

  const fromSheet = tracking.changes.filter((c) => c.source === "sheet");
  const noPackage = tracking.changes.filter((c) => c.source === "no_package");
  const offSheet = tracking.changes.filter((c) => c.source === "not_on_sheet");
  const readAt = tracking.readAt ? new Date(tracking.readAt).toLocaleString() : null;

  return (
    <section>
      <h2 className="mb-1 text-sm font-semibold text-bip-text">Services and hours</h2>
      <p className="mb-3 text-xs text-bip-muted">
        Come from the Marketing Services Tracking sheet (Marketing Services tab). The morning job reads it once with the
        Master Sheet. Each account is tied to its client through the Master Sheet&apos;s practice name. A client with no
        Package on the Master Sheet, or not on it at all, has its services turned off and hours cleared, unless it&apos;s
        being onboarded. Nobody edits these
        in the app; &ldquo;This looks wrong&rdquo; on a client page emails the people ticked below.
      </p>

      <div className="mb-3 flex flex-wrap items-center gap-3 text-xs">
        <span className={`rounded-full px-2 py-0.5 font-semibold ${tracking.copyOn ? "bg-emerald-100 text-emerald-800" : "bg-amber-100 text-amber-900"}`}>
          Copying onto clients is {tracking.copyOn ? "on" : "off"}
        </span>
        <span className="text-bip-muted">
          {readAt ? `Sheet last read ${readAt} (${tracking.accounts} accounts, ${tracking.matchedClients} clients matched)` : "Sheet not read yet"}
        </span>
        <button
          type="button"
          disabled={busy !== null}
          onClick={() => void act("read", {}, readMessage)}
          className="rounded-lg border border-bip-border px-2.5 py-1 font-medium text-bip-text hover:bg-bip-page disabled:opacity-50"
        >
          {busy === "read" ? <Loader2 className="inline h-3 w-3 animate-spin" /> : null} Read it now
        </button>
        {tracking.copyOn ? (
          <button
            type="button"
            disabled={busy !== null}
            onClick={() => void act("turn_off", {}, () => "Copying is off. Clients keep what they have.")}
            className="rounded-lg border border-bip-border px-2.5 py-1 font-medium text-bip-text hover:bg-bip-page disabled:opacity-50"
          >
            Stop copying
          </button>
        ) : confirmOn ? (
          <span className="flex items-center gap-2">
            <span className="text-bip-text">
              This changes {tracking.changes.length} client{tracking.changes.length === 1 ? "" : "s"} now and every morning after.
            </span>
            <button
              type="button"
              disabled={busy !== null}
              onClick={() =>
                void act("turn_on", {}, (p) => {
                  const failed = Array.isArray(p.failed) ? (p.failed as string[]) : [];
                  return `Copying is on. ${String(p.updated)} client(s) updated.${failed.length ? ` Not updated: ${failed.join("; ")}` : ""}`;
                })
              }
              className="rounded-lg bg-bip-accent px-2.5 py-1 font-semibold text-bip-page disabled:opacity-50"
            >
              {busy === "turn_on" ? <Loader2 className="inline h-3 w-3 animate-spin" /> : null} Yes, copy now
            </button>
            <button type="button" disabled={busy !== null} onClick={() => setConfirmOn(false)} className="text-bip-muted hover:underline">
              Cancel
            </button>
          </span>
        ) : (
          <button
            type="button"
            disabled={busy !== null || !!tracking.error || !readAt}
            onClick={() => setConfirmOn(true)}
            className="rounded-lg border border-bip-border px-2.5 py-1 font-medium text-bip-text hover:bg-bip-page disabled:opacity-50"
          >
            Turn on copying
          </button>
        )}
      </div>

      {message && <p className="mb-3 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-900">{message}</p>}
      {error && <p className="mb-3 rounded-lg border border-bip-danger/30 bg-bip-danger/10 px-3 py-2 text-xs text-bip-danger">{error}</p>}

      {tracking.error ? (
        <p className="mb-3 rounded-lg border border-bip-danger/30 bg-bip-danger/10 px-3 py-2 text-sm text-bip-danger">{tracking.error}</p>
      ) : (
        <div className="space-y-3 text-xs text-bip-text">
          {tracking.toFix.length > 0 && (
            <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-amber-900">
              <p className="font-semibold">Names and cells to fix on the sheets</p>
              <ul className="mt-1 list-disc space-y-0.5 pl-4">
                {tracking.toFix.map((line) => (
                  <li key={line}>{line}</li>
                ))}
              </ul>
            </div>
          )}
          {tracking.onboardingNotOnSheet.length > 0 && (
            <p>
              <span className="font-semibold">Being onboarded, not on the tracking sheet yet (left as they are):</span>{" "}
              {tracking.onboardingNotOnSheet.join(", ")}
            </p>
          )}
          <details className="rounded-lg border border-bip-border px-3 py-2" open={!tracking.copyOn}>
            <summary className="cursor-pointer font-semibold">
              {tracking.copyOn ? "The next copy changes" : "Copying would change"} {fromSheet.length} client
              {fromSheet.length === 1 ? "" : "s"} from the sheet
            </summary>
            <ChangeList changes={fromSheet} empty="Every client on the sheet already matches it." />
          </details>
          <details className="rounded-lg border border-bip-border px-3 py-2">
            <summary className="cursor-pointer font-semibold">
              …turn off {noPackage.length} client{noPackage.length === 1 ? "" : "s"} listed on the Master Sheet with no Package
            </summary>
            <ChangeList changes={noPackage} empty="No client listed without a Package has services or hours." />
          </details>
          <details className="rounded-lg border border-bip-border px-3 py-2">
            <summary className="cursor-pointer font-semibold">
              …and turn off {offSheet.length} client{offSheet.length === 1 ? "" : "s"} that aren&apos;t on the Master Sheet at all
            </summary>
            <ChangeList changes={offSheet} empty="No client missing from the Master Sheet has services or hours." />
          </details>
        </div>
      )}

      <div className="mt-4 text-xs text-bip-text">
        <p className="font-semibold">&ldquo;This looks wrong&rdquo; reports ({tracking.reports.length} open)</p>
        {tracking.reports.length === 0 ? (
          <p className="mt-1 text-bip-muted">None open. A report closes on its own when the sheet&apos;s value changes.</p>
        ) : (
          <ul className="mt-1 space-y-2">
            {tracking.reports.map((r) => (
              <li key={r.id} className="rounded-lg border border-bip-border px-3 py-2">
                <p>
                  <span className="font-semibold">{r.clientName}</span>, {r.field}: sheet says {r.sheetValue}
                  {r.suggested ? `; ${r.by ?? "someone"} says ${r.suggested}` : `; from ${r.by ?? "someone"}`}
                  <span className="text-bip-muted"> ({new Date(r.createdAt).toLocaleDateString()})</span>
                </p>
                {r.note && <p className="mt-0.5 text-bip-muted">{r.note}</p>}
                {r.emailError && <p className="mt-0.5 text-bip-danger">The email didn&apos;t send: {r.emailError}</p>}
                <div className="mt-1 flex gap-3">
                  <button
                    type="button"
                    disabled={busy !== null}
                    onClick={() => void act("close_report", { id: r.id, status: "fixed" }, () => "Marked fixed.")}
                    className="font-medium hover:underline disabled:opacity-50"
                  >
                    Fixed on the sheet
                  </button>
                  <button
                    type="button"
                    disabled={busy !== null}
                    onClick={() => void act("close_report", { id: r.id, status: "dismissed" }, () => "Marked not needed.")}
                    className="text-bip-muted hover:underline disabled:opacity-50"
                  >
                    Not needed
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="mt-4 text-xs text-bip-text">
        <p className="font-semibold">Who gets &ldquo;This looks wrong&rdquo; emails</p>
        <p className="text-bip-muted">Sent from the alert sender&apos;s Gmail (the same one that sends job alerts).</p>
        <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1">
          {people.map((person) => (
            <label key={person.id} className="flex items-center gap-1.5">
              <input
                type="checkbox"
                checked={alertPeople.includes(person.id)}
                disabled={busy !== null}
                onChange={(event) => {
                  const next = event.target.checked ? [...alertPeople, person.id] : alertPeople.filter((id) => id !== person.id);
                  setAlertPeople(next);
                  void act("alert_people", { ids: next });
                }}
              />
              {person.full_name || person.email}
            </label>
          ))}
        </div>
      </div>
    </section>
  );
}

function ChangeList({ changes, empty }: { changes: TrackingPanelData["changes"]; empty: string }) {
  if (changes.length === 0) return <p className="mt-2 text-bip-muted">{empty}</p>;
  return (
    <ul className="mt-2 space-y-1.5">
      {changes.map((c) => (
        <li key={c.clientId}>
          <span className="font-semibold">{c.clientName}</span>
          {c.servicesBefore !== c.servicesAfter && (
            <span className="block pl-3">
              Services: {c.servicesBefore} → {c.servicesAfter}
            </span>
          )}
          {c.hoursBefore !== c.hoursAfter && (
            <span className="block pl-3">
              Hours: {c.hoursBefore} → {c.hoursAfter}
            </span>
          )}
          {c.servicesBefore === c.servicesAfter && c.hoursBefore === c.hoursAfter && (
            <span className="block pl-3 text-bip-muted">Same services; only how a value is written changes</span>
          )}
        </li>
      ))}
    </ul>
  );
}
