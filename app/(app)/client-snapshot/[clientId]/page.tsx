import { notFound, redirect } from "next/navigation";
import PortalControls from "@/components/client-snapshot/portal-controls";
import SnapshotView from "@/components/client-snapshot/snapshot-view";
import WorkPicker from "@/components/client-snapshot/work-picker";
import { getProfile } from "@/lib/auth/profile";
import { loadClientSnapshot, publishBlocker } from "@/lib/client-snapshot/load";
import { isMonthKey } from "@/lib/reporting/monthly";
import { PoobahError } from "@/lib/poobah/validate";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

/**
 * Internal preview of a client's Monthly Snapshot (step 1 of replacing the
 * AgencyAnalytics dashboards). Admins only; nothing here is shared with the
 * client yet. The banner is for us; everything below it is what the client
 * would see.
 */
export default async function ClientSnapshotPreviewPage({
  params,
  searchParams,
}: {
  params: Promise<{ clientId: string }>;
  searchParams: Promise<{ month?: string }>;
}) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");
  const profile = await getProfile(supabase);
  if (profile?.role !== "admin") redirect("/");

  const { clientId } = await params;
  const id = Number(clientId);
  if (!Number.isInteger(id) || id <= 0) notFound();
  // ?month=2026-11 shows that month (or its quarter); publishing always uses the newest settled one.
  const { month } = await searchParams;
  const snapshot = await loadClientSnapshot(createAdminClient(), id, isMonthKey(month) ? { month } : {}).catch((error: unknown) => {
    if (error instanceof PoobahError && error.status === 404) notFound();
    throw error;
  });

  return (
    <div className="space-y-6 p-4 sm:p-8">
      <div className="mx-auto max-w-3xl space-y-1 rounded-xl border border-bip-border bg-bip-fill px-4 py-3 text-xs text-bip-muted">
        <p className="font-medium text-bip-text">Preview only: the client cannot see this page.</p>
        {snapshot.period && (
          <p>
            Numbers are the monthly report&rsquo;s stored {snapshot.period.kind === "quarter" ? "quarter" : "month"},{" "}
            {snapshot.period.title}, compared with {snapshot.period.comparisonTitle}.
          </p>
        )}
        <p>
          &ldquo;What we did&rdquo; shows only the posts ticked below, from our own Basecamp posts to this client dated in that period
          (threads named INTERNAL are left out). With nothing ticked, the section is left off the client&rsquo;s page.
        </p>
        {isMonthKey(month) && <p>You picked a month to look at. Publish always freezes the newest settled period.</p>}
        {(snapshot.problems ?? []).length > 0 && (
          <div className="text-[var(--danger-fg)]">
            <p className="font-medium">Can&rsquo;t be published yet:</p>
            <ul className="list-disc pl-4">
              {(snapshot.problems ?? []).map((problem) => (
                <li key={problem}>{problem}</li>
              ))}
            </ul>
          </div>
        )}
        {snapshot.incomplete && (
          <p className="text-[var(--danger-fg)]">
            Some data behind this page was cut short (see Data health). It would not be shown to the client like this.
          </p>
        )}
        {snapshot.omitted.length > 0 && (
          <ul className="list-disc pl-4">
            {snapshot.omitted.map((reason) => (
              <li key={reason}>{reason}</li>
            ))}
          </ul>
        )}
      </div>
      {snapshot.workChoices && snapshot.period && (
        <WorkPicker
          key={snapshot.period.start}
          clientId={id}
          month={isMonthKey(month) ? month : null}
          periodTitle={snapshot.period.title}
          choices={snapshot.workChoices}
          savedBy={snapshot.workPicks ?? null}
        />
      )}
      <PortalControls clientId={id} incomplete={publishBlocker(snapshot) !== null} />
      <div className="mx-auto max-w-5xl overflow-hidden rounded-2xl border border-bip-border">
        <SnapshotView snapshot={snapshot} />
      </div>
    </div>
  );
}
