import { createClient as createSupabaseClient, type SupabaseClient } from "@supabase/supabase-js";
import { guardedFetch } from "@/lib/data-integrity/server";
import { getSupabasePublicConfig } from "@/lib/env";

/**
 * A database client that reads as the person whose access token it holds, so
 * the database's rules apply to them (lib/auth/view-as.ts). auth.getUser()
 * answers with that person too, so every page that asks who is signed in gets
 * the person being viewed.
 */
export function createClientAs(accessToken: string): SupabaseClient {
  const { url, key } = getSupabasePublicConfig();
  const client = createSupabaseClient(url, key, {
    auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
    global: { fetch: guardedFetch, headers: { Authorization: `Bearer ${accessToken}` } },
  });
  const getUser = client.auth.getUser.bind(client.auth);
  client.auth.getUser = (jwt?: string) => getUser(jwt ?? accessToken);
  return client;
}
