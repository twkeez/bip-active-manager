import Link from "next/link";

export type ClientWatchTab = "clients" | "other" | "followups";

/**
 * Clients | Other notebooks | Follow-ups, at the top of Client Watch, for
 * admins. Follow-ups are admins' notes to strategists; other notebooks are
 * ones for clients not on the Master Sheet with a Package, or for prospects.
 */
export default function ClientWatchTabs({
  active,
  otherNotebooks,
  openFollowups,
}: {
  active: ClientWatchTab;
  otherNotebooks: number;
  openFollowups: number;
}) {
  const tab = (key: ClientWatchTab, href: string, label: string) => (
    <Link
      href={href}
      aria-current={active === key ? "page" : undefined}
      className={`rounded-md px-3 py-1.5 text-sm font-medium transition-colors ${
        active === key ? "bg-bip-card text-bip-text shadow-sm" : "text-bip-muted hover:text-bip-text"
      }`}
    >
      {label}
    </Link>
  );
  return (
    <nav className="inline-flex gap-1 rounded-lg border border-bip-border bg-bip-fill p-1">
      {tab("clients", "/client-watch", "Clients")}
      {tab("other", "/client-watch?tab=other", `Other notebooks (${otherNotebooks})`)}
      {tab("followups", "/client-watch?tab=followups", openFollowups ? `Follow-ups (${openFollowups} open)` : "Follow-ups")}
    </nav>
  );
}
