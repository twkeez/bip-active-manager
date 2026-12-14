"use client";

import { useState, useCallback } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, Loader2, Plus, RefreshCw, Trash2, Save } from "lucide-react";
import ReportPreview from "@/components/reports/report-preview";
import ReportConfigEditor from "@/components/reports/report-config-editor";
import SummaryPanel from "@/components/reports/summary-panel";
import { clientSummary, type LoadedMonthSummary, type MonthSummary } from "@/lib/reporting/month-summary";
import type { MonthKey } from "@/lib/reporting/monthly";
import type { ClientReportModel } from "@/lib/reporting/types";
import type { ReportDraft } from "@/lib/reporting/draft-types";
import type { ReportConfig } from "@/lib/reporting/report-config-types";
import { SECTION_LABELS } from "@/lib/reporting/report-config-types";

type ManagedKeyword = {
  id: number;
  keyword: string;
  tag: string | null;
  priority: number;
  isActive: boolean;
};

type SyncTimestamps = {
  gsc: string | null;
  ads: string | null;
  ga4: string | null;
  social: string | null;
  gbp: string | null;
};

type Tab = "sync" | "layout" | "keywords" | "narrative";

type Props = {
  report: ClientReportModel;
  clientId: number;
  initialConfig: ReportConfig;
  initialDraft: ReportDraft | null;
  /** The report month being worked on, and its saved summary. */
  month: MonthKey;
  initialSummary: LoadedMonthSummary;
  initialKeywords: ManagedKeyword[];
  syncTimestamps: SyncTimestamps;
  /** Why a channel can't be synced (e.g. Search Console not connected), shown under it. */
  syncNotes?: Partial<Record<keyof SyncTimestamps, string | null>>;
  backHref?: string | null;
  /** What the back link says, e.g. "Back to cockpit". */
  backLabel?: string;
};

function timeAgo(iso: string | null): string {
  if (!iso) return "Never";
  const diffMs = Date.now() - new Date(iso).getTime();
  const diffMins = Math.floor(diffMs / 60000);
  if (diffMins < 2) return "Just now";
  if (diffMins < 60) return `${diffMins}m ago`;
  const diffHrs = Math.floor(diffMins / 60);
  if (diffHrs < 24) return `${diffHrs}h ago`;
  const diffDays = Math.floor(diffHrs / 24);
  return `${diffDays}d ago`;
}

function freshnessColor(iso: string | null): string {
  if (!iso) return "bg-gray-300";
  const diffHrs = (Date.now() - new Date(iso).getTime()) / 3600000;
  if (diffHrs < 25) return "bg-emerald-400";
  if (diffHrs < 72) return "bg-amber-400";
  return "bg-red-400";
}

