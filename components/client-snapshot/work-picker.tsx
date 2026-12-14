"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import type { SnapshotWorkChoice } from "@/lib/client-snapshot/load";

const day = (iso: string) =>
  new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "America/New_York" });

const when = (iso: string) =>
  new Date(iso).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: "America/New_York" });

/**
 * Step 2 of the snapshot: tick which of our Basecamp posts the client sees
 * under "What we did". Nothing shows unless ticked. Internal preview only.
 */
export default function WorkPicker({
  clientId,
  month,
  periodTitle,
  choices,
  savedBy,
}: {
  clientId: number;
  /** The month the page shows (?month=), so the ticks save to that period. */
  month: string | null;
  periodTitle: string;
  choices: SnapshotWorkChoice[];
  savedBy: { updatedAt: string; updatedBy: string } | null;
}) {
  const router = useRouter();
  const saved = choices.filter((choice) => choice.picked).map((choice) => choice.recordingId);
  const [ticked, setTicked] = useState<Set<number>>(() => new Set(saved));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const changed = ticked.size !== saved.length || saved.some((id) => !ticked.has(id));

  function toggle(id: number) {
    setNotice(null);
    setTicked((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  async function save() {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch(`/api/client-snapshot/${clientId}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "save_work_picks", month: month ?? undefined, recordingIds: [...ticked] }),
      });
      const body = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string; ticked?: number; of?: number };
      if (!res.ok || !body.ok) throw new Error(body.error ?? `Failed (HTTP ${res.status}).`);
      setNotice(`Saved: ${body.ticked} of ${body.of} posts will show.`);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed.");
    } finally {
      setBusy(false);
    }
  }

  const button =
    "rounded-md border border-bip-border px-3 py-1.5 text-xs font-medium text-bip-text hover:bg-bip-hover disabled:opacity-50";

  return (
    <div className="mx-auto max-w-3xl space-y-3 rounded-xl border border-bip-border bg-bip-card px-4 py-3 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="text-bip-muted">
          <p>
            <span className="font-medium text-bip-text">What we did: tick the posts the client should see</span> ({ticked.size} of{" "}
            {choices.length} ticked for {periodTitle})
          </p>
          <p>
            Nothing shows unless ticked. Leave out private notes, personal details and anything not meant for the practice.{" "}
            {savedBy ? `Last saved ${when(savedBy.updatedAt)} by ${savedBy.updatedBy.split("@")[0]}.` : "Not saved yet for this period."}
          </p>
        </div>
        <button className={button} disabled={busy || !changed} onClick={() => void save()}>
          {busy ? "Saving…" : changed ? "Save ticks" : "Saved"}
        </button>
      </div>
      {error && <p className="text-[var(--danger-fg)]">{error}</p>}
      {notice && <p className="text-bip-muted">{notice}</p>}
      {choices.length === 0 ? (
        <p className="text-bip-muted">We posted nothing to this client in Basecamp in {periodTitle}, so there is nothing to tick.</p>
      ) : (
        <ul className="space-y-2 border-t border-bip-border pt-2">
          {choices.map((choice) => (
            <li key={choice.recordingId}>
              <label className="flex cursor-pointer gap-2">
                <input
                  type="checkbox"
                  className="mt-0.5"
                  checked={ticked.has(choice.recordingId)}
                  onChange={() => toggle(choice.recordingId)}
                  disabled={busy}
                />
                <span className="min-w-0">
                  <span className="block text-bip-muted">
                    {day(choice.date)} · {choice.author} · {choice.thread}
                    {choice.url && (
                      <>
                        {" · "}
                        <a href={choice.url} target="_blank" rel="noopener noreferrer" className="underline">
                          Open in Basecamp
                        </a>
                      </>
                    )}
                  </span>
                  <span className="block text-bip-text [overflow-wrap:anywhere]">{choice.excerpt}</span>
                </span>
              </label>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
