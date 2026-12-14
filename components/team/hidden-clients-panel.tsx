"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
import type { HiddenPanelData } from "@/lib/clients/hidden-clients";

/**
 * Hide a client that isn't on the Master Sheet, or bring a hidden one back.
 * Nothing is deleted (lib/clients/hidden-clients.ts).
 */
export default function HiddenClientsPanel({ data }: { data: HiddenPanelData }) {
  const router = useRouter();
  const [busy, setBusy] = useState<number | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function setHidden(id: number, hidden: boolean) {
    setBusy(id);
    setError(null);
    setMessage(null);
    try {
      const response = await fetch(`/api/clients/${id}/hide`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ hidden }),
      });
      const payload = (await response.json().catch(() => ({}))) as { error?: string; name?: string };
      if (!response.ok) throw new Error(payload.error ?? `That didn't work (${response.status})`);
      setMessage(hidden ? `Hid ${payload.name}. Everything about it is kept.` : `Brought back ${payload.name}.`);
      router.refresh();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "That didn't work");
    } finally {
      setBusy(null);
    }
  }

  const button = (id: number, hidden: boolean, label: string) => (
    <button
      type="button"
      disabled={busy !== null}
      onClick={() => void setHidden(id, hidden)}
      className="inline-flex items-center gap-1 rounded-lg border border-bip-border px-2 py-0.5 text-xs font-medium text-bip-text hover:bg-bip-page disabled:opacity-60"
    >
      {busy === id && <Loader2 className="h-3 w-3 animate-spin" aria-hidden />}
      {label}
    </button>
  );

  return (
    <section>
      <h2 className="mb-1 text-sm font-semibold text-bip-text">Hidden clients</h2>
      <p className="mb-3 text-xs text-bip-muted">
        A hidden client drops out of the client lists and the morning jobs. Nothing is deleted: its reports, snapshots
        and Basecamp history are kept, and you can bring it back here any time.
      </p>

      {message && <p className="mb-3 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-900">{message}</p>}
      {error && <p className="mb-3 rounded-lg border border-bip-danger/30 bg-bip-danger/10 px-3 py-2 text-xs text-bip-danger">{error}</p>}

      {data.setupNeeded ? (
        <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
          Hiding isn&apos;t set up yet. Run supabase/migrations/20261214130000_client_hidden.sql, then reload.
        </p>
      ) : (
        <div className="space-y-3 text-xs">
          {data.error && (
            <p className="rounded-lg border border-bip-danger/30 bg-bip-danger/10 px-3 py-2 text-bip-danger">{data.error}</p>
          )}
          {!data.error && (
            <div className="rounded-lg border border-bip-border px-3 py-2">
              <p className="font-semibold">Not on the Master Sheet ({data.notOnSheet.length})</p>
              {data.notOnSheet.length === 0 ? (
                <p className="mt-1 text-bip-muted">Every shown client is on the Master Sheet.</p>
              ) : (
                <ul className="mt-1 space-y-1">
                  {data.notOnSheet.map((c) => (
                    <li key={c.id} className="flex items-center justify-between gap-3">
                      <span>
                        {c.name}
                        {c.onboarding && <span className="ml-2 text-bip-muted">being onboarded</span>}
                      </span>
                      {button(c.id, true, "Hide")}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
          <div className="rounded-lg border border-bip-border px-3 py-2">
            <p className="font-semibold">Hidden ({data.hidden.length})</p>
            {data.hidden.length === 0 ? (
              <p className="mt-1 text-bip-muted">No clients are hidden.</p>
            ) : (
              <ul className="mt-1 space-y-1">
                {data.hidden.map((c) => (
                  <li key={c.id} className="flex items-center justify-between gap-3">
                    <span>
                      {c.name}
                      <span className="ml-2 text-bip-muted">
                        hidden {new Date(c.hiddenAt).toLocaleDateString()}
                        {c.hiddenBy ? ` by ${c.hiddenBy}` : ""}
                      </span>
                    </span>
                    {button(c.id, false, "Bring back")}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
