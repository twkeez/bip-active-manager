import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import QRCode from "qrcode";
import { getProfile } from "@/lib/auth/profile";
import { createClient } from "@/lib/supabase/server";
import { loadPulseAlerts, loadPulseClients } from "@/lib/reviews/load";
import { AlertList } from "@/components/review-pulse/alert-list";
import { ratingMath, type MonthPace } from "@/lib/reviews/pace";
import { PulseFrame, fmtDate, fmtShort, signed, starsText } from "@/components/review-pulse/pulse-chrome";
import { CheckCompetitors, ClientPicker, QrActions, RefreshThemes } from "@/components/review-pulse/pulse-controls";
import { loadThemes, type Theme } from "@/lib/reviews/themes";
import { loadCompetitorCheck, rankNearby } from "@/lib/reviews/competitors";
import s from "@/components/review-pulse/review-pulse.module.css";

export const dynamic = "force-dynamic";

/**
 * One practice's Review Pulse, in the approved mock-up's design: rating,
 * review pace, what moves the rating, and the review link with its QR code.
 * Built from the nightly Business Profile readings; calls no outside API.
 */

const ordinal = (n: number) => `${n}${n % 100 >= 11 && n % 100 <= 13 ? "th" : (["th", "st", "nd", "rd"][n % 10] ?? "th")}`;

const monthName = (m: MonthPace) =>
  new Date(`${m.month}-15T12:00:00Z`).toLocaleDateString("en-US", { month: "long", timeZone: "UTC" });

