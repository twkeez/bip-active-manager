import type {
  ClientSnapshot,
  SnapshotMetric,
} from "@/lib/client-snapshot/load";
import s from "@/components/client-snapshot/snapshot.module.css";

// What a client sees. Nothing internal belongs here: no links into BIP
// Control, no staff-only notes. The internal preview wraps this with its own
// banner; the client portal renders it alone.
//
// Styled like Review Pulse (the approved mock-up of Dec 10, 2026): the Beyond
// Indigo Pets mark, the blue-to-magenta rule, a navy band with the practice's
// name, navy section headings, soft number tiles. Always light (see the CSS).

/** Beyond Indigo's helpdesk, linked from every snapshot and email. */
export const HELPDESK_URL = "https://help.beyondindigo.com";

function formatValue(metric: SnapshotMetric, value: number): string {
  switch (metric.format) {
    case "money":
      return value.toLocaleString("en-US", {
        style: "currency",
        currency: "USD",
        maximumFractionDigits: value >= 100 ? 0 : 2,
      });
    case "percent":
      return `${(value * 100).toFixed(1)}%`;
    case "rating":
      return value.toFixed(1);
    default:
      return Math.round(value).toLocaleString("en-US");
  }
}

function Change({
  metric,
  sectionHasNoHistory,
  comparedWith,
}: {
  metric: SnapshotMetric;
  sectionHasNoHistory: boolean;
  /** "October 2026"; snapshots published before Dec 2026 compared "the 30 days before". */
  comparedWith: string;
}) {
  if (metric.format === "rating") return <p className={s.change}>out of 5 ★</p>;
  if (metric.previous == null) {
    // Said once under the section heading when no tile has a comparison.
    return sectionHasNoHistory ? null : (
      <p className={s.change}>No earlier period yet</p>
    );
  }
  if (metric.previous === 0) return <p className={s.change}>Previously 0</p>;
  const change = (metric.value - metric.previous) / metric.previous;
  const flat = Math.abs(change) < 0.005;
  const good = metric.lowerIsBetter ? change < 0 : change > 0;
  return (
    <p className={s.change}>
      <span className={flat ? s.flat : good ? s.up : s.down}>
        {flat
          ? "About the same"
          : `${change > 0 ? "▲" : "▼"} ${Math.abs(change * 100).toFixed(0)}%`}
      </span>{" "}
      vs. {comparedWith} ({formatValue(metric, metric.previous)})
    </p>
  );
}

function fmtDate(iso: string): string {
  return new Date(iso).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    timeZone: "America/New_York",
  });
}

function SectionHeading({ title, right }: { title: string; right?: string }) {
  return (
    <div className={s.secHead}>
      <h2 className={s.sec}>{title}</h2>
      {right && <p className={s.secPeriod}>{right}</p>}
    </div>
  );
}

/** Ads first: calls and leads are the clearest "here is what you got". */
const SECTION_ORDER = ["ads", "website", "search", "social", "listing"];

export default function SnapshotView({
  snapshot,
}: {
  snapshot: ClientSnapshot;
}) {
  const sections = [...snapshot.sections].sort(
    (a, b) => SECTION_ORDER.indexOf(a.key) - SECTION_ORDER.indexOf(b.key),
  );
  const updated = new Date(snapshot.generatedAt).toLocaleDateString("en-US", {
    month: "long",
    day: "numeric",
    year: "numeric",
    timeZone: "America/New_York",
  });
  const period = snapshot.period;
  const comparedWith = period ? period.comparisonTitle : "the 30 days before";
  const workTitle = period
    ? `What we did for you in ${period.kind === "quarter" ? period.title.replace(/ \(.*\)$/, "") : period.title}`
    : "What we did for you this month";
  return (
    <article className={s.snap}>
      <header className={`${s.band} ${s.headerBand}`}>
        <div className={`${s.in} ${s.mark}`}>
          Beyond Indigo <b>Pets</b>
          <small>(877) 244-9322 &nbsp; www.BeyondIndigoPets.com</small>
        </div>
      </header>
      <div className={s.rule} />
      <section className={`${s.band} ${s.hero}`}>
        <div className={s.in}>
          <p className={s.kicker}>
            Your {period?.kind === "quarter" ? "Quarterly" : "Monthly"}{" "}
            Marketing Snapshot
          </p>
          <h1>{snapshot.clientName}</h1>
          <p className={s.when}>
            {period ? period.title : `Updated ${updated}`}
          </p>
        </div>
      </section>

      {snapshot.work.length > 0 && (
        <section className={`${s.band} ${s.section}`}>
          <div className={s.in}>
            <SectionHeading title={workTitle} />
            <ul className={s.work}>
              {snapshot.work.map((item, index) => (
                <li key={`${item.date}-${index}`}>
                  <p className={s.workMeta}>
                    {fmtDate(item.date)} · {item.author} · {item.thread}
                  </p>
                  <p className={s.workText}>{item.excerpt}</p>
                  {item.url && (
                    <a
                      href={item.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className={s.workLink}
                    >
                      Read the full update in Basecamp →
                    </a>
                  )}
                </li>
              ))}
            </ul>
          </div>
        </section>
      )}

      {sections.map((section) => {
        const noHistory =
          section.metrics.every(
            (metric) => metric.previous == null || metric.format === "rating",
          ) && section.metrics.some((metric) => metric.format !== "rating");
        return (
          <section key={section.key} className={`${s.band} ${s.section}`}>
            <div className={s.in}>
              <SectionHeading title={section.title} right={section.period} />
              {noHistory && (
                <p className={s.lede}>
                  {period
                    ? `No ${period.comparisonTitle} numbers to compare with.`
                    : "Comparisons with the month before start next month."}
                </p>
              )}
              <div className={s.tiles}>
                {section.metrics.map((metric) => (
                  <div key={metric.label} className={s.tile}>
                    <p className={s.tileLabel}>{metric.label}</p>
                    <p className={s.tileValue}>
                      {formatValue(metric, metric.value)}
                    </p>
                    <Change
                      metric={metric}
                      sectionHasNoHistory={noHistory}
                      comparedWith={comparedWith}
                    />
                  </div>
                ))}
              </div>
              {section.details && (
                <ul className={s.details}>
                  {section.details.map((detail) => (
                    <li key={detail.label}>
                      <span>{detail.label}</span>
                      <span>{detail.value}</span>
                    </li>
                  ))}
                </ul>
              )}
              {section.footnote && <p className={s.foot}>{section.footnote}</p>}
            </div>
          </section>
        );
      })}

      <div className={s.rule} />
      <footer className={`${s.band} ${s.footer}`}>
        <div className={s.in}>
          <p>
            Questions about anything here? Reply in Basecamp or call your Beyond
            Indigo team.
          </p>
          <a
            href={HELPDESK_URL}
            target="_blank"
            rel="noopener noreferrer"
            className={s.help}
          >
            Need help? Visit our Help Center →
          </a>
          <p className={s.small}>
            Answers, how-tos and support requests, any time.
          </p>
          <p className={s.tagline}>
            Beyond Indigo Pets · Marketing for veterinary practices
          </p>
        </div>
      </footer>
    </article>
  );
}
