"use client";
import { useEffect, useState } from "react";
import QRCode from "qrcode";
import { Copy, Download, Loader2, Star } from "lucide-react";
import type { ReviewPace } from "@/lib/reviews/pace";

// Reviews tab (ORM clients): rating, count, review pace from the nightly
// Business Profile readings, and the review link with a QR code to print.
// Everything here comes from data already stored; nothing calls Google.

type ReviewsPayload = {
  client: { id: number; name: string; orm: string | null };
  placeId: string;
  reviewLink: string;
  pace: ReviewPace;
};

const BRAND_NAVY = "#264F91";
const STALE_HOURS = 36;

const fmtDate = (iso: string) =>
  new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
const fmtShortDate = (iso: string) => new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric" });
const plural = (n: number, word: string) => `${n.toLocaleString()} ${word}${Math.abs(n) === 1 ? "" : "s"}`;
const fileName = (name: string) => `${name.replace(/[^a-z0-9]+/gi, "-").replace(/^-|-$/g, "").toLowerCase() || "practice"}-review-qr`;

export default function ReviewsTab({ clientId }: { clientId: number }) {
  const [data, setData] = useState<ReviewsPayload | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [qrSvg, setQrSvg] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);

  useEffect(() => {
    // Each client page mounts its own tab, so there is no earlier client's
    // data to clear here.
    let live = true;
    fetch(`/api/clients/${clientId}/reviews`, { cache: "no-store" })
      .then(async (res) => {
        const body = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(body.error ?? `Could not load reviews (${res.status}).`);
        return body as ReviewsPayload;
      })
      .then((body) => live && setData(body))
      .catch((e: unknown) => live && setError(e instanceof Error ? e.message : "Could not load reviews."));
    return () => {
      live = false;
    };
  }, [clientId]);

  useEffect(() => {
    if (!data) return;
    QRCode.toString(data.reviewLink, { type: "svg", margin: 1, errorCorrectionLevel: "M", color: { dark: BRAND_NAVY, light: "#ffffff" } })
      .then(setQrSvg)
      .catch(() => setQrSvg(null));
  }, [data]);

  if (error) return <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>;
  if (!data) {
    return (
      <p className="flex items-center gap-2 text-sm text-bip-muted">
        <Loader2 className="h-4 w-4 animate-spin" /> Loading reviews…
      </p>
    );
  }

  const { pace, reviewLink, client } = data;
  const current = pace.current;

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(reviewLink);
      setCopied("Copied");
    } catch {
      setCopied("Copy failed; select the link and copy it");
    }
    setTimeout(() => setCopied(null), 2500);
  }

  async function download(kind: "png" | "svg") {
    try {
      const href =
        kind === "png"
          ? await QRCode.toDataURL(reviewLink, { width: 1200, margin: 2, errorCorrectionLevel: "M", color: { dark: BRAND_NAVY, light: "#ffffff" } })
          : `data:image/svg+xml;charset=utf-8,${encodeURIComponent(qrSvg ?? "")}`;
      const a = document.createElement("a");
      a.href = href;
      a.download = `${fileName(client.name)}.${kind}`;
      a.click();
    } catch {
      setCopied("Could not make the QR file");
      setTimeout(() => setCopied(null), 2500);
    }
  }

  if (!current) {
    return (
      <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800">
        No Business Profile readings yet. They start after the next nightly sync (about 4 a.m. Central).
      </p>
    );
  }

  const stale = pace.ageHours != null && pace.ageHours > STALE_HOURS;
  const counted = pace.months.filter((m) => m.newReviews != null);
  const top = Math.max(1, ...counted.map((m) => m.newReviews ?? 0));
  const fullMonths = counted.filter((m) => !m.partial);
  const avg = fullMonths.length ? fullMonths.reduce((s, m) => s + (m.newReviews ?? 0), 0) / fullMonths.length : null;
  const thisMonth = pace.months.at(-1);
  const ratingNow = current.rating;
  const ratingThen = pace.last90?.ratingThen ?? null;
  const ratingDelta = ratingNow != null && ratingThen != null ? Math.round((ratingNow - ratingThen) * 10) / 10 : null;

  const kpis: Array<{ value: string; label: string }> = [
    {
      value: pace.last90 ? `${pace.last90.newReviews >= 0 ? "+" : ""}${pace.last90.newReviews}` : "–",
      label: pace.last90 ? "new reviews, last 90 days" : "last 90 days: not enough nightly checks yet",
    },
    {
      value: thisMonth?.newReviews != null ? `${thisMonth.newReviews >= 0 ? "+" : ""}${thisMonth.newReviews}` : "–",
      label: "so far this month",
    },
    { value: avg != null ? avg.toFixed(1) : "–", label: avg != null ? `monthly average, ${plural(fullMonths.length, "full month")}` : "monthly average: needs a full month" },
    { value: pace.lastIncreaseAt ? fmtShortDate(pace.lastIncreaseAt) : "–", label: "latest new review seen" },
  ];

  return (
    <div className="flex flex-col gap-5">
      {stale && (
        <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800">
          The latest reading is from {fmtDate(current.at)}, more than a day old. The nightly Business Profile sync may have failed for this client; check Data health.
        </p>
      )}

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_260px]">
        <section className="rounded-xl border border-bip-border bg-bip-card p-5">
          <div className="flex flex-wrap items-end gap-x-8 gap-y-3">
            <div>
              <p className="text-5xl font-bold leading-none tracking-tight text-bip-text">{ratingNow != null ? ratingNow.toFixed(1) : "–"}</p>
              <p className="mt-2 flex items-center gap-0.5" aria-label={ratingNow != null ? `${ratingNow} stars` : "No rating"}>
                {[1, 2, 3, 4, 5].map((n) => (
                  <Star key={n} className={`h-4 w-4 ${ratingNow != null && ratingNow >= n - 0.25 ? "fill-amber-400 text-amber-400" : "text-bip-border"}`} />
                ))}
              </p>
            </div>
            <div className="pb-1">
              <p className="text-lg font-semibold text-bip-text">{plural(current.count, "Google review")}</p>
              <p className="text-xs text-bip-muted">
                As of {fmtDate(current.at)}
                {ratingDelta != null && ratingDelta !== 0 && ` · rating ${ratingDelta > 0 ? "up" : "down"} ${Math.abs(ratingDelta).toFixed(1)} in 90 days`}
              </p>
            </div>
          </div>

          <dl className="mt-5 grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-bip-border bg-bip-border xl:grid-cols-4">
            {kpis.map((k) => (
              <div key={k.label} className="bg-bip-card px-3 py-2.5">
                <dt className="sr-only">{k.label}</dt>
                <dd className="whitespace-nowrap text-xl font-semibold text-bip-text">{k.value}</dd>
                <dd className="text-xs text-bip-muted">{k.label}</dd>
              </div>
            ))}
          </dl>

          <h3 className="mt-6 text-sm font-semibold text-bip-text">New reviews by month</h3>
          <div className="mt-3 flex h-40 items-end gap-1.5 border-b border-bip-border" role="img" aria-label="New reviews by month">
            {pace.months.map((m) => (
              <div key={m.month} className="flex h-full min-w-0 flex-1 flex-col items-center justify-end">
                <span className="text-[11px] text-bip-muted">{m.newReviews ?? ""}</span>
                {m.newReviews != null ? (
                  <div
                    className="w-full max-w-9 rounded-t"
                    style={{ height: `${(Math.max(0, m.newReviews) / top) * 85}%`, minHeight: 2, background: m.partial ? "#7aa3d8" : BRAND_NAVY }}
                    title={`${m.label}: ${m.newReviews}${m.partial ? " so far" : ""}`}
                  />
                ) : (
                  <div className="h-1 w-full max-w-9 rounded border border-dashed border-bip-border" title={`${m.label}: no data`} />
                )}
              </div>
            ))}
          </div>
          <div className="mt-1 flex gap-1.5">
            {pace.months.map((m) => (
              <span key={m.month} className="min-w-0 flex-1 text-center text-[11px] text-bip-muted">
                {m.label}
              </span>
            ))}
          </div>
          <p className="mt-3 text-xs text-bip-muted">
            Net change in Google&apos;s review count from the nightly checks, since {fmtDate(pace.historyStart!)}. A removed review lowers a month&apos;s
            figure. Months without a check near both ends are left blank rather than shown as zero. The lighter bar is the month so far.
          </p>
        </section>

        <aside className="flex flex-col items-center gap-3 rounded-xl border border-bip-border bg-bip-card p-5 text-center">
          <h3 className="text-sm font-semibold text-bip-text">Review link and QR code</h3>
          {qrSvg ? (
            <div className="w-44 rounded-lg bg-white p-1" dangerouslySetInnerHTML={{ __html: qrSvg }} />
          ) : (
            <div className="flex h-44 w-44 items-center justify-center text-xs text-bip-muted">Making QR code…</div>
          )}
          <p className="break-all text-xs text-bip-muted">{reviewLink}</p>
          <div className="flex flex-wrap justify-center gap-2">
            <button type="button" onClick={() => void copyLink()} className="inline-flex items-center gap-1.5 rounded-lg border border-bip-border px-2.5 py-1.5 text-xs font-medium text-bip-text hover:bg-bip-page">
              <Copy className="h-3.5 w-3.5" /> Copy link
            </button>
            <button type="button" onClick={() => void download("png")} className="inline-flex items-center gap-1.5 rounded-lg border border-bip-border px-2.5 py-1.5 text-xs font-medium text-bip-text hover:bg-bip-page">
              <Download className="h-3.5 w-3.5" /> PNG
            </button>
            <button type="button" disabled={!qrSvg} onClick={() => void download("svg")} className="inline-flex items-center gap-1.5 rounded-lg border border-bip-border px-2.5 py-1.5 text-xs font-medium text-bip-text hover:bg-bip-page disabled:opacity-50">
              <Download className="h-3.5 w-3.5" /> SVG for print
            </button>
          </div>
          {copied && <p className="text-xs text-bip-muted" role="status">{copied}</p>}
          <p className="text-xs text-bip-muted">Opens Google&apos;s review form for this listing. Test it on a phone before printing.</p>
        </aside>
      </div>
    </div>
  );
}
