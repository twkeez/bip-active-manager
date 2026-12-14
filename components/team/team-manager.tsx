"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Check, Copy, KeyRound, Loader2, Mail, ShieldCheck, UserPlus } from "lucide-react";
import type { UserRole } from "@/lib/auth/profile";
import { SECTION_ACCESS, SECTION_GRANT_KEYS, type SectionGrant } from "@/lib/auth/sections";
import TrackingSheetPanel from "@/components/team/tracking-sheet-panel";
import HiddenClientsPanel from "@/components/team/hidden-clients-panel";
import type { HiddenPanelData } from "@/lib/clients/hidden-clients";
import type { TrackingPanelData } from "@/lib/clients/tracking-panel";

export type TeamMember = {
  id: string;
  email: string;
  full_name: string | null;
  role: UserRole;
  /** Sections opened for a strategist on top of Clients (lib/auth/sections.ts). */
  grants: SectionGrant[];
  /** "Name on the Master Sheet" as saved. Null: the first word of their name is used. */
  sheetName: string | null;
  /** The name actually looked for in the sheet's Strategist column (lower case). */
  matchName: string | null;
  /** Clients the sheet gives this person. */
  sheetClients: number;
};

/** What the next sheet refresh would change, worked out on the server (lib/clients/sheet-strategists.ts). */
export type SheetPreview = {
  error: string | null;
  clientsPerPerson: Record<string, number>;
  changes: Array<{
    clientName: string;
    before: string | null;
    after: string | null;
    peopleBefore: number;
    peopleAfter: number;
  }>;
  namesToFix: string[];
  noStrategist: string[];
  unmatchedPractices: string[];
};

