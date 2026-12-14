"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { ReportStateBadge } from "@/components/reporting/report-state-badge";
import { CADENCE_LABELS, REPORT_CADENCES, type ReportCadence } from "@/lib/reporting/periods/report-period";
import {
  monthLabel,
  SENT_VIA,
  SENT_VIA_LABELS,
  type MonthKey,
  type ReportState,
  type SentVia,
  type StoredReportState,
} from "@/lib/reporting/monthly";

export type MonthStatus = {
  state: ReportState;
  sentVia: SentVia[];
  updatedAt: string | null;
};

/** Where the report's Google numbers come from (lib/reporting/periods/stored-report.ts). */
export type ReportNumbers = {
  cadence: ReportCadence;
  /** "November 2026" or "Q4 2026 (October to December)". */
  title: string;
  ready: boolean;
  /** What is stored and when it was pulled. */
  line: string;
  /** What is missing; each one stops the PDF and Word exports. */
  problems: string[];
  notes: string[];
};

const shortDate = (iso: string) =>
  new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "America/New_York" });

/**
 * The strip across the top of a client's report: which month it's for, where it
 * stands, and the button that moves it on. Saves through
 * /api/reports/[clientId]/month, then reloads the page so every count agrees.
 */
export default function MonthStatusBar({
  clientId,
  month,
  status,
  tracked,
  problem,
  numbers,
}: {
  clientId: number;
  month: MonthKey;
  status: MonthStatus;
  /** False until monthly_reports exists. */
  tracked: boolean;
  /** Why the state couldn't be read, if it couldn't. */
  problem: string | null;
  numbers: ReportNumbers;
}) {
  const router = useRouter();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [choosingVia, setChoosingVia] = useState(false);
  const [via, setVia] = useState<SentVia[]>([]);
  const label = monthLabel(month);
  const [savingCadence, setSavingCadence] = useState(false);

  async function setCadence(next: ReportCadence) {
    if (next === numbers.cadence) return;
    setSavingCadence(true);
    setError(null);
    try {
      const response = await fetch(`/api/reports/${clientId}/cadence`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ cadence: next }),
      });
      const body = (await response.json().catch(() => ({}))) as { error?: string };
      if (!response.ok) {
        setError(body.error ?? `Could not save (${response.status}).`);
        return;
      }
      router.refresh();
    } catch (caught) {
      setError(`Could not save: ${(caught as Error).message}`);
    } finally {
      setSavingCadence(false);
    }
  }

  async function move(next: StoredReportState, sentVia: SentVia[] = []) {
    setSaving(true);
    setError(null);
    try {
      const response = await fetch(`/api/reports/${clientId}/month`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ month, status: next, sentVia }),
      });
      const body = (await response.json().catch(() => ({}))) as { error?: string };
      if (!response.ok) {
        setError(body.error ?? `Could not save (${response.status}).`);
        return;
      }
      setChoosingVia(false);
      setVia([]);
      router.refresh();
    } catch (caught) {
      setError(`Could not save: ${(caught as Error).message}`);
    } finally {
      setSaving(false);
    }
  }

  const button = "rounded-md px-3 py-1.5 text-xs font-medium disabled:opacity-50";
  const primary = `${button} bg-bip-accent text-white`;
  const quiet = `${button} border border-bip-border text-bip-text hover:bg-bip-hover`;

  return (
    <div className="shrink-0 space-y-2 border-b border-bip-border bg-bip-card px-4 py-3 text-sm">
      <div className="flex flex-wrap items-center gap-3">
        <span className="font-medium text-bip-text">{label} report</span>
        <label className="flex items-center gap-1.5 text-xs text-bip-muted">
          Reported
          <select
            className="rounded-md border border-bip-border bg-bip-card px-2 py-1 text-xs text-bip-text"
            value={numbers.cadence}
            disabled={savingCadence}
            onChange={(event) => setCadence(event.target.value as ReportCadence)}
          >
            {REPORT_CADENCES.map((option) => (
              <option key={option} value={option}>
                {CADENCE_LABELS[option]}
              </option>
            ))}
          </select>
        </label>
        {problem ? (
          <span className="text-bip-danger">{problem}</span>
        ) : !tracked ? (
          <span className="text-bip-muted">States can&apos;t be saved until the Reporting database step is run.</span>
        ) : (
          <>
            <ReportStateBadge state={status.state} />
            {status.updatedAt && (
              <span className="text-xs text-bip-muted">
                {shortDate(status.updatedAt)}
                {status.sentVia.length > 0 && ` · ${status.sentVia.map((v) => SENT_VIA_LABELS[v]).join(", ")}`}
              </span>
            )}
            <span className="flex flex-wrap gap-2">
              {status.state === "not_started" && (
                <button type="button" className={primary} disabled={saving} onClick={() => move("draft")}>
                  Start draft
                </button>
              )}
              {status.state === "draft" && (
                <button type="button" className={primary} disabled={saving} onClick={() => move("reviewed")}>
                  Mark reviewed
                </button>
              )}
              {status.state === "reviewed" && !choosingVia && (
                <button type="button" className={primary} disabled={saving} onClick={() => setChoosingVia(true)}>
                  Mark sent
                </button>
              )}
              {(status.state === "reviewed" || status.state === "sent") && !choosingVia && (
                <button type="button" className={quiet} disabled={saving} onClick={() => move("draft")}>
                  Back to draft
                </button>
              )}
            </span>
          </>
        )}
      </div>

      {choosingVia && (
        <fieldset className="flex flex-wrap items-center gap-3">
          <legend className="sr-only">How the report was sent</legend>
          <span className="text-bip-muted">How did it go to the client?</span>
          {SENT_VIA.map((option) => (
            <label key={option} className="flex items-center gap-1.5 text-bip-text">
              <input
                type="checkbox"
                checked={via.includes(option)}
                onChange={(event) =>
                  setVia((current) =>
                    event.target.checked ? [...current, option] : current.filter((value) => value !== option),
                  )
                }
              />
              {SENT_VIA_LABELS[option]}
            </label>
          ))}
          <button type="button" className={primary} disabled={saving || via.length === 0} onClick={() => move("sent", via)}>
            Save as sent
          </button>
          <button type="button" className={quiet} disabled={saving} onClick={() => setChoosingVia(false)}>
            Cancel
          </button>
        </fieldset>
      )}

      {error && (
        <p role="alert" className="text-bip-danger">
          {error}
        </p>
      )}
      <div
        className={`rounded-md border px-3 py-2 text-xs ${
          numbers.ready && numbers.problems.length === 0
            ? "border-bip-border text-bip-muted"
            : "bip-badge-warning border-transparent"
        }`}
      >
        <p>
          <span className="font-medium">Numbers: {numbers.title}.</span> {numbers.line}
        </p>
        {numbers.problems.length > 0 && (
          <ul className="mt-1 list-disc space-y-0.5 pl-4">
            {numbers.problems.map((text) => (
              <li key={text}>{text}</li>
            ))}
            <li>The PDF and Word downloads stay off until every source is stored.</li>
          </ul>
        )}
        {numbers.notes.length > 0 && (
          <ul className="mt-1 list-disc space-y-0.5 pl-4">
            {numbers.notes.map((text) => (
              <li key={text}>{text}</li>
            ))}
          </ul>
        )}
        <p className="mt-1">
          Social covers the same month or quarter. Rankings and reviews show their latest reading, dated on the report. Sending the Client Snapshot
          email marks the report sent on its own.
        </p>
      </div>
    </div>
  );
}