export default function ClientReportWorkspace({
  report,
  clientId,
  initialConfig,
  initialDraft,
  month,
  initialSummary,
  initialKeywords,
  syncTimestamps,
  syncNotes = {},
  backHref,
  backLabel = "Back to cockpit",
}: Props) {
  const router = useRouter();
  const [activeTab, setActiveTab] = useState<Tab>("sync");

  // ── Layout config ──────────────────────────────────────────────────────────
  const [layoutConfig, setLayoutConfig] = useState<ReportConfig>(initialConfig);
  const [savingLayout, setSavingLayout] = useState(false);

  async function saveLayout() {
    setSavingLayout(true);
    try {
      await fetch("/api/reporting/client-config", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ clientId, config: layoutConfig }),
      });
    } finally {
      setSavingLayout(false);
    }
  }

  // ── Draft / Narrative ──────────────────────────────────────────────────────
  // The stored period the Google numbers cover: "November 2026", or a quarter
  // for a quarterly client (lib/reporting/periods/stored-report.ts).
  const windowLabel = report.reportingWindowLabel;
  // The month's summary: only an approved one is shown on the report.
  const [savedSummary, setSavedSummary] = useState<MonthSummary | null>(
    initialSummary.available ? initialSummary.summary : null,
  );
  const approved = clientSummary(savedSummary);
  const [sectionComments, setSectionComments] = useState<Record<string, string>>(
    initialDraft?.section_comments ?? {},
  );
  const [savingDraft, setSavingDraft] = useState(false);
  const [notesError, setNotesError] = useState<string | null>(null);

  const builtDraft: ReportDraft | null = {
    id: initialDraft?.id ?? "",
    client_id: clientId,
    window_label: windowLabel,
    narrative: approved?.summary || null,
    section_visibility: {},
    kpi_overrides: initialDraft?.kpi_overrides ?? {},
    section_comments: sectionComments,
    created_at: initialDraft?.created_at ?? new Date().toISOString(),
    updated_at: new Date().toISOString(),
  };

  async function saveDraft() {
    setSavingDraft(true);
    setNotesError(null);
    try {
      const res = await fetch(`/api/reports/${clientId}/draft`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          window_label: windowLabel,
          // The old per-client intro is kept as it was; the month's summary replaces it.
          narrative: initialDraft?.narrative ?? null,
          section_visibility: {},
          kpi_overrides: initialDraft?.kpi_overrides ?? {},
          section_comments: sectionComments,
        }),
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        setNotesError(body.error ?? `Could not save the notes (${res.status}).`);
      }
    } catch (caught) {
      setNotesError(`Could not save the notes: ${(caught as Error).message}`);
    } finally {
      setSavingDraft(false);
    }
  }

  // ── Keywords ───────────────────────────────────────────────────────────────
  const [keywords, setKeywords] = useState<ManagedKeyword[]>(initialKeywords);
  const [newKeyword, setNewKeyword] = useState("");
  const [newTag, setNewTag] = useState("");
  const [addingKeyword, setAddingKeyword] = useState(false);
  const [removingId, setRemovingId] = useState<number | null>(null);
  const [keywordError, setKeywordError] = useState<string | null>(null);

  type KeywordRow = { id: number; keyword: string; tag: string | null; priority: number; is_active?: boolean; isActive?: boolean };

  function mapKeywordRows(rows: KeywordRow[]): ManagedKeyword[] {
    return rows.map((r) => ({
      id: r.id,
      keyword: r.keyword,
      tag: r.tag,
      priority: r.priority,
      isActive: r.is_active ?? r.isActive ?? true,
    }));
  }

  async function addKeyword() {
    const kw = newKeyword.trim();
    if (!kw) return;
    setAddingKeyword(true);
    setKeywordError(null);
    try {
      const res = await fetch("/api/reporting/keywords", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          clientId,
          upserts: [{ keyword: kw, tag: newTag.trim() || null, priority: 50, isActive: true }],
        }),
      });
      const json = (await res.json()) as { rows?: KeywordRow[]; error?: string };
      if (!res.ok || json.error) {
        setKeywordError(json.error ?? "Failed to add keyword");
        return;
      }
      if (json.rows) setKeywords(mapKeywordRows(json.rows));
      setNewKeyword("");
      setNewTag("");
    } catch {
      setKeywordError("Network error — please try again");
    } finally {
      setAddingKeyword(false);
    }
  }

  async function removeKeyword(id: number) {
    setRemovingId(id);
    setKeywordError(null);
    try {
      const res = await fetch("/api/reporting/keywords", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ clientId, deleteIds: [id] }),
      });
      const json = (await res.json()) as { rows?: KeywordRow[]; error?: string };
      if (!res.ok || json.error) {
        setKeywordError(json.error ?? "Failed to remove keyword");
        return;
      }
      if (json.rows) setKeywords(mapKeywordRows(json.rows));
    } catch {
      setKeywordError("Network error — please try again");
    } finally {
      setRemovingId(null);
    }
  }

  // ── Sync ───────────────────────────────────────────────────────────────────
  const [syncing, setSyncing] = useState<Record<string, boolean>>({});
  const [syncErrors, setSyncErrors] = useState<Record<string, string>>({});

  const syncChannel = useCallback(
    async (channel: "gsc" | "ads" | "ga4" | "social" | "gbp") => {
      const endpoints: Record<string, string> = {
        gsc: "/api/seo/search-console/sync",
        ads: "/api/ads/sync",
        ga4: "/api/ga4/sync",
        social: "/api/social/sync",
        gbp: "/api/gbp/sync",
      };
      setSyncing((s) => ({ ...s, [channel]: true }));
      setSyncErrors((e) => { const next = { ...e }; delete next[channel]; return next; });
      try {
        const res = await fetch(endpoints[channel], {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ clientId }),
        });
        if (!res.ok) {
          const json = (await res.json()) as { error?: string };
          throw new Error(json.error ?? `Sync failed (${res.status})`);
        }
        router.refresh();
      } catch (e) {
        setSyncErrors((prev) => ({
          ...prev,
          [channel]: e instanceof Error ? e.message : "Sync failed",
        }));
      } finally {
        setSyncing((s) => ({ ...s, [channel]: false }));
      }
    },
    [clientId, router],
  );

  // ── Render ─────────────────────────────────────────────────────────────────

  const tabs: Array<{ id: Tab; label: string }> = [
    { id: "sync", label: "Sync" },
    { id: "layout", label: "Layout" },
    { id: "keywords", label: "Keywords" },
    { id: "narrative", label: "Summary" },
  ];

  const visibleSectionKeys = layoutConfig.sections
    .filter((s) => s.visible)
    .map((s) => s.key);

  return (
    <div className="flex flex-1 min-h-0 overflow-hidden">
      {/* ── Left panel ── */}
      <div className="w-80 shrink-0 border-r border-gray-200 bg-white flex flex-col overflow-hidden">
        {/* Back link */}
        {backHref && (
          <div className="shrink-0 border-b border-gray-100 px-3 py-2">
            <Link
              href={backHref}
              className="inline-flex items-center gap-1.5 text-xs text-gray-500 hover:text-gray-800 transition-colors"
            >
              <ArrowLeft size={12} /> {backLabel}
            </Link>
          </div>
        )}
        {/* Tab bar */}
        <div className="flex border-b border-gray-200 shrink-0">
          {tabs.map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`flex-1 py-3 text-xs font-medium transition-colors ${
                activeTab === tab.id
                  ? "border-b-2 border-blue-600 text-blue-700"
                  : "text-gray-500 hover:text-gray-700"
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {/* Tab content */}
        <div className="flex-1 overflow-y-auto">
          {activeTab === "sync" && (
            <SyncPanel
              syncTimestamps={syncTimestamps}
              syncNotes={syncNotes}
              syncing={syncing}
              syncErrors={syncErrors}
              onSync={syncChannel}
            />
          )}
          {activeTab === "layout" && (
            <div className="p-4">
              <ReportConfigEditor
                config={layoutConfig}
                onChange={setLayoutConfig}
                saving={savingLayout}
                onSave={() => void saveLayout()}
              />
            </div>
          )}
          {activeTab === "keywords" && (
            <KeywordsPanel
              keywords={keywords}
              newKeyword={newKeyword}
              newTag={newTag}
              addingKeyword={addingKeyword}
              removingId={removingId}
              error={keywordError}
              onNewKeywordChange={setNewKeyword}
              onNewTagChange={setNewTag}
              onAdd={() => void addKeyword()}
              onRemove={(id) => void removeKeyword(id)}
            />
          )}
          {activeTab === "narrative" && (
            <NarrativePanel
              windowLabel={windowLabel}
              comparisonLabel={report.comparisonLabel}
              summary={
                <SummaryPanel
                  clientId={clientId}
                  month={month}
                  loaded={initialSummary}
                  legacyNarrative={initialDraft?.narrative ?? null}
                  onSaved={setSavedSummary}
                />
              }
              sectionComments={sectionComments}
              visibleSectionKeys={visibleSectionKeys}
              savingDraft={savingDraft}
              notesError={notesError}
              onSectionCommentChange={(key, val) =>
                setSectionComments((prev) => ({ ...prev, [key]: val }))
              }
              onSave={() => void saveDraft()}
            />
          )}
        </div>
      </div>

      {/* ── Right panel — live preview ── */}
      <div className="flex-1 overflow-y-auto bg-gray-50">
        <ReportPreview report={report} config={layoutConfig} draft={builtDraft} month={month} nextSteps={approved?.recommendations ?? []} />
      </div>
    </div>
  );
}

// ── Sub-panels ─────────────────────────────────────────────────────────────

function SyncPanel({
  syncTimestamps,
  syncNotes,
  syncing,
  syncErrors,
  onSync,
}: {
  syncTimestamps: SyncTimestamps;
  syncNotes: Partial<Record<keyof SyncTimestamps, string | null>>;
  syncing: Record<string, boolean>;
  syncErrors: Record<string, string>;
  onSync: (ch: "gsc" | "ads" | "ga4" | "social" | "gbp") => void;
}) {
  const channels: Array<{
    id: "gsc" | "ads" | "ga4" | "social" | "gbp";
    label: string;
    description: string;
  }> = [
    { id: "gsc", label: "Search Console", description: "Organic rankings & clicks" },
    { id: "ads", label: "Google Ads", description: "Ad spend & conversions" },
    { id: "ga4", label: "Google Analytics", description: "Sessions, users & engagement" },
    { id: "social", label: "Social Media", description: "Facebook & Instagram" },
    { id: "gbp", label: "Google Business", description: "Reviews & local metrics" },
  ];

  return (
    <div className="p-4 space-y-3">
      <p className="text-xs text-gray-400 mb-4">
        Pull fresh data from each connected channel. After syncing, the preview updates automatically.
      </p>
      {channels.map((ch) => {
        const ts = syncTimestamps[ch.id];
        const isLoading = syncing[ch.id];
        const error = syncErrors[ch.id];
        return (
          <div key={ch.id} className="rounded-lg border border-gray-200 p-3">
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-start gap-2 min-w-0">
                <span
                  className={`mt-1 shrink-0 h-2 w-2 rounded-full ${freshnessColor(ts)}`}
                />
                <div className="min-w-0">
                  <p className="text-xs font-medium text-gray-800">{ch.label}</p>
                  <p className="text-[10px] text-gray-400">{ch.description}</p>
                  <p className="text-[10px] text-gray-500 mt-0.5">
                    Last synced: {timeAgo(ts)}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => onSync(ch.id)}
                disabled={isLoading}
                className="shrink-0 inline-flex items-center gap-1 rounded-md border border-gray-200 px-2.5 py-1.5 text-[11px] font-medium text-gray-600 hover:border-blue-300 hover:text-blue-600 disabled:opacity-50 transition-colors"
              >
                {isLoading ? (
                  <Loader2 size={11} className="animate-spin" />
                ) : (
                  <RefreshCw size={11} />
                )}
                Sync
              </button>
            </div>
            {syncNotes[ch.id] && !error && (
              <p className="mt-2 rounded bg-amber-50 px-2 py-1 text-[10px] text-amber-800">{syncNotes[ch.id]}</p>
            )}
            {error && (
              <p className="mt-2 rounded bg-red-50 px-2 py-1 text-[10px] text-red-600">
                {error}
              </p>
            )}
          </div>
        );
      })}
    </div>
  );
}

function KeywordsPanel({
  keywords,
  newKeyword,
  newTag,
  addingKeyword,
  removingId,
  error,
  onNewKeywordChange,
  onNewTagChange,
  onAdd,
  onRemove,
}: {
  keywords: ManagedKeyword[];
  newKeyword: string;
  newTag: string;
  addingKeyword: boolean;
  removingId: number | null;
  error: string | null;
  onNewKeywordChange: (v: string) => void;
  onNewTagChange: (v: string) => void;
  onAdd: () => void;
  onRemove: (id: number) => void;
}) {
  return (
    <div className="p-4 space-y-4">
      <p className="text-xs text-gray-400">
        Track keyword rankings in the report. Data updates each time you sync Search Console.
      </p>
      {error && (
        <p className="rounded-md bg-red-50 px-3 py-2 text-xs text-red-600">{error}</p>
      )}

      {/* Add keyword form */}
      <div className="space-y-2">
        <input
          type="text"
          value={newKeyword}
          onChange={(e) => onNewKeywordChange(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && onAdd()}
          placeholder="e.g. veterinary clinic near me"
          className="w-full rounded-lg border border-gray-200 px-3 py-2 text-xs text-gray-800 placeholder-gray-400 focus:border-blue-400 focus:outline-none"
        />
        <div className="flex gap-2">
          <input
            type="text"
            value={newTag}
            onChange={(e) => onNewTagChange(e.target.value)}
            placeholder="Tag (optional)"
            className="flex-1 rounded-lg border border-gray-200 px-3 py-2 text-xs text-gray-800 placeholder-gray-400 focus:border-blue-400 focus:outline-none"
          />
          <button
            type="button"
            onClick={onAdd}
            disabled={!newKeyword.trim() || addingKeyword}
            className="inline-flex items-center gap-1 rounded-lg bg-blue-600 px-3 py-2 text-xs font-medium text-white disabled:opacity-50 hover:bg-blue-700 transition-colors"
          >
            {addingKeyword ? <Loader2 size={11} className="animate-spin" /> : <Plus size={11} />}
            Add
          </button>
        </div>
      </div>

      {/* Keyword list */}
      {keywords.length === 0 ? (
        <p className="text-center text-xs text-gray-400 py-6">No keywords tracked yet.</p>
      ) : (
        <div className="space-y-1">
          {keywords.map((kw) => (
            <div
              key={kw.id}
              className="flex items-center justify-between gap-2 rounded-lg border border-gray-100 bg-gray-50 px-3 py-2"
            >
              <div className="min-w-0">
                <p className="text-xs font-medium text-gray-800 truncate">{kw.keyword}</p>
                {kw.tag && (
                  <p className="text-[10px] text-gray-400">{kw.tag}</p>
                )}
              </div>
              <button
                type="button"
                onClick={() => onRemove(kw.id)}
                disabled={removingId === kw.id}
                className="shrink-0 text-gray-300 hover:text-red-400 disabled:opacity-50 transition-colors"
              >
                {removingId === kw.id ? (
                  <Loader2 size={12} className="animate-spin" />
                ) : (
                  <Trash2 size={12} />
                )}
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function NarrativePanel({
  windowLabel,
  comparisonLabel,
  summary,
  sectionComments,
  visibleSectionKeys,
  savingDraft,
  notesError,
  onSectionCommentChange,
  onSave,
}: {
  windowLabel: string;
  comparisonLabel: string;
  summary: React.ReactNode;
  sectionComments: Record<string, string>;
  visibleSectionKeys: string[];
  savingDraft: boolean;
  notesError: string | null;
  onSectionCommentChange: (key: string, val: string) => void;
  onSave: () => void;
}) {
  return (
    <div className="p-4 space-y-5">
      {/* Reporting window */}
      <div>
        <p className="block text-[10px] font-medium uppercase tracking-wider text-gray-400 mb-1.5">
          Reporting Window
        </p>
        <p className="text-xs text-gray-800">{windowLabel}</p>
        <p className="mt-1 text-[10px] text-gray-400">
          Google Analytics, Search Console and Google Ads cover this whole period, pulled once after it
          closed, compared with {comparisonLabel}. Social covers the same month or quarter. Rankings and reviews show their latest reading.
        </p>
      </div>

      {summary}

      {/* Per-section comments */}
      {visibleSectionKeys.length > 0 && (
        <div className="space-y-3 border-t border-gray-100 pt-4">
          <p className="text-[10px] font-medium uppercase tracking-wider text-gray-400">
            Section Notes
          </p>
          {visibleSectionKeys.map((key) => (
            <div key={key}>
              <label className="block text-[10px] text-gray-500 mb-1">
                {SECTION_LABELS[key] ?? key}
              </label>
              <textarea
                value={sectionComments[key] ?? ""}
                onChange={(e) => onSectionCommentChange(key, e.target.value)}
                rows={2}
                placeholder="Add a note below this section…"
                className="w-full rounded-lg border border-gray-200 px-3 py-2 text-xs text-gray-800 placeholder-gray-400 focus:border-blue-400 focus:outline-none resize-none"
              />
            </div>
          ))}
          {notesError && <p className="rounded-md bg-red-50 px-2.5 py-1.5 text-[11px] text-red-700">{notesError}</p>}
          <button
            type="button"
            onClick={onSave}
            disabled={savingDraft}
            className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg border border-gray-200 px-4 py-2 text-xs font-medium text-gray-700 disabled:opacity-50 hover:bg-gray-50 transition-colors"
          >
            {savingDraft ? <Loader2 size={12} className="animate-spin" /> : <Save size={12} />}
            Save section notes
          </button>
        </div>
      )}
    </div>
  );
}