export default function TeamManager({
  initialMembers,
  currentUserId,
  grantsColumn,
  sheetNameColumn,
  preview,
  tracking,
  hiddenClients,
}: {
  initialMembers: TeamMember[];
  currentUserId: string;
  /** False until the section_grants migration is applied. */
  grantsColumn: boolean;
  /** False until the sheet_name migration is applied. */
  sheetNameColumn: boolean;
  preview: SheetPreview;
  tracking: TrackingPanelData;
  hiddenClients: HiddenPanelData;
}) {
  const router = useRouter();
  const [members, setMembers] = useState(initialMembers);

  // Invite form
  const [email, setEmail] = useState("");
  const [fullName, setFullName] = useState("");
  const [role, setRole] = useState<UserRole>("strategist");
  const [inviting, setInviting] = useState(false);
  const [inviteError, setInviteError] = useState<string | null>(null);
  const [inviteOk, setInviteOk] = useState<string | null>(null);

  const [savingId, setSavingId] = useState<string | null>(null);
  const [rowError, setRowError] = useState<string | null>(null);

  // A copyable "set your password" link to hand to a teammate (works even when
  // invite/reset emails aren't being delivered).
  const [generatedLink, setGeneratedLink] = useState<{ email: string; url: string } | null>(null);
  const [linkBusyId, setLinkBusyId] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const adminCount = members.filter((m) => m.role === "admin").length;

  async function issueLink(member: TeamMember) {
    setLinkBusyId(member.id);
    setRowError(null);
    try {
      const res = await fetch("/api/team/invite", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: member.email, fullName: member.full_name ?? "", role: member.role }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Could not generate link.");
      if (data.actionLink) setGeneratedLink({ email: data.email, url: data.actionLink });
    } catch (err) {
      setRowError(err instanceof Error ? err.message : "Could not generate link.");
    } finally {
      setLinkBusyId(null);
    }
  }

  async function copyLink() {
    if (!generatedLink) return;
    await navigator.clipboard.writeText(generatedLink.url);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  }

  async function invite(e: React.FormEvent) {
    e.preventDefault();
    if (inviting) return;
    setInviting(true);
    setInviteError(null);
    setInviteOk(null);
    try {
      const res = await fetch("/api/team/invite", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, fullName, role }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Invite failed.");
      setInviteOk(
        data.emailed
          ? `Invite emailed to ${data.email}. You can also copy the link below to send it directly.`
          : `${data.email} already had an account — copy the set-password link below to send them.`,
      );
      if (data.actionLink) setGeneratedLink({ email: data.email, url: data.actionLink });
      setEmail("");
      setFullName("");
      setRole("strategist");
      router.refresh();
    } catch (err) {
      setInviteError(err instanceof Error ? err.message : "Invite failed.");
    } finally {
      setInviting(false);
    }
  }

  async function toggleSection(member: TeamMember, section: SectionGrant) {
    const nextGrants = member.grants.includes(section)
      ? member.grants.filter((grant) => grant !== section)
      : SECTION_GRANT_KEYS.filter((key) => key === section || member.grants.includes(key));
    setSavingId(member.id);
    setRowError(null);
    const prev = members;
    setMembers((ms) => ms.map((m) => (m.id === member.id ? { ...m, grants: nextGrants } : m)));
    try {
      const res = await fetch("/api/team/access", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userId: member.id, grants: nextGrants }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Could not change their sections.");
    } catch (err) {
      setMembers(prev); // revert
      setRowError(err instanceof Error ? err.message : "Could not change their sections.");
    } finally {
      setSavingId(null);
    }
  }

  async function saveSheetName(member: TeamMember, value: string) {
    const next = value.trim();
    if (next === (member.sheetName ?? "")) return;
    setSavingId(member.id);
    setRowError(null);
    try {
      const res = await fetch("/api/team/sheet-name", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userId: member.id, sheetName: next }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Could not save their sheet name.");
      // The counts and the preview come from the server; reload them.
      router.refresh();
      setMembers((ms) => ms.map((m) => (m.id === member.id ? { ...m, sheetName: next || null } : m)));
    } catch (err) {
      setRowError(err instanceof Error ? err.message : "Could not save their sheet name.");
    } finally {
      setSavingId(null);
    }
  }

  async function changeRole(member: TeamMember, nextRole: UserRole) {
    if (nextRole === member.role) return;
    setSavingId(member.id);
    setRowError(null);
    const prev = members;
    // An admin holds every section; the server clears earlier grants on promotion.
    setMembers((ms) =>
      ms.map((m) => (m.id === member.id ? { ...m, role: nextRole, grants: nextRole === "admin" ? [] : m.grants } : m)),
    );
    try {
      const res = await fetch("/api/team/role", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userId: member.id, role: nextRole }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Could not change role.");
    } catch (err) {
      setMembers(prev); // revert
      setRowError(err instanceof Error ? err.message : "Could not change role.");
    } finally {
      setSavingId(null);
    }
  }

  return (
    <div className="mx-auto max-w-5xl px-6 py-8">
      <div className="mb-6 flex items-center gap-3">
        <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-bip-accent/10 text-bip-accent">
          <ShieldCheck size={20} />
        </div>
        <div>
          <h1 className="text-xl font-semibold text-bip-text">Team</h1>
          <p className="text-sm text-bip-muted">Invite staff and manage their roles. Accounts are invite-only.</p>
        </div>
      </div>

      {/* Invite */}
      <section className="mb-8 rounded-xl border border-bip-border bg-bip-card p-5">
        <h2 className="mb-3 flex items-center gap-2 text-sm font-semibold text-bip-text">
          <UserPlus size={16} className="text-bip-accent" /> Invite a teammate
        </h2>
        <form onSubmit={invite} className="grid grid-cols-1 gap-3 sm:grid-cols-[1fr_1fr_auto_auto]">
          <input
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="email@beyondindigo.com"
            required
            className="rounded-lg border border-bip-border bg-bip-page px-3 py-2 text-sm text-bip-text outline-none focus:border-bip-accent"
          />
          <input
            type="text"
            value={fullName}
            onChange={(e) => setFullName(e.target.value)}
            placeholder="Full name"
            className="rounded-lg border border-bip-border bg-bip-page px-3 py-2 text-sm text-bip-text outline-none focus:border-bip-accent"
          />
          <select
            value={role}
            onChange={(e) => setRole(e.target.value as UserRole)}
            className="rounded-lg border border-bip-border bg-bip-page px-3 py-2 text-sm text-bip-text outline-none focus:border-bip-accent"
          >
            <option value="strategist">Strategist</option>
            <option value="admin">Admin</option>
          </select>
          <button
            type="submit"
            disabled={inviting || !email.trim()}
            className="inline-flex items-center justify-center gap-2 rounded-lg bg-bip-accent px-4 py-2 text-sm font-medium text-white transition hover:opacity-90 disabled:opacity-50"
          >
            {inviting ? <Loader2 size={15} className="animate-spin" /> : <Mail size={15} />}
            Send invite
          </button>
        </form>
        {inviteError && <p className="mt-3 rounded-lg border border-bip-danger/30 bg-bip-danger/10 px-3 py-2 text-sm text-bip-danger">{inviteError}</p>}
        {inviteOk && <p className="mt-3 rounded-lg border border-bip-accent/30 bg-bip-accent/10 px-3 py-2 text-sm text-bip-accent">{inviteOk}</p>}

        {generatedLink && (
          <div className="mt-3 rounded-lg border border-bip-border bg-bip-page p-3">
            <p className="mb-1.5 text-xs font-medium text-bip-text">
              Set-password link for {generatedLink.email}
            </p>
            <p className="mb-2 text-[11px] text-bip-muted">
              Send this to them (Slack, text, etc.). It opens a page where they set their own password.
              Single-use and expires in ~1 hour — generate a fresh one if it lapses.
            </p>
            <div className="flex items-center gap-2">
              <input
                readOnly
                value={generatedLink.url}
                onFocus={(e) => e.currentTarget.select()}
                className="min-w-0 flex-1 truncate rounded-lg border border-bip-border bg-bip-card px-3 py-2 text-xs text-bip-muted outline-none"
              />
              <button
                type="button"
                onClick={() => void copyLink()}
                className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-bip-border px-3 py-2 text-xs font-medium text-bip-text transition hover:bg-bip-card"
              >
                {copied ? <Check size={14} className="text-bip-accent" /> : <Copy size={14} />}
                {copied ? "Copied" : "Copy"}
              </button>
            </div>
          </div>
        )}
      </section>

      {/* Members */}
      <section>
        <h2 className="mb-1 text-sm font-semibold text-bip-text">Members ({members.length})</h2>
        <p className="mb-3 text-xs text-bip-muted">
          Strategists work in Clients. Tick a section to open it for one of them as well; admins have every section. Reporting and Onboarding can be opened once they&apos;re rebuilt to show each person only their own clients.
        </p>
        {!grantsColumn && (
          <p className="mb-3 rounded-lg border border-bip-border bg-bip-card px-3 py-2 text-xs text-bip-muted">
            Sections can&apos;t be saved until the database update that comes with this release is applied.
          </p>
        )}
        {rowError && <p className="mb-3 rounded-lg border border-bip-danger/30 bg-bip-danger/10 px-3 py-2 text-sm text-bip-danger">{rowError}</p>}
        <div className="overflow-hidden rounded-xl border border-bip-border">
          <table className="w-full text-sm">
            <thead className="bg-bip-card/50 text-[11px] uppercase tracking-wide text-bip-muted">
              <tr>
                <th className="px-4 py-2.5 text-left font-semibold">Name</th>
                <th className="px-4 py-2.5 text-left font-semibold">Email</th>
                <th className="px-4 py-2.5 text-left font-semibold" title="The name this person goes by in the Master Sheet's Strategist column">
                  Name on the Master Sheet
                </th>
                <th className="px-4 py-2.5 text-left font-semibold">Sections</th>
                <th className="px-4 py-2.5 text-right font-semibold">Access</th>
                <th className="px-4 py-2.5 text-right font-semibold">Role</th>
              </tr>
            </thead>
            <tbody>
              {members.map((m) => {
                const isSelf = m.id === currentUserId;
                const isLastAdmin = m.role === "admin" && adminCount <= 1;
                return (
                  <tr key={m.id} className="border-t border-bip-border">
                    <td className="px-4 py-2.5 text-bip-text">
                      {m.full_name || "—"}
                      {isSelf && <span className="ml-2 text-[10px] uppercase tracking-wide text-bip-subtle">you</span>}
                    </td>
                    <td className="px-4 py-2.5 text-bip-muted">{m.email}</td>
                    <td className="px-4 py-2.5">
                      <input
                        key={`${m.id}-${m.sheetName ?? ""}`}
                        defaultValue={m.sheetName ?? ""}
                        placeholder={m.matchName ?? "No name"}
                        disabled={!sheetNameColumn || savingId === m.id}
                        onBlur={(e) => void saveSheetName(m, e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") (e.target as HTMLInputElement).blur();
                        }}
                        aria-label={`Name on the Master Sheet for ${m.full_name || m.email}`}
                        className="w-28 rounded-lg border border-bip-border bg-bip-page px-2 py-1 text-xs text-bip-text outline-none focus:border-bip-accent disabled:opacity-60"
                      />
                      <span className="ml-2 text-[11px] text-bip-muted">
                        {m.sheetClients} client{m.sheetClients === 1 ? "" : "s"}
                      </span>
                    </td>
                    <td className="px-4 py-2.5">
                      {m.role === "admin" ? (
                        <span className="text-xs text-bip-muted">All sections</span>
                      ) : (
                        <div className="flex flex-wrap gap-x-3 gap-y-1">
                          {SECTION_GRANT_KEYS.map((key) => {
                            const section = SECTION_ACCESS[key];
                            const usable = section.ready && grantsColumn;
                            return (
                              <label
                                key={key}
                                title={section.note}
                                className={`inline-flex items-center gap-1.5 text-xs ${
                                  usable ? "cursor-pointer text-bip-text" : "cursor-not-allowed text-bip-subtle"
                                }`}
                              >
                                <input
                                  type="checkbox"
                                  checked={m.grants.includes(key)}
                                  disabled={!usable || savingId === m.id}
                                  onChange={() => void toggleSection(m, key)}
                                  className="accent-[var(--bip-accent)]"
                                />
                                {section.label}
                              </label>
                            );
                          })}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-2.5 text-right">
                      <button
                        type="button"
                        onClick={() => void issueLink(m)}
                        disabled={linkBusyId === m.id}
                        title="Generate a link this person can use to set their password"
                        className="inline-flex items-center gap-1.5 rounded-lg border border-bip-border px-2.5 py-1 text-xs font-medium text-bip-text transition hover:bg-bip-card disabled:opacity-60"
                      >
                        {linkBusyId === m.id ? <Loader2 size={13} className="animate-spin" /> : <KeyRound size={13} />}
                        Set-password link
                      </button>
                    </td>
                    <td className="px-4 py-2.5 text-right">
                      <span className="inline-flex items-center gap-2">
                        {savingId === m.id && <Loader2 size={13} className="animate-spin text-bip-muted" />}
                        <select
                          value={m.role}
                          disabled={savingId === m.id || isLastAdmin}
                          title={isLastAdmin ? "Can't demote the last admin" : undefined}
                          onChange={(e) => changeRole(m, e.target.value as UserRole)}
                          className="rounded-lg border border-bip-border bg-bip-page px-2 py-1 text-xs text-bip-text outline-none focus:border-bip-accent disabled:opacity-60"
                        >
                          <option value="strategist">Strategist</option>
                          <option value="admin">Admin</option>
                        </select>
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      <SheetSection preview={preview} sheetNameColumn={sheetNameColumn} />

      <TrackingSheetPanel tracking={tracking} people={members} />

      <HiddenClientsPanel data={hiddenClients} />
    </div>
  );
}

/**
 * Who sees which client comes from the Master Sheet's Strategist column. This
 * says what the next refresh of the sheet will change, and which names it
 * can't match. Nothing is applied from here.
 */
function SheetSection({ preview, sheetNameColumn }: { preview: SheetPreview; sheetNameColumn: boolean }) {
  return (
    <section>
      <h2 className="mb-1 text-sm font-semibold text-bip-text">Who sees which client</h2>
      <p className="mb-3 text-xs text-bip-muted">
        Follows the Master Sheet&apos;s Strategist column. Every morning&apos;s sheet refresh, and the Refresh button in
        Project Wiring, gives each client to the people its Strategist names (&quot;Daniel/Tom&quot; gives it to both).
        A client with no strategist on the sheet, or not on the sheet, is open to admins only. Admins see every client
        either way. A person is matched by their Name on the Master Sheet, or by the first word of their name when
        that&apos;s empty.
      </p>
      {!sheetNameColumn && (
        <p className="mb-3 rounded-lg border border-bip-border bg-bip-card px-3 py-2 text-xs text-bip-muted">
          Names on the Master Sheet can&apos;t be saved, and the sheet won&apos;t update who sees which client, until
          the database update that comes with this release is applied.
        </p>
      )}
      {preview.error ? (
        <p className="rounded-lg border border-bip-danger/30 bg-bip-danger/10 px-3 py-2 text-sm text-bip-danger">
          {preview.error}
        </p>
      ) : (
        <div className="space-y-3 text-xs text-bip-text">
          {preview.namesToFix.length > 0 && (
            <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-amber-900">
              <p className="font-semibold">Names to fix</p>
              <ul className="mt-1 list-disc space-y-0.5 pl-4">
                {preview.namesToFix.map((line) => (
                  <li key={line}>{line}</li>
                ))}
              </ul>
            </div>
          )}
          {preview.noStrategist.length > 0 && (
            <p>
              <span className="font-semibold">No strategist on the sheet (admins only):</span>{" "}
              {preview.noStrategist.join(", ")}
            </p>
          )}
          {preview.unmatchedPractices.length > 0 && (
            <p>
              <span className="font-semibold">On the sheet but matched to no single client record (admins only until fixed):</span>{" "}
              {preview.unmatchedPractices.join(", ")}
            </p>
          )}
          <details className="rounded-lg border border-bip-border px-3 py-2">
            <summary className="cursor-pointer font-semibold">
              The next refresh changes {preview.changes.length} client{preview.changes.length === 1 ? "" : "s"}
            </summary>
            {preview.changes.length === 0 ? (
              <p className="mt-2 text-bip-muted">Every client already matches the sheet.</p>
            ) : (
              <ul className="mt-2 space-y-0.5">
                {preview.changes.map((change) => (
                  <li key={change.clientName}>
                    {change.clientName}: {change.before || "no strategist"} ({change.peopleBefore}{" "}
                    {change.peopleBefore === 1 ? "person" : "people"}) → {change.after || "no strategist"} (
                    {change.peopleAfter} {change.peopleAfter === 1 ? "person" : "people"})
                  </li>
                ))}
              </ul>
            )}
          </details>
        </div>
      )}
    </section>
  );
}