export default async function ReviewPulseClientPage({ params }: { params: Promise<{ clientId: string }> }) {
  const clientId = Number((await params).clientId);
  if (!Number.isInteger(clientId) || clientId <= 0) notFound();

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");
  const profile = await getProfile(supabase);
  if (profile?.role !== "admin") redirect("/");

  const clients = await loadPulseClients(supabase);
  const c = clients.find((x) => x.id === clientId);
  if (!c) notFound();

  const { pace } = c;
  const alerts = await loadPulseAlerts(supabase, 90, c.id);
  const comp = await loadCompetitorCheck(supabase, c.id);
  const themes = await loadThemes(supabase, c.id);
  const shown = themes.ok ? themes.lastGood : null;
  const latestFailed = themes.ok && themes.latest && !themes.latest.themes ? themes.latest : null;
  const ranked = comp.ok && comp.check && comp.check.listings.length > 0 ? rankNearby({ name: c.name, rating: c.pace.current?.rating ?? null, reviewCount: c.pace.current?.count ?? null }, comp.check.listings) : null;
  const cur = pace.current;
  const picker = (
    <div className={s.top}>
      <Link href="/review-pulse" className={s.pill}>
        All practices
      </Link>
      <ClientPicker clients={clients.map(({ id, name }) => ({ id, name }))} currentId={c.id} />
    </div>
  );

  const qrSvg = c.reviewLink
    ? await QRCode.toString(c.reviewLink, { type: "svg", margin: 1, errorCorrectionLevel: "M", color: { dark: "#264F91", light: "#ffffff" } })
    : null;

  const full = pace.months.filter((m) => !m.partial && m.newReviews != null);
  const avg = full.length ? full.reduce((sum, m) => sum + (m.newReviews as number), 0) / full.length : null;
  const lastFull = pace.months.at(-2);
  const thisMonth = pace.months.at(-1);
  const stale = pace.ageHours != null && pace.ageHours > 36;
  const quietSince = pace.lastIncreaseAt ?? pace.historyStart;
  const quiet = quietSince != null && (pace.quietDays ?? 0) > 30;

  let finding: string;
  if (!cur) finding = "No nightly checks yet. Figures appear after the next nightly Business Profile sync.";
  else if (quiet) finding = `No new Google reviews since ${fmtDate(quietSince!)}. Time to restart the ask at checkout.`;
  else if (lastFull?.newReviews != null && avg != null && full.length >= 2) {
    const n = lastFull.newReviews;
    const cmp = n > avg * 1.15 ? "above" : n < avg * 0.85 ? "below" : "in line with";
    finding = `${n} new review${n === 1 ? "" : "s"} in ${monthName(lastFull)}, ${cmp} the monthly average of ${avg.toFixed(1)}.`;
  } else if (lastFull?.newReviews != null) {
    finding = `${lastFull.newReviews} new review${lastFull.newReviews === 1 ? "" : "s"} in ${monthName(lastFull)}. The monthly average appears after two full months of checks.`;
  } else finding = `${cur.count.toLocaleString()} Google reviews. Review pace appears once a full month of nightly checks is in.`;

  const kpis = [
    { v: pace.last90 ? signed(pace.last90.newReviews) : "–", l: pace.last90 ? "new reviews, last 90 days" : "last 90 days: not enough checks yet" },
    { v: thisMonth?.newReviews != null ? signed(thisMonth.newReviews) : "–", l: "so far this month" },
    { v: avg != null ? avg.toFixed(1) : "–", l: avg != null ? `a month on average, ${full.length} full month${full.length === 1 ? "" : "s"}` : "monthly average: needs a full month" },
    { v: pace.lastIncreaseAt ? fmtShort(pace.lastIncreaseAt) : "–", l: "latest new review seen" },
  ];

  const counted = pace.months.filter((m) => m.newReviews != null);
  const top = Math.max(1, avg ?? 0, ...counted.map((m) => m.newReviews as number)) * 1.15;
  const math = cur?.rating != null ? ratingMath(cur.rating, cur.count) : null;
  // A climb that needs more new reviews than the listing has now is not a useful goal.
  const canClimb = math?.nextTarget != null && math.fiveStarsNeeded != null && cur != null && math.fiveStarsNeeded <= cur.count;
  const location = [c.city, c.state].filter(Boolean).join(", ");

  return (
    <PulseFrame right={picker}>
      <section className={`${s.hero} ${s.band}`}>
        <div className={`${s.in} ${s.hgrid}`}>
          <div>
            {stale && cur && (
              <p className={s.warn}>The latest check is from {fmtDate(cur.at)}. The nightly Business Profile sync may be failing for this practice; see Data health.</p>
            )}
            <h1>{c.name}</h1>
            <p className={s.loc}>
              {location || "Location not set"}
              {c.strategist ? ` · Strategist: ${c.strategist}` : ""}
            </p>
            <p className={s.find}>{finding}</p>
            {cur && (
              <div className={s.big}>
                <div className={s.score}>{cur.rating != null ? cur.rating.toFixed(1) : "–"}</div>
                <div>
                  <div className={s.stars} aria-label={cur.rating != null ? `${cur.rating} stars` : undefined}>
                    {starsText(cur.rating)}
                  </div>
                  <div>
                    {cur.count.toLocaleString()} Google reviews · as of {fmtShort(cur.at)}
                  </div>
                </div>
              </div>
            )}
            <div className={s.kpis}>
              {kpis.map((k) => (
                <div key={k.l}>
                  <b>{k.v}</b>
                  <span>{k.l}</span>
                </div>
              ))}
            </div>
          </div>
          <aside className={s.qr}>
            <h2>Scan to leave a Google review</h2>
            {c.reviewLink && qrSvg ? (
              <>
                <div className={s.qrbox} dangerouslySetInnerHTML={{ __html: qrSvg }} />
                <div className={s.url}>{c.reviewLink}</div>
                <QrActions link={c.reviewLink} svg={qrSvg} name={c.name} />
                <div className={s.printLinks}>
                  <Link href={`/review-pulse-print/${c.id}?layout=cards`}>Print review cards</Link>
                  <Link href={`/review-pulse-print/${c.id}?layout=tent`}>Print a table tent</Link>
                </div>
                <small>Ready-to-print cards and table tents with the practice&apos;s name. Test the code on a phone first.</small>
              </>
            ) : (
              <p className={s.noQr}>No Google Place ID on this client, so there&apos;s no review link yet. Add it on the client&apos;s Connections tab.</p>
            )}
          </aside>
        </div>
      </section>

      <section className={s.band}>
        <div className={`${s.in} ${s.two}`}>
          <div>
            <h2 className={s.sec}>{avg != null ? `About ${avg.toFixed(1)} new reviews a month` : "New reviews by month"}</h2>
            <p className={s.lede}>
              New Google reviews each month. Google weighs recent reviews more heavily, so a steady pace matters as much as the total.
            </p>
            <div className={s.chart} role="img" aria-label="New reviews by month">
              {pace.months.map((m) => (
                <div key={m.month} className={`${s.col} ${m.partial ? s.partial : ""}`} title={m.newReviews == null ? `${m.label}: no data` : `${m.label}: ${m.newReviews}${m.partial ? " so far" : ""}`}>
                  {m.newReviews != null ? (
                    <>
                      <em>{m.newReviews}</em>
                      <i style={{ height: `${(Math.max(0, m.newReviews) / top) * 100}%`, minHeight: 2 }} />
                    </>
                  ) : (
                    <span className={s.gap} />
                  )}
                </div>
              ))}
              {avg != null && (
                <div className={s.avgLine} style={{ bottom: `${(avg / top) * 100}%` }}>
                  <span>Monthly average {avg.toFixed(1)}</span>
                </div>
              )}
            </div>
            <div className={s.mlab}>
              {pace.months.map((m) => (
                <span key={m.month}>{m.label}</span>
              ))}
            </div>
            <p className={s.foot}>
              Net change in Google&apos;s review count from nightly checks{pace.historyStart ? ` since ${fmtDate(pace.historyStart)}` : ""}; a removed
              review lowers a month&apos;s figure. Months without a check near both ends are left blank, not shown as zero. The lighter bar is the
              month so far.
            </p>
          </div>
          <div className={s.note}>
            <h3>What moves the rating</h3>
            {math ? (
              <>
                {canClimb ? (
                  <p>
                    About <span className={s.figure}>{math.fiveStarsNeeded}</span> more five-star reviews lift the shown rating to{" "}
                    {math.nextTarget!.toFixed(1)}.
                  </p>
                ) : (
                  <p>At this many reviews the rating has little room to climb, so protecting it matters most.</p>
                )}
                {math.oneStarsToDrop != null && cur?.rating != null && (
                  <p>
                    About <span className={s.figure}>{math.oneStarsToDrop}</span> one-star review{math.oneStarsToDrop === 1 ? "" : "s"} would drop the
                    shown rating to {(cur.rating - 0.1).toFixed(1)}.
                  </p>
                )}
                {canClimb && avg != null && avg > 0 && (
                  <p>At {avg.toFixed(1)} reviews a month, that is roughly {Math.max(1, Math.ceil(math.fiveStarsNeeded! / avg))} month{Math.ceil(math.fiveStarsNeeded! / avg) > 1 ? "s" : ""} of only five-star reviews.</p>
                )}
              </>
            ) : (
              <p>Appears once Google returns a rating for this listing.</p>
            )}
          </div>
        </div>
      </section>

      <section className={s.band}>
        <div className={s.in}>
          <h2 className={s.sec}>
            {ranked && ranked.reviewsPlace != null
              ? `${ordinal(ranked.reviewsPlace)} for reviews among ${ranked.of} nearby vets`
              : "Nearby vets on Google Maps"}
          </h2>
          {!comp.ok ? (
            <p className={s.warn}>Competitors could not load: {comp.error}</p>
          ) : !c.placeId ? (
            <p className={s.soon}>Needs a Google Place ID to search nearby.</p>
          ) : !comp.check ? (
            <>
              <p className={s.soon}>Not checked yet. The monthly check runs on the 2nd; or check now (about 0.2¢).</p>
              <CheckCompetitors clientId={c.id} label="Check nearby vets now" />
            </>
          ) : !ranked ? (
            <>
              <p className={s.warn}>The last check ({fmtShort(comp.check.checkedAt)}) failed: {comp.check.error ?? "no vets found"}.</p>
              <CheckCompetitors clientId={c.id} />
            </>
          ) : (
            <>
              <p className={s.lede}>
                {`The vets Google Maps shows near ${c.name} for “veterinarian”`}
                {ranked.ratingPlace != null && <>; on rating it places {ordinal(ranked.ratingPlace)} of {ranked.of}</>}
                {ranked.avgReviews != null && <>. Nearby vets average {Math.round(ranked.avgReviews)} reviews</>}
                {ranked.avgRating != null && <> and a {ranked.avgRating.toFixed(1)} rating</>}.
              </p>
              <div className={s.scroll}>
                <table className={s.table}>
                  <thead>
                    <tr>
                      <th>Practice</th>
                      <th>Rating</th>
                      <th>Reviews</th>
                      <th>Miles away</th>
                    </tr>
                  </thead>
                  <tbody>
                    {ranked.rows.map((r, i) => (
                      <tr key={`${r.name}-${i}`} className={r.isYou ? s.you : undefined}>
                        <td>
                          {r.name}
                          {r.isYou && <span className={s.youTag}>this practice</span>}
                        </td>
                        <td>{r.rating != null ? r.rating.toFixed(1) : "–"}</td>
                        <td>{r.reviewCount != null ? r.reviewCount.toLocaleString("en-US") : "–"}</td>
                        <td>{r.isYou ? "" : r.miles != null ? r.miles.toFixed(1) : "–"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className={s.compMeta}>
                <span>
                  Checked {fmtShort(comp.check.checkedAt)}
                  {comp.check.yourPosition != null ? `; ${c.name} was #${comp.check.yourPosition} in Google's list for that search` : "; this practice wasn't in the first 20 results for that search"}. Up to 8 nearby vets are shown; this practice&apos;s figures are from tonight&apos;s check.
                </span>
                <CheckCompetitors clientId={c.id} />
              </div>
            </>
          )}
        </div>
      </section>

      <section className={s.band}>
        <div className={s.in}>
          <h2 className={s.sec}>What reviewers say</h2>
          {!themes.ok ? (
            <p className={s.warn}>Review themes could not load: {themes.error}</p>
          ) : !c.placeId ? (
            <p className={s.soon}>Needs a Google Place ID to read reviews.</p>
          ) : !shown ? (
            <>
              <p className={s.soon}>
                {latestFailed ? `Not summarised: ${latestFailed.error}` : "Not summarised yet. It runs on the 3rd of each month, or now (about 7¢, a minute or two)."}
              </p>
              <RefreshThemes clientId={c.id} label="Summarise reviews now" />
            </>
          ) : (
            <>
              <p className={s.lede}>{shown.themes!.summary}</p>
              <div className={s.themeCols}>
                <ThemeList title="What they praise" items={shown.themes!.praised} empty="No clear themes." />
                <ThemeList title="Concerns raised" items={shown.themes!.concerns} empty="No recurring concerns." />
              </div>
              {shown.themes!.actions.length > 0 && (
                <div className={s.note}>
                  <h3>Worth acting on</h3>
                  <ul className={s.actions}>
                    {shown.themes!.actions.map((a) => (
                      <li key={a}>{a}</li>
                    ))}
                  </ul>
                </div>
              )}
              <div className={s.compMeta}>
                <span>
                  {`From ${shown.reviewsUsed} reviews with text${shown.reviewsFrom ? `, ${fmtShort(shown.reviewsFrom)} to ${fmtShort(shown.reviewsTo ?? shown.reviewsFrom)}` : ""} (the last 12 months, up to 150). Summarised by Claude on ${fmtShort(shown.createdAt)}; quotes are word for word, counts are approximate.`}
                  {latestFailed && ` The latest refresh (${fmtShort(latestFailed.createdAt)}) failed: ${latestFailed.error}`}
                </span>
                <RefreshThemes clientId={c.id} />
              </div>
            </>
          )}
        </div>
      </section>

      <section className={s.band}>
        <div className={s.in}>
          <h2 className={s.sec}>Alerts, last 90 days</h2>
          {!alerts.ok ? (
            <p className={s.warn}>Alerts could not load: {alerts.error}</p>
          ) : alerts.alerts.length === 0 ? (
            <p className={s.soon}>No new one- or two-star reviews or rating drops in the last 90 days.</p>
          ) : (
            <AlertList alerts={alerts.alerts} />
          )}
        </div>
      </section>
    </PulseFrame>
  );
}

function ThemeList({ title, items, empty }: { title: string; items: Theme[]; empty: string }) {
  return (
    <div>
      <h3 className={s.themeHead}>{title}</h3>
      {items.length === 0 ? (
        <p className={s.soon}>{empty}</p>
      ) : (
        <ul className={s.themes}>
          {items.map((t) => (
            <li key={t.label}>
              <b>{t.label}</b>
              {t.mentions != null && t.mentions > 0 && <span className={s.mentions}>{`about ${t.mentions} review${t.mentions === 1 ? "" : "s"}`}</span>}
              {t.detail && <p>{t.detail}</p>}
              {t.quote && <q>{t.quote}</q>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
