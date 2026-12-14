"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, Crown } from "lucide-react";
import BasecampWaiting from "@/components/poobah/basecamp-waiting";
import { ToolPage } from "@/components/ui/tool-page";
import { CLIENT_WATCH_NAME } from "@/lib/poobah/notes";
import type { ClientWaiting } from "@/lib/poobah/waiting";

/** A client with no notes yet: its Basecamp info, and a status box that starts its page. */
export default function StartNotes({ clientId, name, waiting }: { clientId: number; name: string; waiting: ClientWaiting }) {
  const router = useRouter();
  const [status, setStatus] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function start() {
    setSaving(true);
    setError(null);
    try {
      const res = await fetch("/api/poobah-client-watch", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ client: clientId, status: status.trim() }),
      });
      const payload = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string; result?: { watch: { id: number } } };
      if (!res.ok || !payload.ok || !payload.result) throw new Error(payload.error ?? `Not saved (HTTP ${res.status}).`);
      router.push(`/client-watch/${payload.result.watch.id}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Not saved.");
      setSaving(false);
    }
  }

  return (
    <ToolPage
      title={name}
      icon={Crown}
      maxWidth="4xl"
      description={
        <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <Link href="/client-watch" className="inline-flex items-center gap-1 text-bip-muted hover:text-bip-text">
            <ArrowLeft className="h-3.5 w-3.5" /> {CLIENT_WATCH_NAME}
          </Link>
          <Link href={`/dashboard/clients/${clientId}`} className="text-bip-accent hover:underline">
            Open client record
          </Link>
        </span>
      }
    >
      <BasecampWaiting waiting={waiting} />
      <section className="space-y-2 rounded-xl border border-bip-border bg-bip-card p-4">
        <h2 className="text-xs font-medium uppercase tracking-wide text-bip-muted">Current status</h2>
        <p className="text-sm text-bip-muted">
          No notes yet. Write a status to start this client&apos;s page; open items, a log and basics can be added after.
        </p>
        <textarea
          value={status}
          onChange={(event) => setStatus(event.target.value)}
          rows={4}
          className="w-full rounded-md border border-bip-border bg-transparent px-3 py-2 text-sm text-bip-text"
          placeholder="Where things stand with this client"
        />
        {error && <p className="text-sm text-red-300">Not saved: {error}</p>}
        <button
          onClick={() => void start()}
          disabled={saving || !status.trim()}
          className="rounded-md bg-bip-accent px-3 py-1.5 text-sm font-medium text-white disabled:opacity-50"
        >
          {saving ? "Saving…" : "Save status"}
        </button>
      </section>
    </ToolPage>
  );
}
