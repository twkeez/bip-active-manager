"use client";

import LowContactToggle from "@/components/clients/low-contact-toggle";
import { ACCOUNT_STATUS_LABEL, accountStatusOf } from "@/lib/clients/account-status";
import type { SeoAuditDue } from "@/lib/site-audit/seo-audit-schedule";
import ClientPracticeProfile from "@/components/dashboard/client-practice-profile";
import { WEBSITE_STAGES, WEBSITE_STAGE_LABEL, websiteStageOf, type WebsiteStage } from "@/lib/clients/practice-profile";
import Link from "next/link";
import { useRouter } from "next/navigation";
import ClientLocationEditor from "@/components/dashboard/client-location-editor";
import { useEffect, useState } from "react";
import {
  ArrowLeft,
  ArrowUpRight,
  BarChart3,
  GraduationCap,
  Loader2,
  Star,
  X,
} from "lucide-react";
import { isReputationClient } from "@/lib/gbp/reputation-only";
import { getClientLifecycleStatus } from "@/lib/clients/client-status";
import {
  CLIENT_LIST_PATH,
  readStoredClientListHref,
} from "@/lib/clients/client-list-view-state";
import { norm } from "@/lib/clients/service-active";
import { searchConsoleNote, searchConsoleNotConnected } from "@/lib/seo/search-console-access";
import { clientPlanSummary } from "@/lib/services/client-plan";
import SheetFixForm from "@/components/clients/sheet-fix-form";
import ClientExpectationsNote from "@/components/dashboard/client-expectations-note";
import type { ClientWorkspaceInitialData } from "@/lib/dashboard/client-workspace-types";
import type { ClientBackground } from "@/lib/dashboard/load-client-background";

// Literal tokens from the Client Overview handoff — same system as the Clients
// list redesign, written as hex rather than theme variables so the two
// redesigned screens stay pixel-identical while the rest of the app moves over.
const T = {
  bg: "#F5F4EF",
  card: "#FFFFFF",
  ink: "#191813",
  secondary: "#6E6A5E",
  muted: "#8A8678",
  faint: "#A5A091",
  border: "#E6E3DA",
  hairline: "#F5F3EC",
  divider: "#C9C4B5",
  primary: "#2B3FE4",
  dark: "#17160F",
  darkHover: "#292719",
  onDark: "#F5F4EF",
  onDarkMuted: "#A9A69B",
  blue: "#2B3FE4",
  blueTint: "#E8EAFD",
  green: "#1F7A4D",
  greenTint: "#E4F2E9",
  amber: "#B7791F",
  amberTint: "#FFF3DC",
  track: "#EFEDE6",
  // Brand magenta, matching the Services section elsewhere in the app.
  pink: "#CE2084",
  pinkTint: "#FCEBF4",
};

const MONO = 'ui-monospace, "SF Mono", Menlo, monospace';

const STATUS_PILL = {
  active: { label: "Active", bg: T.greenTint, fg: T.green },
  onboarding: { label: "Onboarding", bg: T.blueTint, fg: T.blue },
  launch: { label: "Pending launch", bg: T.amberTint, fg: T.amber },
} as const;

const SERVICE_ORDER = [
  { key: "seo", label: "SEO" },
  { key: "ppc", label: "PPC" },
  { key: "smm", label: "SMM" },
  { key: "orm", label: "ORM" },
  { key: "blog", label: "BLOG" },
] as const;

function daysBetween(iso: string | null | undefined): number | null {
  if (!iso) return null;
  const t = new Date(iso).getTime();
  if (Number.isNaN(t)) return null;
  return Math.floor((Date.now() - t) / 86_400_000);
}

function agoLabel(iso: string | null | undefined): string | null {
  const days = daysBetween(iso);
  if (days === null) return null;
  if (days <= 0) {
    const hours = Math.floor((Date.now() - new Date(iso!).getTime()) / 3_600_000);
    return hours <= 1 ? "just now" : `${hours}h ago`;
  }
  return days === 1 ? "1d ago" : `${days}d ago`;
}

