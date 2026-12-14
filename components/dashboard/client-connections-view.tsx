"use client";

import Link from "next/link";
import SourcePicker from "@/components/clients/source-picker";
import GoogleAccountConnect from "@/components/clients/google-account-connect";
import RankingsSetup from "@/components/clients/rankings-setup";
import { useState } from "react";
import { ArrowLeft, Check, ExternalLink, Pencil, ScanSearch, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { norm } from "@/lib/clients/service-active";
import type { ClientWorkspaceInitialData } from "@/lib/dashboard/client-workspace-types";

// Where a client's connection IDs are set (Dec 14, 2026: the Clients page
// slim-down). This is the one screen left of the old tab set: the client page
// itself shows whether each connection is there, and this is where they're
// filled in. The per-client Sync buttons are gone: the nightly jobs refresh
// every client, and the app reads what they stored.

function DataRow({ label, value, mono = false }: { label: string; value?: string | null; mono?: boolean }) {
  return (
    <div className="flex items-center justify-between gap-4 border-b border-bip-border py-2.5 last:border-0">
      <dt className="text-xs text-bip-muted shrink-0">{label}</dt>
      <dd className={`text-xs text-right ${mono ? "font-mono text-bip-muted" : "text-bip-muted"} truncate max-w-[240px]`}>
        {value || "—"}
      </dd>
    </div>
  );
}

type ConnectionFields = {
  sc_url: string;
  ga4_property_id: string;
  ga4_id: string;
  google_place_id: string;
  ads_customer_id: string;
  website: string;
  basecamp_project_id: string;
  harvest_project_id: string;
  harvest_client_id: string;
  gtm_container_id: string;
  shared_drive_url: string;
  city: string;
  contact_name: string;
  contact_email: string;
};

function EditableField({
  label,
  fieldKey,
  value,
  editing,
  draft,
  onChange,
  mono,
}: {
  label: string;
  fieldKey: keyof ConnectionFields;
  value: string | null | undefined;
  editing: boolean;
  draft: ConnectionFields;
  onChange: (k: keyof ConnectionFields, v: string) => void;
  mono?: boolean;
}) {
  if (!editing) {
    return <DataRow label={label} value={norm(value)} mono={mono} />;
  }
  return (
    <div className="flex items-center justify-between gap-4 border-b border-bip-border py-2 last:border-0">
      <label className="text-xs text-bip-muted shrink-0">{label}</label>
      <input
        type="text"
        value={draft[fieldKey]}
        onChange={(e) => onChange(fieldKey, e.target.value)}
        placeholder="—"
        className={`text-right text-xs bg-bip-hover border border-bip-border rounded px-2 py-1 text-bip-text focus:outline-none focus:border-bip-accent/50 w-48 ${mono ? "font-mono" : ""}`}
      />
    </div>
  );
}


function MapsUrlLookup({ clientId, onFound }: { clientId: number; onFound: (placeId: string) => void }) {
  const [url, setUrl] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [found, setFound] = useState<string | null>(null);

  async function lookup() {
    if (!url.trim()) return;
    setLoading(true);
    setError(null);
    setFound(null);
    try {
      const res = await fetch("/api/places/from-maps-url", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mapsUrl: url.trim(), clientId }),
      });
      const json = await res.json() as { place_id?: string; name?: string; error?: string };
      if (!res.ok) throw new Error(json.error ?? "Lookup failed");
      if (json.place_id) {
        setFound(json.place_id);
        onFound(json.place_id);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Lookup failed");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="mt-3 pt-3 border-t border-bip-border">
      <p className="text-[0.65rem] text-bip-subtle mb-2">Or paste a Google Maps URL to look up the Place ID</p>
      <div className="flex gap-2">
        <input
          type="text"
          value={url}
          onChange={(e) => { setUrl(e.target.value); setFound(null); setError(null); }}
          placeholder="https://www.google.com/maps/place/..."
          className="flex-1 text-xs bg-bip-hover border border-bip-border rounded px-2 py-1.5 text-bip-muted placeholder-bip-subtle focus:outline-none focus:border-bip-accent/50 font-mono"
        />
        <button
          onClick={() => void lookup()}
          disabled={loading || !url.trim()}
          className="text-xs px-3 py-1.5 rounded bg-bip-accent/20 text-bip-accent hover:bg-bip-accent/30 disabled:opacity-40 transition-colors whitespace-nowrap"
        >
          {loading ? "Looking up…" : "Get Place ID"}
        </button>
      </div>
      {found && <p className="mt-1.5 text-xs text-green-400">Found: <span className="font-mono">{found}</span> — pre-filled above</p>}
      {error && <p className="mt-1.5 text-xs text-red-400">{error}</p>}
    </div>
  );
}

