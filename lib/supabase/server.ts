import { cache } from "react";
import { createServerClient } from "@supabase/ssr";
import type { SupabaseClient } from "@supabase/supabase-js";
import { cookies } from "next/headers";
import { guardedFetch } from "@/lib/data-integrity/server";
import { getSupabasePublicConfig } from "@/lib/env";
import { createClientAs } from "@/lib/supabase/as-user";
import { decodeViewAsCookie, VIEW_AS_SESSION_COOKIE, viewAsUsableBy, type ViewAsCookie } from "@/lib/auth/view-as";

/**
 * The signed-in person's own session, whatever they are viewing. Only the
 * View as plumbing needs this; everything else uses createClient.
 */
export async function createOwnClient() {
  const cookieStore = await cookies();
  const { url, key } = getSupabasePublicConfig();

  return createServerClient(url, key, {
    // Every read is checked for the silent 1000-row cap (lib/data-integrity).
    global: { fetch: guardedFetch },
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        try {
          cookiesToSet.forEach(({ name, value, options }) =>
            cookieStore.set(name, value, options),
          );
        } catch {
          // Called from a Server Component; middleware refreshes sessions.
        }
      },
    },
  });
}

export type ActiveViewAs = ViewAsCookie & { viewerName: string };

/**
 * The view an admin has started (lib/auth/view-as.ts), or null. Checked on
 * every request: the cookie must belong to the signed-in person, who must
 * still be an admin, and its token must not have expired.
 */
export const activeViewAs = cache(async (): Promise<ActiveViewAs | null> => {
  const cookieStore = await cookies();
  const value = decodeViewAsCookie(cookieStore.get(VIEW_AS_SESSION_COOKIE)?.value);
  if (!value) return null;
  const own = await createOwnClient();
  const {
    data: { user },
  } = await own.auth.getUser();
  if (!viewAsUsableBy(value, user?.id)) return null;
  const { data: profile } = await own
    .from("profiles")
    .select("role, full_name")
    .eq("id", user!.id)
    .maybeSingle<{ role: string | null; full_name: string | null }>();
  if (profile?.role !== "admin") return null;
  return { ...value, viewerName: profile.full_name ?? "" };
});

/**
 * The database client for this request. Normally the signed-in person's own
 * session; while an admin is viewing as someone, that person's (read-only:
 * proxy.ts refuses every change).
 */
export async function createClient(): Promise<SupabaseClient> {
  const view = await activeViewAs();
  if (view) return createClientAs(view.token);
  return createOwnClient();
}
