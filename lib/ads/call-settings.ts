import type { SupabaseClient } from "@supabase/supabase-js";
import { fetchAllRows } from "@/lib/data-integrity/fetch-all";
import { isSyncableAdsCustomerId } from "@/lib/ads/customer-id";
import { createSearchStreamContext, searchStream } from "@/lib/ads/google-ads-stream";

/**
 * A read-only look at each Google Ads account's call settings, to check what
 * "Leads" is made of before the snapshot says anything about call length
 * (Tom's policy: a call counts as a conversion at 30 seconds or more). Reads
 * only; changes nothing in Google Ads or the database.
 */

type Row = Record<string, Record<string, unknown> | undefined>;

export type CallConversionAction = {
  name: string;
  type: string;
  /** Counted in the account's Conversions column, which is what Leads shows. */
  countsAsLead: boolean;
  /** The shortest call that counts, for call actions; null when Google sets none. */
  callSeconds: number | null;
  /** This is the account's default action for calls from ads. */
  accountDefault: boolean;
};

export type AccountCallSettings = {
  clientId: number;
  client: string;
  error: string | null;
  callReporting: boolean | null;
  callConversionReporting: boolean | null;
  callActions: CallConversionAction[];
  /** Call assets that pick their own action, or turn call conversions off. */
  assetOverrides: { state: string; action: string | null }[];
  /** What the month's Leads (Conversions) were made of, by action. */
  monthLeads: { action: string; conversions: number }[];
};

const CALL_TYPES = new Set(["AD_CALL", "WEBSITE_CALL", "CLICK_TO_CALL", "GOOGLE_HOSTED", "STORE_CALL"]);

async function forAccount(client: { id: number; account_name: string; ads_customer_id: string }, start: string, end: string): Promise<AccountCallSettings> {
  const base = { clientId: client.id, client: client.account_name };
  try {
    const { ctx } = await createSearchStreamContext(client.ads_customer_id);
    const [settings] = await searchStream(
      ctx,
      "SELECT customer.call_reporting_setting.call_reporting_enabled, customer.call_reporting_setting.call_conversion_reporting_enabled, customer.call_reporting_setting.call_conversion_action FROM customer",
      (row) => ((row as unknown as Row).customer?.callReportingSetting ?? {}) as Record<string, unknown>,
    );
    const defaultAction = (settings?.callConversionAction as string | undefined) ?? null;
    const actions = await searchStream(
      ctx,
      "SELECT conversion_action.resource_name, conversion_action.name, conversion_action.type, conversion_action.include_in_conversions_metric, conversion_action.phone_call_duration_seconds FROM conversion_action WHERE conversion_action.status = 'ENABLED'",
      (row) => (row as unknown as Row).conversionAction ?? null,
    );
    const names = new Map(actions.map((a) => [String(a.resourceName), String(a.name)]));
    const callActions: CallConversionAction[] = actions
      .filter((a) => CALL_TYPES.has(String(a.type)) || String(a.resourceName) === defaultAction)
      .map((a) => ({
        name: String(a.name),
        type: String(a.type),
        countsAsLead: a.includeInConversionsMetric === true,
        callSeconds: a.phoneCallDurationSeconds == null ? null : Number(a.phoneCallDurationSeconds),
        accountDefault: String(a.resourceName) === defaultAction,
      }));
    const assets = await searchStream(
      ctx,
      "SELECT asset.call_asset.call_conversion_reporting_state, asset.call_asset.call_conversion_action FROM asset WHERE asset.type = 'CALL'",
      (row) => (((row as unknown as Row).asset?.callAsset ?? null) as Record<string, unknown> | null),
    );
    const assetOverrides = assets
      .map((a) => ({ state: String(a.callConversionReportingState ?? "UNSPECIFIED"), action: a.callConversionAction ? (names.get(String(a.callConversionAction)) ?? "another action") : null }))
      .filter((a) => a.state !== "USE_ACCOUNT_LEVEL_CALL_CONVERSION_ACTION");
    const month = await searchStream(
      ctx,
      `SELECT segments.conversion_action_name, metrics.conversions FROM customer WHERE segments.date BETWEEN '${start}' AND '${end}'`,
      (row) => {
        const r = row as unknown as Row;
        const conversions = Number(r.metrics?.conversions ?? 0);
        return conversions > 0 ? { action: String(r.segments?.conversionActionName ?? "Unnamed"), conversions } : null;
      },
    );
    return {
      ...base,
      error: null,
      callReporting: settings ? settings.callReportingEnabled === true : null,
      callConversionReporting: settings ? settings.callConversionReportingEnabled === true : null,
      callActions,
      assetOverrides,
      monthLeads: month.sort((a, b) => b.conversions - a.conversions),
    };
  } catch (error) {
    return { ...base, error: error instanceof Error ? error.message.slice(0, 300) : "Failed", callReporting: null, callConversionReporting: null, callActions: [], assetOverrides: [], monthLeads: [] };
  }
}

/** Every client with a Google Ads account, four accounts at a time. */
export async function loadCallSettings(admin: SupabaseClient, start: string, end: string): Promise<AccountCallSettings[]> {
  const clients = await fetchAllRows<{ id: number; account_name: string; ads_customer_id: string | null }>(
    (from, to) => admin.from("clients").select("id,account_name,ads_customer_id").order("id", { ascending: true }).range(from, to),
    "Clients with Google Ads",
  );
  const withAds = clients.filter((c): c is { id: number; account_name: string; ads_customer_id: string } => isSyncableAdsCustomerId(c.ads_customer_id));
  const results: AccountCallSettings[] = [];
  for (let i = 0; i < withAds.length; i += 4) {
    results.push(...(await Promise.all(withAds.slice(i, i + 4).map((c) => forAccount(c, start, end)))));
  }
  return results;
}
