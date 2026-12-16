import { NextResponse, type NextRequest } from "next/server";
import { createOwnClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  decodeViewAsCookie,
  encodeViewAsCookie,
  LEGACY_VIEW_AS_COOKIE,
  VIEW_AS_SESSION_COOKIE,
} from "@/lib/auth/view-as";
import { startViewAs, stopViewAs } from "@/lib/auth/view-as-session";

export const dynamic = "force-dynamic";

/** Starts (POST {userId}) or stops (DELETE) viewing BIP Control as someone else. Admins only. */

async function signedInAdmin() {
  const own = await createOwnClient();
  const {
    data: { user },
  } = await own.auth.getUser();
  if (!user) return { error: NextResponse.json({ error: "Sign in first." }, { status: 401 }) } as const;
  const { data: profile, error } = await own
    .from("profiles")
    .select("role, email")
    .eq("id", user.id)
    .maybeSingle<{ role: string | null; email: string | null }>();
  if (error) return { error: NextResponse.json({ error: `Couldn't check your access: ${error.message}` }, { status: 503 }) } as const;
  if (profile?.role !== "admin") return { error: NextResponse.json({ error: "Only admins can view as someone else." }, { status: 403 }) } as const;
  return { user: { id: user.id, email: profile.email ?? user.email ?? "" } } as const;
}

export async function POST(request: NextRequest) {
  const who = await signedInAdmin();
  if ("error" in who) return who.error;
  const body = (await request.json().catch(() => null)) as { userId?: unknown } | null;
  if (typeof body?.userId !== "string" || !body.userId) {
    return NextResponse.json({ error: "Pick a team member." }, { status: 400 });
  }

  const admin = createAdminClient();
  // A view already running is ended first, so only one is ever open.
  const previous = decodeViewAsCookie(request.cookies.get(VIEW_AS_SESSION_COOKIE)?.value);
  if (previous && previous.viewerId === who.user.id) await stopViewAs(admin, previous);

  try {
    const view = await startViewAs(admin, who.user, body.userId);
    const response = NextResponse.json({ name: view.name, expiresAt: view.expiresAt });
    response.cookies.set(VIEW_AS_SESSION_COOKIE, encodeViewAsCookie(view), {
      httpOnly: true,
      secure: true,
      sameSite: "lax",
      path: "/",
      expires: new Date(view.expiresAt),
    });
    response.cookies.set(LEGACY_VIEW_AS_COOKIE, "", { path: "/", maxAge: 0 });
    return response;
  } catch (error) {
    console.error("[view-as] start failed", error);
    const response = NextResponse.json({ error: error instanceof Error ? error.message : String(error) }, { status: 502 });
    response.cookies.set(VIEW_AS_SESSION_COOKIE, "", { path: "/", maxAge: 0 });
    return response;
  }
}

export async function DELETE(request: NextRequest) {
  const own = await createOwnClient();
  const {
    data: { user },
  } = await own.auth.getUser();
  const view = decodeViewAsCookie(request.cookies.get(VIEW_AS_SESSION_COOKIE)?.value);
  const problems = view && user && view.viewerId === user.id ? await stopViewAs(createAdminClient(), view) : [];
  if (problems.length) console.error("[view-as] stopped with problems", problems);
  const response = NextResponse.json({ stopped: true, problems });
  response.cookies.set(VIEW_AS_SESSION_COOKIE, "", { path: "/", maxAge: 0 });
  response.cookies.set(LEGACY_VIEW_AS_COOKIE, "", { path: "/", maxAge: 0 });
  return response;
}
