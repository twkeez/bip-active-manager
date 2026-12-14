import type {
  AdsSignal,
  AdsSnapshot,
  MetaAdsSnapshot,
  BasecampThreadEvent,
  ClientRow,
  Ga4Signal,
  Ga4Snapshot,
  GbpReviewRow,
  GbpSnapshot,
  GscPageMetric,
  GscQueryMetric,
  GscSignal,
  GscSnapshot,
  LighthouseOccurrenceOverride,
  LighthouseSnapshot,
  SeoCrawlIssue,
  SeoCrawlSnapshot,
  SitemapSnapshot,
  SitemapUrlRow,
  SocialConnection,
  SocialDailySnapshot,
  SocialPostSnapshot,
  SocialSignal,
} from "@/lib/types/client";

export type ClientWorkspaceInitialData = {
  client: ClientRow;
  threadEvents: BasecampThreadEvent[];
  lighthouseSnapshot: LighthouseSnapshot | null;
  lighthouseOverrides: LighthouseOccurrenceOverride[];
  seoCrawlSnapshot: SeoCrawlSnapshot | null;
  seoCrawlIssues: SeoCrawlIssue[];
  gscSnapshot: GscSnapshot | null;
  gscSignals: GscSignal[];
  gscPageMetrics: GscPageMetric[];
  gscQueryMetrics: GscQueryMetric[];
  sitemapSnapshot: SitemapSnapshot | null;
  sitemapUrls: SitemapUrlRow[];
  socialConnections: SocialConnection[];
  socialDailySnapshots: SocialDailySnapshot[];
  socialPostSnapshots: SocialPostSnapshot[];
  socialSignals: SocialSignal[];
  adsSnapshot: AdsSnapshot | null;
  adsSignals: AdsSignal[];
  metaAdsSnapshot: MetaAdsSnapshot | null;
  ga4Snapshot: Ga4Snapshot | null;
  ga4Signals: Ga4Signal[];
  gbpSnapshot: GbpSnapshot | null;
  gbpReviews: GbpReviewRow[];
  hasDuplicateBasecampProjectId: boolean;
  /** What could not be read, or was read only in part (see load-client-workspace-data.ts). */
  readProblems: string[];
};