// Exported so the client overview page can surface connections directly.
export function ConnectionsTab({ data, onSaved }: { data: ClientWorkspaceInitialData; onSaved?: () => void }) {
  const { client, socialConnections } = data;
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [discovering, setDiscovering] = useState(false);
  const [discovered, setDiscovered] = useState<{
    ga4_id: string | null;
    google_place_id: string | null;
    sources: Record<string, string>;
  } | null>(null);
  const [discoverError, setDiscoverError] = useState<string | null>(null);

  async function discover() {
    setDiscovering(true);
    setDiscoverError(null);
    setDiscovered(null);
    try {
      const res = await fetch(`/api/clients/${client.id}/discover`);
      const json = await res.json() as { ga4_id?: string | null; google_place_id?: string | null; sources?: Record<string, string>; error?: string };
      if (!res.ok) throw new Error(json.error ?? "Discovery failed");
      const result = { ga4_id: json.ga4_id ?? null, google_place_id: json.google_place_id ?? null, sources: json.sources ?? {} };
      setDiscovered(result);
      if (result.ga4_id || result.google_place_id) {
        setDraft((d) => ({
          ...d,
          ...(result.ga4_id ? { ga4_id: result.ga4_id } : {}),
          ...(result.google_place_id ? { google_place_id: result.google_place_id } : {}),
        }));
        setEditing(true);
      }
    } catch (e) {
      setDiscoverError(e instanceof Error ? e.message : "Discovery failed");
    } finally {
      setDiscovering(false);
    }
  }

  const blankDraft = (): ConnectionFields => ({
    sc_url: client.sc_url ?? "",
    ga4_property_id: client.ga4_property_id ?? "",
    ga4_id: client.ga4_id ?? "",
    google_place_id: client.google_place_id ?? "",
    ads_customer_id: client.ads_customer_id ?? "",
    website: client.website ?? "",
    basecamp_project_id: client.basecamp_project_id ?? "",
    harvest_project_id: client.harvest_project_id ?? "",
    harvest_client_id: client.harvest_client_id ?? "",
    gtm_container_id: client.gtm_container_id ?? "",
    shared_drive_url: client.shared_drive_url ?? "",
    city: client.city ?? "",
    contact_name: client.contact_name ?? "",
    contact_email: client.contact_email ?? "",
  });

  const [draft, setDraft] = useState<ConnectionFields>(blankDraft);

  function startEdit() {
    setDraft(blankDraft());
    setSaveError(null);
    setEditing(true);
  }

  function cancelEdit() {
    setEditing(false);
    setSaveError(null);
  }

  function updateDraft(k: keyof ConnectionFields, v: string) {
    setDraft((d) => ({ ...d, [k]: v }));
  }

  async function save() {
    setSaving(true);
    setSaveError(null);
    try {
      const body: Record<string, string | null> = {};
      for (const [k, v] of Object.entries(draft)) {
        body[k] = v.trim() || null;
      }
      const res = await fetch(`/api/clients/${client.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error((err as { error?: string }).error ?? "Save failed");
      }
      setEditing(false);
      onSaved?.();
    } catch (e) {
      setSaveError(e instanceof Error ? e.message : "Save failed");
    } finally {
      setSaving(false);
    }
  }

  const ef = (label: string, fieldKey: keyof ConnectionFields, mono = false) => (
    <EditableField
      label={label}
      fieldKey={fieldKey}
      value={(client as Record<string, unknown>)[fieldKey] as string | null}
      editing={editing}
      draft={draft}
      onChange={updateDraft}
      mono={mono}
    />
  );

  return (
    <div className="space-y-5">
      {/* Edit / Save controls */}
      <div className="flex items-center justify-between">
        <p className="text-xs text-bip-subtle">Connection IDs used by integrations</p>
        {editing ? (
          <div className="flex items-center gap-2">
            {saveError && <span className="text-xs text-red-400">{saveError}</span>}
            <button
              type="button"
              onClick={cancelEdit}
              className="inline-flex items-center gap-1 rounded-lg border border-bip-border px-3 py-1.5 text-xs text-bip-muted hover:text-bip-text transition"
            >
              <X size={12} /> Cancel
            </button>
            <button
              type="button"
              onClick={save}
              disabled={saving}
              className="inline-flex items-center gap-1 rounded-lg border border-bip-accent/40 bg-bip-accent/10 px-3 py-1.5 text-xs font-medium text-bip-accent hover:bg-bip-accent/20 transition disabled:opacity-50"
            >
              <Check size={12} /> {saving ? "Saving…" : "Save"}
            </button>
          </div>
        ) : (
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void discover()}
              disabled={discovering || !client.website}
              title={!client.website ? "Set the Website URL first" : "Scan website for GA4 ID and Place ID"}
              className="inline-flex items-center gap-1 rounded-lg border border-bip-border px-3 py-1.5 text-xs text-bip-muted hover:text-bip-text transition disabled:opacity-40 disabled:cursor-not-allowed"
            >
              <ScanSearch size={12} /> {discovering ? "Scanning…" : "Auto-discover"}
            </button>
            <button
              type="button"
              onClick={startEdit}
              className="inline-flex items-center gap-1 rounded-lg border border-bip-border px-3 py-1.5 text-xs text-bip-muted hover:text-bip-text transition"
            >
              <Pencil size={12} /> Edit
            </button>
          </div>
        )}
      </div>

      {discoverError && (
        <p className="rounded-lg border border-red-500/20 bg-red-500/10 px-3 py-2 text-xs text-red-400">
          {discoverError}
        </p>
      )}

      {discovered && !discoverError && (
        <div className="rounded-lg border border-bip-accent/20 bg-bip-accent/5 px-3 py-2.5 text-xs space-y-1">
          {discovered.ga4_id ? (
            <p className="text-bip-muted">
              <span className="text-bip-accent font-medium">GA4 ID found:</span> {discovered.ga4_id}
              <span className="ml-2 text-bip-subtle">via {discovered.sources.ga4_id}</span>
            </p>
          ) : (
            <p className="text-bip-muted">GA4 ID — not found on page</p>
          )}
          {discovered.google_place_id ? (
            <p className="text-bip-muted">
              <span className="text-bip-accent font-medium">Place ID found:</span> {discovered.google_place_id}
              <span className="ml-2 text-bip-subtle">via {discovered.sources.google_place_id}</span>
            </p>
          ) : (
            <p className="text-bip-muted">Place ID — not found on page</p>
          )}
          {discovered.ga4_id || discovered.google_place_id ? (
            <p className="text-bip-subtle pt-0.5">Fields pre-filled below — review and save.</p>
          ) : (
            <p className="text-bip-muted">Nothing discoverable found on the website.</p>
          )}
        </div>
      )}

      {!editing && <GoogleAccountConnect />}

      {!editing && <SourcePicker clientId={client.id} onSaved={onSaved} />}

      <div className="bip-card p-5">
        <p className="bip-section-label mb-3">Website</p>
        <dl>
          {ef("Website URL", "website")}
        </dl>
      </div>

      <div className="bip-card p-5">
        <p className="bip-section-label mb-3">Google</p>
        <dl>
          {ef("Search Console URL", "sc_url")}
          {ef("GA4 Property ID", "ga4_property_id", true)}
          {ef("GA4 ID", "ga4_id", true)}
          {ef("Google Place ID (GBP)", "google_place_id", true)}
          {ef("GTM container ID", "gtm_container_id", true)}
        </dl>
        {editing && (
          <MapsUrlLookup
            clientId={client.id}
            onFound={(placeId) => updateDraft("google_place_id", placeId)}
          />
        )}
      </div>


      {!editing && (
        <div className="bip-card p-5">
          <RankingsSetup key={client.id} client={client} />
        </div>
      )}

      <div className="bip-card p-5">
        <p className="bip-section-label mb-3">Ads</p>
        <dl>
          {ef("Ads Customer ID", "ads_customer_id", true)}
        </dl>
      </div>

      <div className="bip-card p-5">
        <p className="bip-section-label mb-3">Project Management</p>
        <dl>
          {ef("Basecamp Project ID", "basecamp_project_id", true)}
          {!editing && norm(client.basecamp_project_id) && (
            <div className="mt-2 pb-2">
              <a
                href={`https://basecamp.com/2175055/projects/${client.basecamp_project_id}`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-xs text-bip-accent hover:underline"
              >
                Open in Basecamp <ExternalLink size={11} />
              </a>
            </div>
          )}
          {ef("Harvest Project ID", "harvest_project_id", true)}
          {ef("Harvest Client ID", "harvest_client_id", true)}
          {ef("Shared Drive URL", "shared_drive_url")}
        </dl>
      </div>

      <div className="bip-card p-5">
        <p className="bip-section-label mb-3">Practice</p>
        <dl>
          {ef("City", "city")}
          {ef("Contact name", "contact_name")}
          {ef("Contact email", "contact_email")}
        </dl>
      </div>

      {socialConnections.length > 0 && (
        <div className="bip-card p-5">
          <p className="bip-section-label mb-3">Social Connections</p>
          <ul className="space-y-1.5">
            {socialConnections.map((sc) => (
              <li key={sc.id} className="text-xs text-bip-muted">
                {sc.platform} — {sc.account_name ?? sc.account_username ?? sc.page_id ?? "connected"}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}


export default function ClientConnectionsView({ data }: { data: ClientWorkspaceInitialData }) {
  const { client } = data;
  const router = useRouter();

  return (
    <main className="flex-1 bg-bip-card p-6 font-sans text-bip-text">
      <header className="mb-6 border-b border-bip-border pb-4">
        <Link
          href={`/dashboard/clients/${client.id}`}
          className="mb-3 inline-flex items-center gap-1.5 text-xs font-medium text-bip-muted transition hover:text-bip-text"
        >
          <ArrowLeft size={14} /> Back to {client.account_name}
        </Link>
        <h1 className="text-2xl font-bold tracking-tight">Connections</h1>
        <p className="mt-1 text-sm text-bip-muted">
          {client.account_name}
          {norm(client.marketing_strategist) ? ` · ${client.marketing_strategist}` : ""}
        </p>
      </header>
      <div className="max-w-2xl">
        <ConnectionsTab data={data} onSaved={() => router.refresh()} />
      </div>
    </main>
  );
}
