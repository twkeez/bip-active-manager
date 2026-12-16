"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Eye } from "lucide-react";

export type ViewAsPerson = { id: string; name: string; role: "admin" | "strategist" };

/**
 * Admin-only "View as…" list. Picking someone starts a read-only session as
 * that person (app/api/view-as) and reloads Home as they'd see it.
 */
export default function ViewAsPicker({ people, error }: { people: ViewAsPerson[]; error: string | null }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(error);

  async function start(person: ViewAsPerson) {
    setBusy(person.id);
    setProblem(null);
    try {
      const res = await fetch("/api/view-as", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userId: person.id }),
      });
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setProblem(body.error ?? `Couldn't start viewing as ${person.name} (${res.status}).`);
        setBusy(null);
        return;
      }
      router.push("/dashboard");
      router.refresh();
    } catch (err) {
      setProblem(`Couldn't start viewing as ${person.name}: ${err instanceof Error ? err.message : String(err)}`);
      setBusy(null);
    }
  }

  return (
    <div className="flex flex-col gap-1">
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
        className="flex w-full items-center gap-2.5 rounded-lg px-3 py-1.5 text-sm text-[var(--text-muted)] transition-colors hover:bg-[var(--bip-hover)] hover:text-[var(--text)]"
      >
        <Eye size={15} aria-hidden="true" />
        View as…
      </button>
      {open && (
        <ul className="flex max-h-60 flex-col gap-0.5 overflow-y-auto pl-2">
          {people.length === 0 && !problem && (
            <li className="px-3 py-1 text-xs text-[var(--text-subtle)]">No one else on the team yet.</li>
          )}
          {people.map((person) => (
            <li key={person.id}>
              <button
                type="button"
                disabled={busy !== null}
                onClick={() => start(person)}
                className="flex w-full items-center gap-2 rounded-md px-3 py-1 text-left text-xs text-[var(--text)] hover:bg-[var(--bip-hover)] disabled:opacity-50"
              >
                <span className="truncate">{busy === person.id ? `Opening ${person.name}…` : person.name}</span>
                <span className="ml-auto text-[0.6rem] uppercase tracking-wide text-[var(--text-subtle)]">
                  {person.role}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {problem && (
        <p role="alert" className="px-3 text-xs text-[var(--bip-danger,#b42318)]">
          {problem}
        </p>
      )}
    </div>
  );
}