function shortDate(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

function Dot({ color }: { color: string }) {
  return (
    <span
      style={{ background: color }}
      className="inline-block h-2 w-2 shrink-0 rounded-full"
    />
  );
}

function SectionLabel({ children }: { children: React.ReactNode }) {
  return (
    <p
      style={{ color: T.muted, letterSpacing: "0.09em" }}
      className="text-[10.5px] font-bold uppercase"
    >
      {children}
    </p>
  );
}

/** White, inert pulse card. Anything clickable is dark or carries a blue link. */
function Widget({
  label,
  children,
  onClick,
}: {
  label: string;
  children: React.ReactNode;
  onClick?: () => void;
}) {
  const clickable = Boolean(onClick);
  return (
    <div
      role={clickable ? "button" : undefined}
      tabIndex={clickable ? 0 : undefined}
      onClick={onClick}
      onKeyDown={
        clickable
          ? (e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                onClick?.();
              }
            }
          : undefined
      }
      style={{ background: T.card, borderColor: T.border, flex: "1 1 215px" }}
      className={`rounded-2xl border px-[18px] py-4 transition-colors duration-150 ${
        clickable ? "cursor-pointer hover:!border-[#C9C4B5]" : ""
      }`}
    >
      <SectionLabel>{label}</SectionLabel>
      <div className="mt-2">{children}</div>
    </div>
  );
}


/**
 * Market and competitor research captured at onboarding. Read-only and dated —
 * nothing here refreshes, and a strategist should be able to tell at a glance
 * that they're reading a snapshot rather than today's picture.
 */

function BackgroundPanel({ background }: { background: ClientBackground }) {
  const competitors = background?.competitors ?? [];
  const competitorAds = background?.competitorAds ?? [];
  const marketSnapshot = background?.marketSnapshot ?? null;
  const searchLandscape = background?.searchLandscape ?? null;

  return (
    <>
      <div className="mt-7 flex flex-wrap items-baseline gap-x-2.5">
        <SectionLabel>Background</SectionLabel>
        {background && (
          <span style={{ color: T.faint }} className="text-[10.5px]">
            from onboarding
            {background.discoveryAt ? ` · ${shortDate(background.discoveryAt)}` : ""}
          </span>
        )}
      </div>
      <div
        style={{ background: T.card, borderColor: T.border }}
        className="mt-2.5 rounded-2xl border px-[18px] py-4"
      >
        {marketSnapshot && (
          <BackgroundBlock label="Market">{marketSnapshot}</BackgroundBlock>
        )}
        {searchLandscape && (
          <BackgroundBlock label="Search landscape">{searchLandscape}</BackgroundBlock>
        )}

        {competitors.length > 0 && (
          <BackgroundBlock label="Competitors">
            <ul className="space-y-1.5">
              {competitors.map((competitor) => (
                <li key={competitor.name || competitor.note}>
                  <span style={{ color: T.ink }} className="font-semibold">
                    {competitor.name}
                  </span>
                  {competitor.note && (
                    <span style={{ color: T.secondary }}> — {competitor.note}</span>
                  )}
                </li>
              ))}
            </ul>
          </BackgroundBlock>
        )}

        {competitorAds.length > 0 && (
          <BackgroundBlock
            label="Competitor advertising"
            meta={
              background?.competitorAdsAt
                ? `as of ${shortDate(background.competitorAdsAt)}`
                : null
            }
          >
            <div className="space-y-2.5">
              {competitorAds.map((ad) => (
                <div key={ad.name || ad.offers}>
                  <p style={{ color: T.ink }} className="font-semibold">
                    {ad.name}
                  </p>
                  {ad.offers && <CompetitorLine label="Offers">{ad.offers}</CompetitorLine>}
                  {ad.positioning && (
                    <CompetitorLine label="Positioning">{ad.positioning}</CompetitorLine>
                  )}
                  {ad.counter && (
                    <CompetitorLine label="Our counter">{ad.counter}</CompetitorLine>
                  )}
                </div>
              ))}
            </div>
          </BackgroundBlock>
        )}
      </div>
    </>
  );
}

