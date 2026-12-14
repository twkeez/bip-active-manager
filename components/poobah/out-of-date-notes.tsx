import Link from "next/link";
import { STATUS_STALE_DAYS } from "@/lib/poobah/freshness";

export type OutOfDateNote = { clientId: number; name: string; strategist: string | null; reason: string; href: string };

/**
 * The statuses that need a fresh look, at the top of Client Watch. Nothing
 * rewrites a status on its own, so this is how a stale one gets noticed.
 * Strategists see only their own clients, open; admins see everyone's, folded.
 */
export default function OutOfDateNotes({ notes, open }: { notes: OutOfDateNote[]; open: boolean }) {
  if (notes.length === 0) return null;
  return (
    <details open={open} className="rounded-xl border border-amber-500/30 bg-amber-500/5">
      <summary className="cursor-pointer px-4 py-2.5 text-sm text-amber-100">
        {notes.length} {notes.length === 1 ? "status needs" : "statuses need"} updating
        <span className="ml-2 text-xs text-bip-muted">
          older than the newest log entry, or more than {STATUS_STALE_DAYS} days old
        </span>
      </summary>
      <ul className="border-t border-amber-500/20">
        {notes.map((note) => (
          <li key={note.clientId} className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 border-b border-amber-500/10 px-4 py-2 last:border-0">
            <Link href={note.href} className="text-sm font-medium text-bip-text hover:text-bip-accent">
              {note.name}
            </Link>
            <span className="text-xs text-bip-muted">
              {note.reason}
              {note.strategist ? ` · ${note.strategist}` : ""}
            </span>
          </li>
        ))}
      </ul>
    </details>
  );
}
