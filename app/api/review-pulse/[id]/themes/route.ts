import { NextResponse } from "next/server";
import { requireAdminRole } from "@/lib/auth/guard";
import { runReviewThemes } from "@/lib/reviews/themes";
import { createAdminClient } from "@/lib/supabase/admin";

// "Refresh" on a practice's Review Pulse page: pull its newest reviews and
// summarise them again (about 7¢, a minute or two). Admins only.
export const maxDuration = 800;

export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireAdminRole();
  if ("response" in auth) return auth.response;
  const clientId = Number((await params).id);
  if (!Number.isInteger(clientId) || clientId <= 0) return NextResponse.json({ error: "Bad client id." }, { status: 400 });
  try {
    const run = await runReviewThemes(createAdminClient(), { clientIds: [clientId] });
    const r = run.results[0];
    if (!r) return NextResponse.json({ ok: false, error: "Not a reputation (ORM) client with a Google Place ID." }, { status: 404 });
    return NextResponse.json({ ok: r.ok, error: r.ok ? null : r.detail }, { status: r.ok ? 200 : 502 });
  } catch (error) {
    return NextResponse.json({ ok: false, error: error instanceof Error ? error.message : "Failed" }, { status: 500 });
  }
}