function BackgroundBlock({
  label,
  meta,
  children,
}: {
  label: string;
  meta?: string | null;
  children: React.ReactNode;
}) {
  return (
    <div
      style={{ borderColor: T.hairline }}
      className="border-b py-3 first:pt-0 last:border-b-0 last:pb-0"
    >
      <div className="flex flex-wrap items-baseline gap-x-2">
        <p
          style={{ color: T.muted, letterSpacing: "0.09em" }}
          className="text-[10px] font-bold uppercase"
        >
          {label}
        </p>
        {meta && (
          <span style={{ color: T.faint }} className="text-[10px]">
            {meta}
          </span>
        )}
      </div>
      <div style={{ color: T.secondary }} className="mt-1.5 text-[12.5px] leading-relaxed">
        {children}
      </div>
    </div>
  );
}

function CompetitorLine({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <p className="mt-0.5">
      <span style={{ color: T.faint }}>{label}: </span>
      <span style={{ color: T.secondary }}>{children}</span>
    </p>
  );
}

function ModuleTile({
  href,
  icon: Icon,
  tint,
  stroke,
  title,
  sub,
}: {
  href: string;
  icon: React.ElementType;
  tint: string;
  stroke: string;
  title: string;
  sub: string;
}) {
  return (
    <Link
      href={href}
      style={{ background: T.dark, flex: "1 1 240px" }}
      className="group flex items-center gap-3.5 rounded-[18px] px-5 py-[22px] transition-colors duration-150 hover:!bg-[#292719]"
    >
      <span
        style={{ background: tint, color: stroke }}
        className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl"
      >
        <Icon size={19} strokeWidth={1.8} />
      </span>
      <span className="min-w-0 flex-1">
        <span
          style={{ color: T.onDark }}
          className="block text-[15.5px] font-semibold"
        >
          {title}
        </span>
        <span
          style={{ color: T.onDarkMuted }}
          className="block truncate text-[12px]"
        >
          {sub}
        </span>
      </span>
      <span
        style={{ borderColor: "rgba(255,255,255,0.22)", color: T.onDark }}
        className="flex h-[30px] w-[30px] shrink-0 items-center justify-center rounded-full border"
      >
        <ArrowUpRight size={14} strokeWidth={2} />
      </span>
    </Link>
  );
}

// ── Connections & sync drawer ────────────────────────────────────────────────

type SyncJob = {
  label: string;
  requiredField: string | null;
  lastSyncedAt: string | null;
  /** Why it can't sync (e.g. Search Console not connected), shown instead of "synced …". */
  note?: string | null;
};

function IdRow({ label, value }: { label: string; value: string | null }) {
  return (
    <div
      style={{ borderColor: T.hairline }}
      className="flex items-center justify-between gap-4 border-b py-[7.5px] last:border-b-0"
    >
      <span style={{ color: T.secondary }} className="shrink-0 text-[12.5px]">
        {label}
      </span>
      <span
        style={{ color: value ? T.ink : T.faint, fontFamily: MONO }}
        className="min-w-0 truncate text-right text-[11.5px]"
        title={value ?? undefined}
      >
        {value || "—"}
      </span>
    </div>
  );
}

function DrawerSectionLabel({ children }: { children: React.ReactNode }) {
  return (
    <p
      style={{ color: T.faint, letterSpacing: "0.09em" }}
      className="mb-1 mt-5 text-[10.5px] font-bold uppercase"
    >
      {children}
    </p>
  );
}

