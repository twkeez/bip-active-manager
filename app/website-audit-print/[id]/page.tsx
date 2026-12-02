import { notFound, redirect } from "next/navigation";
import AuditReport, { type Audience, type PreviousRun } from "@/components/website-audit/audit-report";
import ReportPrintShell from "@/components/website-audit/report-print-shell";
import { getProfile, isAdmin } from "@/lib/auth/profile";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { practiceMatchProblems } from "@/lib/website-audit/practice-match";
import type { WebsiteAuditRow } from "@/lib/website-audit/types";

export const dynamic = "force-dynamic";

// The branded audit report, to save as a PDF. Lives outside the (app) route
// group so it prints without the sidebar. The report renders on the server, so
// the crawl's page text never reaches the browser.
export default async function WebsiteAuditPrintPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ for?: string }> }) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");
  if (!isAdmin(await getProfile(supabase))) redirect("/");

  const { id } = await params;
  const admin = createAdminClient();
  const { data } = await admin.from("website_audits").select("*").eq("id", Number(id)).maybeSingle();
  if (!data) notFound();
  const audit = data as WebsiteAuditRow;

  // "Today vs. last run": the newest earlier scored audit of the same domain.
  // A re-run within the same day isn't a "last time" worth comparing with
  // (nothing on the site has changed), so look at least 20 hours back.
  const before = new Date(new Date(audit.created_at).getTime() - 20 * 60 * 60 * 1000).toISOString();
  const { data: earlier, error } = await admin
    .from("website_audits")
    .select("id, created_at, results")
    .eq("domain", audit.domain)
    .lt("created_at", before)
    .not("score", "is", null)
    .order("created_at", { ascending: false })
    .limit(1);
  if (error) throw new Error(`Couldn't look up the last run: ${error.message}`);
  const previous = (earlier?.[0] as PreviousRun | undefined) ?? null;

  // A client's audit prints the Client highlights (the only copy for the client), the full
  // audit (internal) and the Team worklist (internal). A prospect's prints the Prospect
  // report in place of the full audit. An address without ?for=, or asking for a version
  // this audit doesn't have, opens the highlights for a client and the report for a prospect.
  const isClient = audit.client_id != null;
  const offered: [Audience, string][] = isClient
    ? [
        ["highlights", "Client highlights"],
        ["client", "Full audit (internal)"],
        ["team", "Team worklist (internal)"],
      ]
    : [
        ["highlights", "Client highlights"],
        ["prospect", "Prospect report"],
        ["team", "Team worklist (internal)"],
      ];
  const asked = (await searchParams).for;
  const audience: Audience = offered.find(([key]) => key === asked)?.[0] ?? (isClient ? "highlights" : "prospect");

  return (
    <ReportPrintShell
      title={audience === "team" ? `${audit.practice_name} · Team worklist · Beyond Indigo Pets` : audience === "highlights" ? `${audit.practice_name} · Highlights · Beyond Indigo Pets` : audience === "client" ? `${audit.practice_name} · Full audit (internal) · Beyond Indigo Pets` : `${audit.practice_name} · Website, SEO & AI Search Audit · Beyond Indigo Pets`}
      warnings={practiceMatchProblems(audit, audit.results).map((p) => p.detail)}
      versions={{
        current: audience,
        links: offered.map(([key, label]) => ({ key, label, href: `/website-audit-print/${audit.id}?for=${key}` })),
      }}
    >
      <AuditReport audit={audit} previous={previous} audience={audience} />
    </ReportPrintShell>
  );
}
