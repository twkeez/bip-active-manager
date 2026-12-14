"use client";
import ClientConnectionsView from "@/components/dashboard/client-connections-view";
import ClientOverview from "@/components/dashboard/client-overview";
import type { ClientBackground } from "@/lib/dashboard/load-client-background";
import type { ClientWorkspaceInitialData } from "@/lib/dashboard/client-workspace-types";
import type { SeoAuditDue } from "@/lib/site-audit/seo-audit-schedule";

type ClientWorkspaceProps = ClientWorkspaceInitialData & {
  /** "connections" opens the connection IDs screen; anything else is the client page. */
  view: "page" | "connections";
  isAdminUser?: boolean;
  background: ClientBackground | null;
  seoAuditDue: SeoAuditDue | null;
};

/**
 * The client page (Dec 14, 2026 slim-down): one alert-first page, plus the
 * screen where connection IDs are set. The older tab set and the hidden old
 * workspace are gone; the page route sends their links here.
 */
export default function ClientWorkspace({
  view,
  isAdminUser = false,
  background,
  seoAuditDue,
  ...data
}: ClientWorkspaceProps) {
  if (view === "connections") return <ClientConnectionsView data={data} />;
  return (
    <ClientOverview
      data={data}
      background={background}
      isAdminUser={isAdminUser}
      seoAuditDue={seoAuditDue}
    />
  );
}
