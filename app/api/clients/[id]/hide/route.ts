import { NextResponse } from "next/server";
import { requireAdminRole } from "@/lib/auth/guard";
import { createAdminClient } from "@/lib/supabase/admin";

/**
 * Hide a client, or bring it back. Admins only. Nothing is deleted: hiding
 * stamps hidden_at and hidden_by, and bringing it back clears them.
 *
 *   POST { hidden: true }    hide
 *   POST { hidden: false }   bring back
 */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireAdminRole();
  if ("response" in auth) return auth.response;

  const id = Number((await params).id);
  if (!Number.isInteger(id)) return NextResponse.json({ error: "Say which client." }, { status: 400 });

  let body: { hidden?: unknown };
  try {
    body = (await req.json()) as { hidden?: unknown };
  } catch {
    return NextResponse.json({ error: "Invalid request body" }, { status: 400 });
  }
  if (typeof body.hidden !== "boolean") {
    return NextResponse.json({ error: "Say hide or bring back." }, { status: 400 });
  }

  const update = body.hidden
    ? { hidden_at: new Date().toISOString(), hidden_by: auth.profile.email ?? auth.profile.id }
    : { hidden_at: null, hidden_by: null };
  const { data, error } = await createAdminClient()
    .from("clients")
    .update(update)
    .eq("id", id)
    .select("id,account_name")
    .maybeSingle();
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  if (!data) return NextResponse.json({ error: "No client with that id." }, { status: 404 });
  return NextResponse.json({ ok: true, name: (data as { account_name: string }).account_name });
}
