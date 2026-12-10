import Link from "next/link";
import type { PulseAlert } from "@/lib/reviews/load";
import { CopyReply } from "@/components/review-pulse/pulse-controls";
import { fmtShort, starsText } from "@/components/review-pulse/pulse-chrome";
import s from "@/components/review-pulse/review-pulse.module.css";

/**
 * Review Pulse alerts: bad reviews and rating drops, with the suggested reply
 * and whether the email went out. `names` adds the practice to each row (the
 * all-practices page); leave it out on one practice's page.
 */
export function AlertList({ alerts, names }: { alerts: PulseAlert[]; names?: Map<number, string> }) {
  return (
    <ul className={s.alerts}>
      {alerts.map((a) => (
        <li key={a.id} className={s.alert}>
          <div className={s.alertHead}>
            <span className={s.alertBadge}>
              {a.kind === "bad_review" ? `${a.rating ?? "?"}-star review` : `Rating ${a.ratingBefore?.toFixed(1)} → ${a.ratingAfter?.toFixed(1)}`}
            </span>
            {names && (
              <Link href={`/review-pulse/${a.clientId}`} className={s.alertPractice}>
                {names.get(a.clientId) ?? `Client ${a.clientId}`}
              </Link>
            )}
            <span className={s.alertMeta}>
              {a.kind === "bad_review" && a.rating != null && <span className={s.alertStars}>{starsText(a.rating)} </span>}
              {a.reviewer ? `${a.reviewer} · ` : ""}
              {fmtShort(a.reviewedAt ?? a.createdAt)}
              {" · "}
              {a.emailedAt ? "emailed" : a.emailError ? "email failed, retrying" : "email pending"}
            </span>
          </div>
          {a.kind === "bad_review" && (
            <p className={s.alertText}>{a.reviewText?.trim() ? a.reviewText : "Rating only, no text."}</p>
          )}
          {a.kind === "rating_drop" && <p className={s.alertText}>The shown Google rating dropped. Check the newest reviews for anything that needs a reply.</p>}
          {a.suggestedReply && (
            <details className={s.reply}>
              <summary>Suggested reply</summary>
              <p>{a.suggestedReply}</p>
              <CopyReply text={a.suggestedReply} />
            </details>
          )}
        </li>
      ))}
    </ul>
  );
}
