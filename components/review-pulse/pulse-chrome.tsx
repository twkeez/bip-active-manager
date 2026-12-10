import type { ReactNode } from "react";
import s from "@/components/review-pulse/review-pulse.module.css";

/** Beyond Indigo Pets header, the brand rule, and the footer around a Review Pulse page. */
export function PulseFrame({ right, children }: { right?: ReactNode; children: ReactNode }) {
  return (
    <div className={s.rp}>
      <header className={`${s.band} ${s.headerBand}`}>
        <div className={`${s.in} ${s.top}`}>
          <div className={s.mark}>
            Beyond Indigo <b>Pets</b>
            <span className={s.tool}>Review Pulse</span>
            <small>(877) 244-9322 &nbsp; www.BeyondIndigoPets.com</small>
          </div>
          {right}
        </div>
      </header>
      <div className={s.rule} />
      {children}
      <footer className={`${s.band} ${s.footer}`}>
        <div className={s.in}>
          Prepared by Beyond Indigo Pets. Ratings and review counts come from Google, checked nightly for reputation (ORM) clients.
        </div>
      </footer>
    </div>
  );
}

export function starsText(rating: number | null): string {
  if (rating == null) return "";
  const full = Math.round(rating);
  return "★".repeat(full) + "☆".repeat(5 - full);
}

export const fmtDate = (iso: string) =>
  new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "America/Chicago" });
export const fmtShort = (iso: string) =>
  new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "America/Chicago" });
export const signed = (n: number) => `${n > 0 ? "+" : ""}${n}`;
