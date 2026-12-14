import { NextResponse } from "next/server";
import { requireSignedIn } from "@/lib/auth/guard";
import { alertPeopleIds } from "@/lib/clients/tracking-sheet-sync";
import { createAdminClient } from "@/lib/supabase/admin";

/**
 * Closing an item in the Sheet issues box on Home. Admins and the sheet
 * keepers (the people ticked under "Who gets the emails" on the Team page)
 * see the box, so they are the ones who can close its items.
 *
 *   { kind: "issue",  id, status: "fixed" | "dismissed" }   a row a sheet read couldn't match
 *   { kind: "report", id, status: "fixed" | "dismissed" }   a "This looks wrong" report
 */

type Body = { kind?: unknown; id?: unknown; status?: unknown };

export async function POST(req: Request) {
  const auth = await requireSignedIn();
  if ("response" in auth) return auth.response;
  const by = auth.profile.email ?? auth.profile.id;

  let body: Body;
  try {
    body = (await req.json()) as Body;
  } catch {
    return NextResponse.json({ error: "Invalid request body" }, { status: 400 });
  }
  const id = Number(body.id);
  if ((body.kind !== "issue" && body.kind !== "report") || !Number.isInteger(id)) {
    return NextResponse.json({ error: "Say which issue or report." }, { status: 400 });
  }
  if (body.status !== "fixed" && body.status !== "dismissed") {
    return NextResponse.json({ error: "Say fixed or not needed." }, { status: 400 });
  }

  const admin = createAdminClient();
  try {
    const keepers = await alertPeopleIds(admin);
    if (auth.profile.role !== "admin" && !keepers.includes(auth.profile.id)) {
      return NextResponse.json({ error: "Only admins and the people who get the sheet emails can close these." }, { status: 403 });
    }
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Could not check who can close these." }, { status: 500 });
  }

  const table = body.kind === "issue" ? "sheet_issues" : "sheet_fix_requests";
  const { data, error } = await admin
    .from(table)
    .update({ status: body.status, closed_at: new Date().toISOString(), closed_by: by })
    .eq("id", id)
    .eq("status", "open")
    .select("id")
    .maybeSingle();
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  if (!data) return NextResponse.json({ error: "That one is already closed." }, { status: 404 });
  return NextResponse.json({ ok: true });
}
