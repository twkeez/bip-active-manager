"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Eye } from "lucide-react";

/**
 * Shown on every page while an admin is viewing as someone. Read-only: proxy.ts
 * refuses every save until "Stop viewing".
 */
export default function ViewAsBanner({ name, expiresAt }: { name: string; expiresAt: number }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const ends = new Date(expiresAt).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });

  async function stop() {
    setBusy(true);
    setProblem(null);
    try {
      const res = await fetch("/api/view-as", { method: "DELETE" });
      const body = (await res.json().catch(() => ({}))) as { problems?: string[]; error?: string };
      if (!res.ok) {
        setProblem(body.error ?? `Stopping failed (${res.status}).`);
        setBusy(false);
        return;
      }
      // Any tidy-up problem (session not revoked, log not closed) is logged by
      // the server; the view itself is over because its cookie is gone.
      router.push("/dashboard");
      router.refresh();
    } catch (err) {
      setProblem(`Stopping failed: ${err instanceof Error ? err.message : String(err)}`);
      setBusy(false);
    }
  }

  return (
    <div
      role="status"
      className="sticky top-0 z-30 flex flex-wrap items-center gap-3 bg-[var(--bip-accent)] px-4 py-2 text-sm text-white"
    >
      <Eye size={16} aria-hidden="true" />
      <span>
        Viewing as <strong>{name}</strong>, read-only. Nothing can be saved. Ends at {ends}.
      </span>
      {problem && <span className="font-semibold">{problem}</span>}
      <button
        type="button"
        onClick={stop}
        disabled={busy}
        className="ml-auto rounded-md bg-white px-3 py-1 text-xs font-semibold text-[var(--bip-accent)] hover:opacity-90 disabled:opacity-60"
      >
        {busy ? "Stopping…" : "Stop viewing"}
      </button>
    </div>
  );
}
