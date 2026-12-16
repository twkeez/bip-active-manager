import { createClient as createSupabaseClient, type SupabaseClient } from "@supabase/supabase-js";
import { getSupabasePublicConfig } from "@/lib/env";
import type { ViewAsCookie } from "@/lib/auth/view-as";

/**
 * Starting and stopping a View as session (lib/auth/view-as.ts). The caller
 * has already checked that the person asking is an admin.
 *
 * A session for the other person is made on the server: a one-time sign-in
 * link is generated (nothing is emailed) and used at once, so no password is
 * needed and the other person is never asked or told. Their own sign-ins are
 * untouched. Stopping revokes just this session.
 */

export const VIEW_AS_LOG_MISSING =
  "View as needs its database step first (database-step-view-as.sql), so each view can be logged.";

type Viewer = { id: string; email: string };

export async function startViewAs(admin: SupabaseClient, viewer: Viewer, targetId: string): Promise<ViewAsCookie> {
  if (targetId === viewer.id) throw new Error("That's you. Pick someone else to view as.");

  const { data: target, error: targetError } = await admin
    .from("profiles")
    .select("id, email, full_name")
    .eq("id", targetId)
    .maybeSingle<{ id: string; email: string | null; full_name: string | null }>();
  if (targetError) throw new Error(`Couldn't read that team member: ${targetError.message}`);
  if (!target?.email) throw new Error("No team member with that ID.");

  const link = await admin.auth.admin.generateLink({ type: "magiclink", email: target.email });
  const tokenHash = link.data?.properties?.hashed_token;
  if (link.error || !tokenHash) {
    throw new Error(`Couldn't start a session as ${target.full_name ?? target.email}: ${link.error?.message ?? "no sign-in token came back"}`);
  }

  const { url, key } = getSupabasePublicConfig();
  const anon = createSupabaseClient(url, key, {
    auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
  });
  const verified = await anon.auth.verifyOtp({ token_hash: tokenHash, type: "magiclink" });
  const session = verified.data?.session;
  if (verified.error || !session) {
    throw new Error(`Couldn't start a session as ${target.full_name ?? target.email}: ${verified.error?.message ?? "no session came back"}`);
  }
  if (session.user.id !== target.id) {
    await admin.auth.admin.signOut(session.access_token, "local");
    throw new Error("The session that came back was for someone else, so it was ended.");
  }

  const { data: logRow, error: logError } = await admin
    .from("view_as_log")
    .insert({ viewer_id: viewer.id, viewer_email: viewer.email, viewed_id: target.id, viewed_email: target.email })
    .select("id")
    .single<{ id: number }>();
  if (logError) {
    await admin.auth.admin.signOut(session.access_token, "local");
    throw new Error(logError.code === "42P01" ? VIEW_AS_LOG_MISSING : `Couldn't log the view, so it wasn't started: ${logError.message}`);
  }

  return {
    token: session.access_token,
    userId: target.id,
    name: target.full_name || target.email,
    viewerId: viewer.id,
    logId: logRow.id,
    expiresAt: (session.expires_at ?? Math.floor(Date.now() / 1000) + 3600) * 1000,
  };
}

/** Ends the session and closes its log row. Reports problems instead of hiding them. */
export async function stopViewAs(admin: SupabaseClient, view: ViewAsCookie): Promise<string[]> {
  const problems: string[] = [];
  const signOut = await admin.auth.admin.signOut(view.token, "local");
  // An expired token can't be revoked, and doesn't need to be.
  if (signOut.error && view.expiresAt > Date.now()) problems.push(`The session as ${view.name} couldn't be ended: ${signOut.error.message}`);
  if (view.logId != null) {
    const { error } = await admin.from("view_as_log").update({ ended_at: new Date().toISOString() }).eq("id", view.logId);
    if (error) problems.push(`The log couldn't record the stop: ${error.message}`);
  }
  return problems;
}
