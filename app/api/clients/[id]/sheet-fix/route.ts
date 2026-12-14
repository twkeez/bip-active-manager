import { NextResponse } from "next/server";
import { requireSignedIn } from "@/lib/auth/guard";
import { sendSheetFixEmail } from "@/lib/clients/sheet-fix";
import { SHEET_LOCKED_FIELDS, type SheetField } from "@/lib/clients/tracking-sheet";
import { TRACKING_SQL } from "@/lib/clients/tracking-sheet-sync";
import { createAdminClient } from "@/lib/supabase/admin";

// "This looks wrong" on a client's services or hours (lib/clients/sheet-fix.ts).
// Anyone signed in who can open the client may report; the report is saved and
// emailed to the people ticked on the Team page. Nothing on the client changes.

type Body = { field?: unknown; suggested?: unknown; note?: unknown };

function text(value: unknown, max: number): string | null {
  if (value == null) return "";
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed.length > max ? null : trimmed;
}

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireSignedIn();
  if ("response" in auth) return auth.response;
  const { supabase, profile } = auth;

  const { id } = await params;
  const clientId = Number(id);
  if (!Number.isInteger(clientId) || clientId <= 0) return NextResponse.json({ error: "Invalid client" }, { status: 400 });

  let body: Body;
  try {
    body = (await req.json()) as Body;
  } catch {
    return NextResponse.json({ error: "Invalid request body" }, { status: 400 });
  }
  const field = body.field as SheetField;
  if (!SHEET_LOCKED_FIELDS.includes(field)) return NextResponse.json({ error: "Pick what looks wrong." }, { status: 400 });
  const suggested = text(body.suggested, 200);
  const note = text(body.note, 1000);
  if (suggested == null || note == null) return NextResponse.json({ error: "That's too long." }, { status: 400 });
  if (!suggested && !note) return NextResponse.json({ error: "Say what it should be, or add a note." }, { status: 400 });

  // Read through the caller's own access, so a client they can't open can't be reported.
  const { data: client, error: readError } = await supabase
    .from("clients")
    .select("id, account_name, seo, ppc, smm, orm, blog, total_package_hours, hours_for_strategist")
    .eq("id", clientId)
    .maybeSingle();
  if (readError) return NextResponse.json({ error: readError.message }, { status: 500 });
  if (!client) return NextResponse.json({ error: "No such client." }, { status: 404 });

  const raw = (client as Record<string, unknown>)[field];
  const sheetValue =
    field === "total_package_hours" || field === "hours_for_strategist"
      ? raw == null
        ? ""
        : String(Number(raw))
      : String(raw ?? "");
  const reportedBy = profile.full_name?.trim() || profile.email || "Someone";
  const clientName = (client as { account_name: string }).account_name;

  const admin = createAdminClient();
  const { data: saved, error: saveError } = await admin
    .from("sheet_fix_requests")
    .insert({
      client_id: clientId,
      field,
      sheet_value: sheetValue,
      suggested_value: suggested || null,
      note: note || null,
      requested_by: profile.id,
      requested_by_name: reportedBy,
    })
    .select("id")
    .single();
  if (saveError) {
    const missing = saveError.code === "42P01" || saveError.code === "PGRST205" || /does not exist|schema cache/.test(saveError.message);
    return NextResponse.json(
      { error: missing ? `This needs a database update first (${TRACKING_SQL}).` : saveError.message },
      { status: missing ? 409 : 500 },
    );
  }

  const displayValue =
    field === "total_package_hours" || field === "hours_for_strategist"
      ? sheetValue || "none"
      : sheetValue && sheetValue.toUpperCase() !== "N"
        ? sheetValue
        : "off";
  try {
    const to = await sendSheetFixEmail(admin, {
      clientId,
      clientName,
      field,
      sheetValue: displayValue,
      suggested: suggested ?? "",
      note: note ?? "",
      reportedBy,
    });
    await admin.from("sheet_fix_requests").update({ emailed_to: to, emailed_at: new Date().toISOString() }).eq("id", saved.id);
    return NextResponse.json({ ok: true, emailed: true });
  } catch (error) {
    const message = error instanceof Error ? error.message : "The email didn't send.";
    await admin.from("sheet_fix_requests").update({ email_error: message }).eq("id", saved.id);
    // Saved, so it still shows on the Team page; say the email part failed.
    return NextResponse.json({ ok: true, emailed: false, emailError: message });
  }
}
