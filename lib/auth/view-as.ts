/**
 * VIEW AS: an admin sees BIP Control exactly as another team member does.
 *
 * Starting a view (app/api/view-as/route.ts) signs in a short session as that
 * person on the server and keeps its access token in an httpOnly cookie in the
 * admin's browser. While the cookie holds, createClient (lib/supabase/server.ts)
 * reads with that token, so the database's own rules decide what shows: their
 * clients, their sidebar, their Home and Client Watch. proxy.ts checks their
 * section access, not the admin's.
 *
 * It is read-only. proxy.ts refuses every request that could change anything
 * (anything but GET and HEAD) except stopping the view, so nothing is ever
 * saved under the other person's name.
 *
 * The cookie only works for the admin who started it, and only while they are
 * still an admin; it ends when the session token expires (about an hour).
 * Every start is logged in view_as_log.
 *
 * Pure helpers only here, safe for proxy.ts and tests.
 */

export const VIEW_AS_SESSION_COOKIE = "bip-view-as-session";

/** The old "View as strategist" cookie, cleared wherever a view starts or stops. */
export const LEGACY_VIEW_AS_COOKIE = "bip-view-as";

export type ViewAsCookie = {
  /** The viewed person's access token. */
  token: string;
  /** Who is being viewed. */
  userId: string;
  name: string;
  /** The admin who started it; the cookie works for nobody else. */
  viewerId: string;
  /** view_as_log row, to fill ended_at on stop. */
  logId: number | null;
  /** Milliseconds since the epoch. */
  expiresAt: number;
};

export function encodeViewAsCookie(value: ViewAsCookie): string {
  return Buffer.from(JSON.stringify(value), "utf8").toString("base64url");
}

/** Null for anything that isn't a well-formed cookie of ours. */
export function decodeViewAsCookie(raw: string | undefined | null): ViewAsCookie | null {
  if (!raw) return null;
  try {
    const value = JSON.parse(Buffer.from(raw, "base64url").toString("utf8")) as Partial<ViewAsCookie>;
    if (
      typeof value.token !== "string" ||
      typeof value.userId !== "string" ||
      typeof value.name !== "string" ||
      typeof value.viewerId !== "string" ||
      typeof value.expiresAt !== "number" ||
      !(value.logId === null || typeof value.logId === "number")
    ) {
      return null;
    }
    return value as ViewAsCookie;
  } catch {
    return null;
  }
}

/** A minute's margin, so a page never starts on a token about to lapse. */
export function viewAsExpired(value: ViewAsCookie, now = Date.now()): boolean {
  return value.expiresAt - 60_000 <= now;
}

/** True when this cookie may be used for the signed-in person. */
export function viewAsUsableBy(value: ViewAsCookie | null, signedInUserId: string | null | undefined, now = Date.now()): value is ViewAsCookie {
  return value !== null && !!signedInUserId && value.viewerId === signedInUserId && !viewAsExpired(value, now);
}

export const VIEW_AS_READ_ONLY_MESSAGE =
  "You're viewing BIP Control as someone else, so nothing can be saved. Stop viewing to make changes.";

/**
 * While viewing, only reading is allowed. Stopping the view, and the sign-in
 * pages, stay open. Connecting an account (the OAuth steps) and the scheduled
 * jobs save on a GET, so they are refused too.
 */
export function viewAsAllows(method: string, pathname: string): boolean {
  if (pathname.includes("/oauth/") || pathname.startsWith("/api/cron/")) return false;
  if (method === "GET" || method === "HEAD") return true;
  return pathname === "/api/view-as" || pathname.startsWith("/auth/");
}
