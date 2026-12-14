"use client";

import { useState } from "react";
import { Loader2 } from "lucide-react";
import { SHEET_FIELD_LABELS, SHEET_LOCKED_FIELDS, type SheetField } from "@/lib/clients/tracking-sheet";
import { isServiceActive, norm } from "@/lib/clients/service-active";
import type { ClientRow } from "@/lib/types/client";

/**
 * Services and hours come from the Marketing Services Tracking sheet, so they
 * aren't edited in the app. "This looks wrong" sends a note to the people who
 * keep the sheet (lib/clients/sheet-fix.ts) and changes nothing here.
 */

type SheetValues = Pick<ClientRow, SheetField>;

export function sheetValueLabel(field: SheetField, values: Partial<SheetValues>): string {
  const value = values[field];
  if (field === "total_package_hours" || field === "hours_for_strategist") {
    return value == null || value === "" ? "none" : String(Number(value));
  }
  if (!isServiceActive(value as string | null)) return "off";
  return field === "blog" ? `${norm(value as string)} a month` : norm(value as string);
}

/** The values as the sheet gave them, for an edit form that no longer edits them. */
export function SheetValuesReadOnly({ form }: { form: Partial<SheetValues> }) {
  return (
    <div className="block">
      <span className="mb-1 block text-xs font-medium text-bip-text">Services and hours</span>
      <dl className="grid grid-cols-2 gap-x-3 gap-y-1 rounded-lg border border-bip-border px-3 py-2 text-xs opacity-80">
        {SHEET_LOCKED_FIELDS.map((field) => (
          <div key={field} className="flex justify-between gap-2">
            <dt className="text-bip-muted">{SHEET_FIELD_LABELS[field]}</dt>
            <dd className="text-bip-text">{sheetValueLabel(field, form)}</dd>
          </div>
        ))}
      </dl>
      <p className="mt-1 text-[11px] text-bip-muted">
        Set on the Marketing Services Tracking sheet; the app copies it every morning. If something is wrong, use
        &ldquo;This looks wrong&rdquo; on the client page.
      </p>
    </div>
  );
}

export default function SheetFixForm({
  clientId,
  values,
  accent,
  onClose,
}: {
  clientId: number;
  values: Partial<SheetValues>;
  accent: string;
  onClose: () => void;
}) {
  const [field, setField] = useState<SheetField>("smm");
  const [suggested, setSuggested] = useState("");
  const [note, setNote] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  async function send() {
    setSending(true);
    setError(null);
    try {
      const response = await fetch(`/api/clients/${clientId}/sheet-fix`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ field, suggested, note }),
      });
      const payload = (await response.json().catch(() => ({}))) as {
        error?: string;
        emailed?: boolean;
        emailError?: string;
      };
      if (!response.ok) throw new Error(payload.error ?? `Couldn't send it (${response.status})`);
      setDone(
        payload.emailed
          ? "Sent. The people who keep the sheet have an email, and it's listed on the Team page."
          : `Saved and listed on the Team page, but the email didn't send: ${payload.emailError ?? "unknown reason"}`,
      );
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Couldn't send it");
    } finally {
      setSending(false);
    }
  }

  if (done) {
    return (
      <div className="mt-3 rounded-xl border bg-white/80 p-3" style={{ borderColor: accent }}>
        <p className="text-[12px] text-[#191813]">{done}</p>
        <button type="button" onClick={onClose} style={{ color: accent }} className="mt-2 text-[11.5px] font-semibold hover:underline">
          Close
        </button>
      </div>
    );
  }

  return (
    <div className="mt-3 rounded-xl border bg-white/80 p-3" style={{ borderColor: accent }}>
      <p className="text-[11.5px] leading-snug text-[#191813]">
        Services and hours come from the Marketing Services Tracking sheet. Tell the people who keep it what looks
        wrong; nothing changes here until the sheet does.
      </p>
      <div className="mt-3 grid gap-2 sm:grid-cols-2">
        <label className="flex flex-col gap-1">
          <span className="text-[12px] font-semibold text-[#191813]">What looks wrong</span>
          <select
            value={field}
            disabled={sending}
            onChange={(event) => setField(event.target.value as SheetField)}
            className="rounded-lg border border-[#E6E3DA] bg-white px-2 py-1 text-[12px] text-[#191813] focus:outline-none"
          >
            {SHEET_LOCKED_FIELDS.map((f) => (
              <option key={f} value={f}>
                {SHEET_FIELD_LABELS[f]} (now {sheetValueLabel(f, values)})
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-[12px] font-semibold text-[#191813]">What it should be</span>
          <input
            value={suggested}
            disabled={sending}
            maxLength={200}
            onChange={(event) => setSuggested(event.target.value)}
            placeholder="e.g. Premium"
            className="rounded-lg border border-[#E6E3DA] bg-white px-2 py-1 text-[12px] text-[#191813] focus:outline-none"
          />
        </label>
      </div>
      <label className="mt-2 flex flex-col gap-1">
        <span className="text-[12px] font-semibold text-[#191813]">Note (optional)</span>
        <textarea
          value={note}
          disabled={sending}
          maxLength={1000}
          rows={2}
          onChange={(event) => setNote(event.target.value)}
          placeholder="Why you think so"
          className="rounded-lg border border-[#E6E3DA] bg-white px-2 py-1 text-[12px] text-[#191813] focus:outline-none"
        />
      </label>
      {error && <p className="mt-2 text-[11.5px] text-red-600">{error}</p>}
      <div className="mt-3 flex items-center gap-2">
        <button
          type="button"
          disabled={sending || (!suggested.trim() && !note.trim())}
          onClick={() => void send()}
          style={{ background: accent }}
          className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-[12px] font-semibold text-white disabled:opacity-60"
        >
          {sending && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
          Send to the sheet keepers
        </button>
        <button type="button" disabled={sending} onClick={onClose} className="text-[12px] text-[#6B6858] hover:underline">
          Cancel
        </button>
      </div>
    </div>
  );
}
