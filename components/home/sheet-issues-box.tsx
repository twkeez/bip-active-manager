"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { SheetIssuesBox as Box, SheetLinks } from "@/lib/clients/sheet-issues";

const TZ = "America/New_York";

function fmtDay(value: string): string {
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: TZ });
}

const SHEET_LABEL = {
  tracking: "Tracking sheet",
  master: "Master Sheet",
  build: "Client Services Tracking sheet",
  wiring: "Project Wiring",
} as const;

/**
 * Sheet issues: what needs fixing on the Master Sheet, the tracking sheet,
 * the Client Services Tracking sheet or Project Wiring. Shown to admins and the sheet keepers,
 * and only when something is open.
 */
export default function SheetIssuesBox({
  box,
  sheetLinks,
}: {
  box: Box;
  sheetLinks: SheetLinks;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const count = box.issues.length + box.reports.length;
  if (count === 0 && !box.error) return null;

  async function close(kind: "issue" | "report", id: number, status: "fixed" | "dismissed") {
    setBusy(`${kind}${id}`);
    setError(null);
    try {
      const response = await fetch("/api/clients/sheet-issues", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ kind, id, status }),
      });
      const payload = (await response.json().catch(() => ({}))) as { error?: string };
      if (!response.ok) throw new Error(payload.error ?? `That didn't work (${response.status})`);
      router.refresh();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "That didn't work");
    } finally {
      setBusy(null);
    }
  }

  const button = "rounded-md border border-bip-border px-2.5 py-1 text-xs text-bip-text hover:bg-bip-hover disabled:opacity-50";

  return (
    <section className="space-y-3" aria-label="Sheet issues">
      <h2 className="bip-section-label">Sheet issues{count > 0 ? ` (${count})` : ""}</h2>
      <div className="space-y-3 rounded-xl border border-amber-500/40 bg-amber-500/10 p-4 text-sm text-bip-text">
        {box.error && <p role="alert" className="text-red-600">{box.error}</p>}
        {error && <p role="alert" className="text-red-600">{error}</p>}

        {box.issues.length > 0 && (
          <ul className="divide-y divide-bip-border">
            {box.issues.map((issue) => (
              <li key={`i${issue.id}`} className="flex flex-wrap items-start justify-between gap-2 py-2">
                <div className="min-w-0 flex-1">
                  <p className="text-xs text-bip-muted">
                    {issue.sheet === "wiring" ? (
                      <Link href={sheetLinks.wiring} className="underline-offset-2 hover:underline">
                        {SHEET_LABEL.wiring}
                      </Link>
                    ) : (
                      <a href={sheetLinks[issue.sheet]} target="_blank" rel="noopener noreferrer" className="underline-offset-2 hover:underline">
                        {SHEET_LABEL[issue.sheet]}
                      </a>
                    )}{" "}
                    · since {fmtDay(issue.firstSeenAt)}
                  </p>
                  <p>{issue.text}</p>
                </div>
                <div className="flex gap-1">
                  <button type="button" className={button} disabled={busy !== null} onClick={() => void close("issue", issue.id, "fixed")}>
                    {issue.sheet === "wiring" ? "Fixed" : "Fixed on the sheet"}
                  </button>
                  <button type="button" className={button} disabled={busy !== null} onClick={() => void close("issue", issue.id, "dismissed")}>
                    Not a problem
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}

        {box.reports.length > 0 && (
          <ul className="divide-y divide-bip-border">
            {box.reports.map((report) => (
              <li key={`r${report.id}`} className="flex flex-wrap items-start justify-between gap-2 py-2">
                <div className="min-w-0 flex-1">
                  <p className="text-xs text-bip-muted">
                    &ldquo;This looks wrong&rdquo; from {report.by ?? "someone"} · {fmtDay(report.createdAt)}
                  </p>
                  <p>
                    {report.clientId != null ? (
                      <Link href={`/dashboard/clients/${report.clientId}`} className="font-medium underline-offset-2 hover:underline">
                        {report.clientName}
                      </Link>
                    ) : (
                      <span className="font-medium">{report.clientName}</span>
                    )}
                    , {report.field}: the sheet says {report.sheetValue}
                    {report.suggested ? `, should be ${report.suggested}` : ""}.
                  </p>
                  {report.note && <p className="text-bip-muted">{report.note}</p>}
                  {report.emailError && <p className="text-xs text-red-600">The email about it didn&apos;t send: {report.emailError}</p>}
                </div>
                <div className="flex gap-1">
                  <button type="button" className={button} disabled={busy !== null} onClick={() => void close("report", report.id, "fixed")}>
                    Fixed on the sheet
                  </button>
                  <button type="button" className={button} disabled={busy !== null} onClick={() => void close("report", report.id, "dismissed")}>
                    Not needed
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}

        <p className="text-xs text-bip-muted">
          Admins and the people who get the sheet emails see this. The Master Sheet and the tracking sheet are read each
          morning: an issue that&apos;s fixed on the sheet closes then, and &ldquo;Fixed on the sheet&rdquo; comes back if the
          next read still finds it. &ldquo;Not a problem&rdquo; stays closed while the row stays the same. The Client Services
          Tracking sheet isn&apos;t read, so its issues stay until someone closes them.
        </p>
      </div>
    </section>
  );
}