function ConnectionsDrawer({
  data,
  jobs,
  onClose,
}: {
  data: ClientWorkspaceInitialData;
  jobs: SyncJob[];
  onClose: () => void;
}) {
  const { client } = data;
  useEffect(() => {
    function onEsc(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
    }
    window.addEventListener("keydown", onEsc);
    return () => window.removeEventListener("keydown", onEsc);
  }, [onClose]);

  return (
    <>
      <div
        onClick={onClose}
        style={{ background: "rgba(20,18,10,0.32)" }}
        className="fixed inset-0 z-40"
      />
      <aside
        style={{ background: T.card, borderColor: T.border }}
        className="fixed right-0 top-0 z-50 flex h-screen w-[400px] max-w-full flex-col overflow-y-auto border-l px-6 pb-7 pt-[22px]"
      >
        <div className="flex items-start justify-between gap-4">
          <div className="min-w-0">
            <p style={{ color: T.ink }} className="text-[16px] font-bold">
              Connections
            </p>
            <p style={{ color: T.muted }} className="truncate text-[12px]">
              {client.account_name}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close connections drawer"
            style={{ borderColor: T.border, color: T.secondary }}
            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border transition-colors hover:!border-[#C9C4B5]"
          >
            <X size={14} />
          </button>
        </div>

        <DrawerSectionLabel>Website</DrawerSectionLabel>
        <IdRow label="Website URL" value={norm(client.website)} />

        <DrawerSectionLabel>Google</DrawerSectionLabel>
        <IdRow label="Search Console" value={norm(client.sc_url)} />
        <IdRow label="GA4 Property ID" value={norm(client.ga4_property_id)} />
        <IdRow label="GA4 ID" value={norm(client.ga4_id)} />
        <IdRow label="Place ID (GBP)" value={norm(client.google_place_id)} />

        <DrawerSectionLabel>Ads</DrawerSectionLabel>
        <IdRow label="Ads Customer ID" value={norm(client.ads_customer_id)} />

        <DrawerSectionLabel>Project management</DrawerSectionLabel>
        <IdRow label="Basecamp Project" value={norm(client.basecamp_project_id)} />
        <IdRow label="Harvest Project" value={norm(client.harvest_project_id)} />
        <IdRow label="Harvest Client" value={norm(client.harvest_client_id)} />

        {/* Read only: when each nightly job last stored this client's data.
            The per-client Sync buttons were removed Dec 14, 2026; the nightly
            jobs refresh every client. */}
        <DrawerSectionLabel>Last nightly refresh</DrawerSectionLabel>
        <div className="flex flex-col">
          {jobs.map((job) => {
            const configured = job.requiredField
              ? Boolean(
                  norm(
                    (client as unknown as Record<string, string | null>)[
                      job.requiredField
                    ],
                  ),
                )
              : true;
            const synced = agoLabel(job.lastSyncedAt) ?? "never";
            return (
              <div
                key={job.label}
                style={{ borderColor: T.hairline }}
                className="flex items-center justify-between gap-3 border-b py-[7.5px] last:border-b-0"
              >
                <p style={{ color: T.ink }} className="text-[12.5px] font-semibold">
                  {job.label}
                </p>
                {configured && job.note ? (
                  <p className="text-right text-[11px] text-amber-700">{job.note}</p>
                ) : (
                  <p style={{ color: T.faint }} className="text-right text-[11px]">
                    {configured ? synced : `Needs ${job.requiredField}`}
                  </p>
                )}
              </div>
            );
          })}
        </div>

        <div className="mt-6 flex gap-2.5">
          <Link
            href={`/dashboard/clients/${client.id}?tab=connections`}
            style={{ background: T.ink, color: T.onDark }}
            className="flex-1 rounded-[10px] py-2 text-center text-[12.5px] font-semibold transition-colors hover:!bg-[#33312A]"
          >
            Edit connections
          </Link>
        </div>
      </aside>
    </>
  );
}

// ── Page ─────────────────────────────────────────────────────────────────────

export default function ClientOverview({
  data,
  background,
  isAdminUser = false,
  seoAuditDue,
}: {
  data: ClientWorkspaceInitialData;
  background: ClientBackground | null;
  isAdminUser?: boolean;
  /** The viewer's own recurring SEO audit for this client, when it's due or past due. */
  seoAuditDue: SeoAuditDue | null;
}) {
  const router = useRouter();
  const { client } = data;
  const [backHref, setBackHref] = useState(CLIENT_LIST_PATH);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [launchSaving, setLaunchSaving] = useState(false);
  const [awaitingLaunch, setAwaitingLaunch] = useState(client.awaiting_website_launch);
  // Four stages instead of launched / not launched: a live splash page is not
  // a launched website (Remedy read "Launched" with only a splash page up).
  const [websiteStage, setWebsiteStageState] = useState<WebsiteStage>(websiteStageOf(client));
  const [editingPlan, setEditingPlan] = useState(false);

  useEffect(() => setBackHref(readStoredClientListHref()), []);
  useEffect(
    () => setAwaitingLaunch(client.awaiting_website_launch),
    [client.awaiting_website_launch],
  );

  const status = getClientLifecycleStatus({
    ...client,
    awaiting_website_launch: awaitingLaunch,
  });
  const pill = STATUS_PILL[status];

  // Header meta
  const tierLabel = norm(client.tier);
  const strategist = norm(client.marketing_strategist);
  const websiteUrl = norm(client.website);
  const websiteHref = websiteUrl
    ? websiteUrl.startsWith("http")
      ? websiteUrl
      : `https://${websiteUrl}`
    : null;
  const websiteDomain = websiteHref
    ? websiteHref.replace(/^https?:\/\//, "").replace(/\/$/, "")
    : null;
  const services = SERVICE_ORDER.filter(({ key }) =>
    norm(client[key as "seo" | "ppc" | "smm" | "orm" | "blog"]),
  );

  // Hours, as planned on the Marketing Services Tracking sheet. The sheet's
  // "Hours for Strategist" is the strategist's share of the package, not time
  // worked: nothing in the app records hours worked, so this shows the plan
  // and makes no over-hours claim.
  const pkgHours = client.total_package_hours ?? null;
  const strategistHours = client.hours_for_strategist ?? null;

  // Communication
  const lastTouch = agoLabel(client.last_communication_at);
  const owner = strategist;
  const commsOk = !client.needs_reply;

  // Connections — the six IDs the team actually wires up.
  const connectionFields = [
    client.website,
    client.sc_url,
    client.ga4_property_id,
    client.google_place_id,
    client.ads_customer_id,
    client.basecamp_project_id,
  ];
  // A Search Console address on file isn't a connection if Google refuses us
  // access to it. Website-only clients aren't synced, so they aren't flagged.
  const gscNotConnected = !client.is_website_only && searchConsoleNotConnected(data.gscSnapshot);
  const connectionsOk = connectionFields.filter((v) => Boolean(norm(v))).length - (gscNotConnected && norm(client.sc_url) ? 1 : 0);
  const connectionsTotal = connectionFields.length;

  // Last report
  const lastReportAt = client.last_report_run_at ?? null;
  const lastReportDays = daysBetween(lastReportAt);
  const reportOverdue = lastReportDays === null || lastReportDays > 35;

  // Sync freshness, read from the snapshots already loaded for this client.
  const jobs: SyncJob[] = [
    {
      label: "Search Console",
      requiredField: "sc_url",
      lastSyncedAt: data.gscSnapshot?.run_status === "failed" ? null : (data.gscSnapshot?.created_at ?? null),
      note: client.is_website_only ? null : searchConsoleNote(data.gscSnapshot),
    },
    {
      label: "GA4",
      requiredField: "ga4_property_id",
      lastSyncedAt: data.ga4Snapshot?.created_at ?? null,
    },
    {
      label: "Google Ads",
      requiredField: "ads_customer_id",
      lastSyncedAt: data.adsSnapshot?.created_at ?? null,
    },
    {
      label: "Social (Facebook)",
      requiredField: null,
      lastSyncedAt: data.socialDailySnapshots[0]?.created_at ?? null,
    },
    {
      label: "Google Business Profile",
      requiredField: "google_place_id",
      lastSyncedAt: data.gbpSnapshot?.created_at ?? null,
    },
  ];

  // Module stats
  const reportingSub = lastReportAt
    ? `Last report ${shortDate(lastReportAt)} · ${agoLabel(lastReportAt)}`
    : "No report run yet";

  // Service + tier per line, e.g. ["SEO Premium", "Blog 2/mo"] — shown inline
  // so the shape of the account reads without a click.
  const planSummary = clientPlanSummary(client);

  // Cancelling and former clients are marked on Client Watch (row menu), which
  // moves them to its Excluded list. Shown here, not changed here.
  const accountStatus = accountStatusOf(client.account_status);

  async function setWebsiteStage(stage: WebsiteStage) {
    setLaunchSaving(true);
    try {
      const res = await fetch(`/api/clients/${client.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ website_stage: stage }),
      });
      if (!res.ok) throw new Error("Save failed");
      setWebsiteStageState(stage);
      setAwaitingLaunch(stage !== "launched");
      router.refresh();
    } catch {
      // Leave it where it was; the next render re-reads the server value.
    } finally {
      setLaunchSaving(false);
    }
  }


  return (
    <main
      data-theme="light"
      style={{
        background: T.bg,
        color: T.ink,
        fontFamily: "var(--font-instrument-sans), system-ui, sans-serif",
      }}
      className="min-h-screen flex-1"
    >
      <div className="mx-auto max-w-[1230px] px-[34px] pb-12 pt-[30px]">
        <Link
          href={backHref}
          style={{ color: T.secondary }}
          className="inline-flex items-center gap-1.5 text-[12.5px] font-semibold transition-colors hover:!text-[#191813]"
        >
          <ArrowLeft size={14} strokeWidth={2} /> Back to clients
        </Link>

        {/* ── Header ───────────────────────────────────────────── */}
        <div className="mt-4 flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-3">
              <h1
                style={{ letterSpacing: "-0.02em" }}
                className="text-[30px] font-semibold leading-tight"
              >
                {client.account_name}
              </h1>
              <span
                style={{ background: pill.bg, color: pill.fg }}
                className="rounded-full px-2.5 py-[3px] text-[11px] font-bold"
              >
                {pill.label}
              </span>
            </div>

            <p
              style={{ color: T.secondary }}
              className="mt-[9px] flex flex-wrap items-center gap-2 text-[12.5px]"
            >
              {tierLabel && <span className="font-semibold">{tierLabel} tier</span>}
              {tierLabel && (strategist || websiteDomain) && (
                <span style={{ color: T.divider }}>·</span>
              )}
              {strategist && (
                <span>
                  Strategist{" "}
                  <span style={{ color: T.ink }} className="font-semibold">
                    {strategist}
                  </span>
                </span>
              )}
              {strategist && websiteDomain && <span style={{ color: T.divider }}>·</span>}
              {websiteHref && (
                <a
                  href={websiteHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  style={{ color: T.primary }}
                  className="font-semibold hover:underline"
                >
                  {websiteDomain} ↗
                </a>
              )}
              <span style={{ color: T.divider }}>·</span>
              {/* The town sits with the other facts about the account, and is
                  editable here because this is where you notice it missing. */}
              <ClientLocationEditor
                clientId={client.id}
                city={norm(client.city) ?? null}
                streetAddress={norm(client.street_address) ?? null}
                zip={norm(client.zip) ?? null}
                state={norm(client.state) ?? null}
              />
            </p>
            <ClientPracticeProfile
              clientId={client.id}
              practiceType={client.practice_type ?? null}
              openingDate={client.practice_opening_date ?? null}
              adBudget={client.ad_budget_monthly ?? null}
              conversionTypes={client.conversion_types ?? null}
            />

            {services.length > 0 && (
              <div className="mt-[11px] flex flex-wrap gap-1.5">
                {services.map((s) => (
                  <span
                    key={s.key}
                    style={{
                      background: "#FAF9F4",
                      borderColor: "#E9E6DD",
                      color: T.secondary,
                      letterSpacing: "0.06em",
                    }}
                    className="rounded-md border px-[7px] py-[2.5px] text-[10px] font-bold"
                  >
                    {s.label}
                  </span>
                ))}
              </div>
            )}
          </div>

        </div>

        {/* ── Today's pulse ────────────────────────────────────── */}
        <div className="mt-[26px]">
          <SectionLabel>Today&apos;s pulse</SectionLabel>
        </div>
        <div className="mt-2.5 flex flex-wrap gap-3">
          <Widget label="Monthly hours">
            {pkgHours != null || strategistHours != null ? (
              <>
                <p className="text-[22px] font-bold leading-none">
                  {pkgHours ?? "—"}
                  <span style={{ color: T.faint }} className="text-[13px] font-semibold">
                    {" "}
                    package hrs
                  </span>
                </p>
                <p style={{ color: T.faint }} className="mt-1.5 text-[11.5px] font-semibold">
                  {strategistHours != null ? `${strategistHours} for the strategist` : "No strategist hours on the sheet"}
                  {" · from the tracking sheet"}
                </p>
              </>
            ) : (
              <p style={{ color: T.faint }} className="text-[15px] font-bold">
                No hours on the tracking sheet
              </p>
            )}
          </Widget>

          <Widget label="Communication">
            <p className="flex items-center gap-2 text-[15px] font-bold">
              <Dot color={commsOk ? T.green : T.amber} />
              {commsOk ? "All caught up" : "Needs reply"}
            </p>
            <p style={{ color: T.faint }} className="mt-1.5 text-[11.5px] font-semibold">
              {lastTouch
                ? `${client.needs_reply ? "Client wrote" : "Last touch"} ${lastTouch}${owner ? ` · ${owner}` : ""}`
                : "No synced messages"}
            </p>
          </Widget>

          <Widget label="Connections" onClick={() => setDrawerOpen(true)}>
            <p className="flex items-center gap-2 text-[15px] font-bold">
              <Dot color={connectionsOk === connectionsTotal ? T.green : T.amber} />
              {connectionsOk} of {connectionsTotal} connected
            </p>
            {gscNotConnected && (
              <p className="mt-1.5 text-[11.5px] font-semibold text-amber-700">Search Console not connected</p>
            )}
            <p
              style={{ color: T.primary }}
              className="mt-1.5 text-[11.5px] font-semibold"
            >
              View connections →
            </p>
          </Widget>

          <Widget label="Last report">
            <p className="flex items-center gap-2 text-[22px] font-bold leading-none">
              {lastReportAt ? (
                shortDate(lastReportAt)
              ) : (
                <>
                  <Dot color={T.faint} />
                  <span className="text-[15px]">None yet</span>
                </>
              )}
            </p>
            <p
              style={{ color: reportOverdue ? T.amber : T.faint }}
              className="mt-1.5 text-[11.5px] font-semibold"
            >
              {lastReportAt
                ? `${agoLabel(lastReportAt)}${reportOverdue ? " · monthly report due" : ""}`
                : "Monthly cadence · none recorded"}
            </p>
          </Widget>

          {seoAuditDue && (
            <Widget label="SEO audit">
              <p className="flex items-center gap-2 text-[15px] font-bold">
                <Dot color={T.amber} />
                {seoAuditDue.status === "overdue" ? "Overdue" : "Due soon"}
              </p>
              <p style={{ color: T.amber }} className="mt-1.5 text-[11.5px] font-semibold">
                {seoAuditDue.status === "overdue" ? "Was due" : "Due"} {shortDate(seoAuditDue.nextDueAt)}
                {seoAuditDue.lastCompletedAt
                  ? ` · last done ${shortDate(seoAuditDue.lastCompletedAt)}`
                  : " · never marked done"}
              </p>
            </Widget>
          )}

          {status !== "active" && (
            <Widget label="Website">
              <p className="flex items-center gap-2 text-[15px] font-bold">
                <Dot color={websiteStage === "launched" ? T.green : websiteStage === "splash_live" ? T.primary : T.amber} />
                {WEBSITE_STAGE_LABEL[websiteStage]}
              </p>
              <label className="mt-1.5 inline-flex items-center gap-1 text-[11.5px] font-semibold" style={{ color: T.primary }}>
                {launchSaving && <Loader2 size={10} className="animate-spin" />}
                <select
                  value={websiteStage}
                  disabled={launchSaving}
                  onChange={(event) => void setWebsiteStage(event.target.value as WebsiteStage)}
                  className="cursor-pointer bg-transparent font-semibold focus:outline-none disabled:opacity-50"
                  aria-label="Website stage"
                >
                  {WEBSITE_STAGES.map((stage) => (
                    <option key={stage} value={stage}>
                      {WEBSITE_STAGE_LABEL[stage]}
                    </option>
                  ))}
                </select>
              </label>
            </Widget>
          )}

        </div>

        {/* ── Plan ─────────────────────────────────────────────── */}
        {/* Reference, not a tool — so it reads as information rather than
            another module button. The scope itself will land here in place of
            the links once there's a compact way to show it. */}
        <div className="mt-7">
          <SectionLabel>Plan</SectionLabel>
        </div>
        <div
          style={{ borderColor: T.pink, background: T.pinkTint }}
          className="mt-2.5 rounded-2xl border-[1.5px] px-[18px] py-4"
        >
          {planSummary.length > 0 ? (
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5">
              {planSummary.map((item) => (
                <span
                  key={item}
                  style={{ color: T.pink, borderColor: T.pink }}
                  className="rounded-full border bg-white/70 px-2.5 py-1 text-[11.5px] font-semibold"
                >
                  {item}
                </span>
              ))}
            </div>
          ) : (
            <p style={{ color: T.pink }} className="text-[12.5px] font-semibold">
              No services recorded
            </p>
          )}
          <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1.5">
            <Link
              href={`/services?clientId=${client.id}`}
              style={{ color: T.pink }}
              className="text-[11.5px] font-semibold hover:underline"
            >
              What this tier includes
            </Link>
            {/* The kickoff expectations document, for anyone on the account —
                the team included. Only authoring the content is admin-only.
                The PDF opens in a new tab because the print view raises the
                print dialog, and the client page should stay where it is. */}
            {/* Review first: the document can be edited for this client before
                it is printed. */}
            <Link
              href={`/client-document/${client.id}`}
              style={{ color: T.pink }}
              className="text-[11.5px] font-semibold hover:underline"
            >
              Review &amp; edit document
            </Link>
            <a
              href={`/client-expectations-print/${client.id}`}
              target="_blank"
              rel="noopener noreferrer"
              style={{ color: T.pink }}
              className="text-[11.5px] font-semibold hover:underline"
            >
              Expectations (PDF)
            </a>
            <a
              href={`/api/client-expectations/${client.id}/word`}
              style={{ color: T.pink }}
              className="text-[11.5px] font-semibold hover:underline"
            >
              Expectations (Word)
            </a>
            <LowContactToggle clientId={client.id} lowContact={client.is_low_contact === true} accent={T.pink} />
            {accountStatus !== "active" && (
              <span style={{ color: T.amber }} className="text-[11.5px] font-semibold">
                Marked {ACCOUNT_STATUS_LABEL[accountStatus].toLowerCase()} on{" "}
                <Link href="/client-watch" className="hover:underline">
                  Client Watch
                </Link>
              </span>
            )}
            {/* Services and hours come from the Marketing Services Tracking
                sheet (lib/clients/tracking-sheet.ts), so they aren't changed
                here. Anyone on the account can say the sheet looks wrong. */}
            {!editingPlan && (
              <button
                type="button"
                onClick={() => setEditingPlan(true)}
                style={{ color: T.pink }}
                className="text-[11.5px] font-semibold hover:underline"
                title="Services and hours come from the Marketing Services Tracking sheet"
              >
                This looks wrong
              </button>
            )}
          </div>
          {editingPlan && (
            <SheetFixForm
              clientId={client.id}
              values={client}
              accent={T.pink}
              onClose={() => setEditingPlan(false)}
            />
          )}
          <ClientExpectationsNote
            clientId={client.id}
            note={client.expectations_note}
            accent={T.pink}
          />
        </div>

        {background && <BackgroundPanel background={background} />}

        {/* ── Modules ──────────────────────────────────────────── */}
        <div className="mt-7">
          <SectionLabel>Modules</SectionLabel>
        </div>
        <div className="mt-2.5 flex flex-wrap gap-3">
          {isAdminUser && status === "onboarding" && (
            <ModuleTile
              href={`/onboarding?client=${client.id}`}
              icon={GraduationCap}
              tint={T.amberTint}
              stroke={T.amber}
              title="Onboarding"
              sub="Pipeline form, research and kickoff message"
            />
          )}
          <ModuleTile
            href={`/reports/${client.id}`}
            icon={BarChart3}
            tint={T.greenTint}
            stroke={T.green}
            title="Reporting"
            sub={reportingSub}
          />
          {isAdminUser && isReputationClient(client.orm) && (
            <ModuleTile
              href={`/review-pulse/${client.id}`}
              icon={Star}
              tint={T.blueTint}
              stroke={T.blue}
              title="Review Pulse"
              sub="Rating, review pace and QR code"
            />
          )}
        </div>
      </div>

      {drawerOpen && (
        <ConnectionsDrawer
          data={data}
          jobs={jobs}
          onClose={() => setDrawerOpen(false)}
        />
      )}
    </main>
  );
}
