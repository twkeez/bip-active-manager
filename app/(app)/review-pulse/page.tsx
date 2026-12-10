import Link from "next/link";
import { redirect } from "next/navigation";
import { getProfile } from "@/lib/auth/profile";
import { createClient } from "@/lib/supabase/server";
import { loadPulseAlerts, loadPulseClients, type PulseClient } from "@/lib/reviews/load";
import { AlertList } from "@/components/review-pulse/alert-list";
import { PulseFrame, fmtShort, signed } from "@/components/review-pulse/pulse-chrome";
import s from "@/components/review-pulse/review-pulse.module.css";

export const dynamic = "force-dynamic";

/**
 * Review Pulse: every reputation (ORM) client's Google rating, review count and
 * review pace on one page, from the nightly Business Profile readings. Each row
 * opens that practice's own Review Pulse. Admins only for now.
 */

function flagFor(c: PulseClient): string | null {
  if (!c.placeId) return "No Google Place ID";
  if (!c.pace.current) return "No checks yet";
  if ((c.pace.ageHours ?? 0) > 36) return "Nightly check failing";
  if ((c.pace.quietDays ?? 0) > 30) return "No new review in 30+ days";
  return null;
}

export default async function ReviewPulsePage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");
  const profile = await getProfile(supabase);
  if (profile?.role !== "admin") redirect("/");

  let clients: PulseClient[];
  try {
    clients = await loadPulseClients(supabase);
  } catch (error) {
    return (
      <PulseFrame>
        <section className={s.band}>
          <div className={s.in}>
            <p className={s.warn}>Review Pulse could not load: {error instanceof Error ? error.message : "unknown error"}. Nothing is shown rather than a partial list.</p>
          </div>
        </section>
      </PulseFrame>
    );
  }

  const alerts = await loadPulseAlerts(supabase, 30);
  const names = new Map(clients.map((c) => [c.id, c.name]));
  const rows = clients.map((c) => ({ c, flag: flagFor(c) }));
  rows.sort((a, b) => Number(Boolean(b.flag)) - Number(Boolean(a.flag)) || a.c.name.localeCompare(b.c.name));

  const rated = clients.filter((c) => c.pace.current?.rating != null);
  const avgRating = rated.length ? rated.reduce((sum, c) => sum + (c.pace.current!.rating as number), 0) / rated.length : null;
  const thisMonth = clients.map((c) => c.pace.months.at(-1)?.newReviews).filter((n): n is number => n != null);
  const lastMonth = clients.map((c) => c.pace.months.at(-2)?.newReviews).filter((n): n is number => n != null);
  const flagged = rows.filter((r) => r.flag).length;
  const lastMonthLabel = clients[0]?.pace.months.at(-2)?.label ?? "Last month";

  return (
    <PulseFrame>
      <section className={`${s.hero} ${s.band}`}>
        <div className={s.in}>
          <h1>Review Pulse</h1>
          <p className={s.find}>
            {clients.length} reputation clients.{" "}
            {flagged > 0 ? `${flagged} need a look, listed first.` : "None need a look right now."}
          </p>
          <div className={s.summary}>
            <div>
              <b>{avgRating != null ? avgRating.toFixed(2) : "–"}</b>
              <span>average rating</span>
            </div>
            <div>
              <b>{thisMonth.reduce((a, b) => a + b, 0)}</b>
              <span>new reviews so far this month</span>
            </div>
            <div>
              <b>{lastMonth.reduce((a, b) => a + b, 0)}</b>
              <span>
                new reviews in {lastMonthLabel}
                {lastMonth.length < clients.length ? ` (${lastMonth.length} of ${clients.length} practices with full data)` : ""}
              </span>
            </div>
            <div>
              <b>{flagged}</b>
              <span>need a look</span>
            </div>
          </div>
        </div>
      </section>

      <section className={s.band}>
        <div className={s.in}>
          <h2 className={s.sec}>Alerts, last 30 days</h2>
          <p className={s.lede}>New one- and two-star Google reviews and rating drops, found each morning after the nightly check and emailed with a suggested reply.</p>
          {!alerts.ok ? (
            <p className={s.warn}>Alerts could not load: {alerts.error}</p>
          ) : alerts.alerts.length === 0 ? (
            <p className={s.soon}>No bad reviews or rating drops in the last 30 days.</p>
          ) : (
            <AlertList alerts={alerts.alerts} names={names} />
          )}
        </div>
      </section>

      <section className={s.band}>
        <div className={s.in}>
          <h2 className={s.sec}>Every reputation client</h2>
          <p className={s.lede}>Open a practice for its review pace, rating math and QR code. Figures are net changes in Google&apos;s review count.</p>
          {clients.length === 0 ? (
            <p className={s.soon}>No reputation (ORM) clients are set up yet.</p>
          ) : (
            <div className={s.scroll}>
              <table className={s.table}>
                <thead>
                  <tr>
                    <th>Practice</th>
                    <th>Rating</th>
                    <th>Reviews</th>
                    <th>This month</th>
                    <th>{lastMonthLabel}</th>
                    <th className={s.hideS}>Last 90 days</th>
                    <th className={s.hideS}>Latest new review</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {rows.map(({ c, flag }) => {
                    const cur = c.pace.current;
                    const tm = c.pace.months.at(-1)?.newReviews;
                    const lm = c.pace.months.at(-2)?.newReviews;
                    return (
                      <tr key={c.id}>
                        <td>
                          <Link href={`/review-pulse/${c.id}`}>{c.name}</Link>
                          {c.strategist && <small>{c.strategist}</small>}
                        </td>
                        <td>{cur?.rating != null ? cur.rating.toFixed(1) : "–"}</td>
                        <td>{cur ? cur.count.toLocaleString() : "–"}</td>
                        <td>{tm != null ? signed(tm) : "–"}</td>
                        <td>{lm != null ? signed(lm) : "–"}</td>
                        <td className={s.hideS}>{c.pace.last90 ? signed(c.pace.last90.newReviews) : "–"}</td>
                        <td className={s.hideS}>{c.pace.lastIncreaseAt ? fmtShort(c.pace.lastIncreaseAt) : "–"}</td>
                        <td>{flag && <span className={s.flag}>{flag}</span>}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </section>
    </PulseFrame>
  );
}
