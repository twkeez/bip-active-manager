import { NextResponse } from "next/server";
import { requireAdminRole } from "@/lib/auth/guard";
import { SHEET_NAME_SQL } from "@/lib/clients/sheet-strategists";
import { createAdminClient } from "@/lib/supabase/admin";

// Saves the name one person goes by in the Master Sheet's Strategist column
// (lib/clients/sheet-strategists.ts). Empty clears it, which means "use the
// first word of their name". Takes effect at the next sheet refresh.

type Body = { userId?: string; sheetName?: unknown };

export async function POST(req: Request) {
  const auth = await requireAdminRole();
  if ("response" in auth) return auth.response;

  let body: Body;
  try {
    body = (await req.json()) as Body;
  } catch {
    return NextResponse.json({ error: "Invalid request body" }, { status: 400 });
  }

  const userId = (body.userId ?? "").trim();
  if (!userId) return NextResponse.json({ error: "Missing user id" }, { status: 400 });
  if (body.sheetName != null && typeof body.sheetName !== "string") {
    return NextResponse.json({ error: "The name must be text." }, { status: 400 });
  }
  const sheetName = (body.sheetName ?? "").trim();
  if (/[/&,+]/.test(sheetName)) {
    return NextResponse.json(
      { error: "Use one name, without / & , or +. The sheet uses those to name two people." },
      { status: 400 },
    );
  }
  if (sheetName.length > 60) return NextResponse.json({ error: "That name is too long." }, { status: 400 });

  const admin = createAdminClient();
  const { data, error } = await admin
    .from("profiles")
    .update({ sheet_name: sheetName || null })
    .eq("id", userId)
    .select("id")
    .maybeSingle();
  if (error) {
    const missing = error.code === "42703" || /sheet_name/.test(error.message);
    return NextResponse.json(
      { error: missing ? `This needs a database update first (${SHEET_NAME_SQL}).` : error.message },
      { status: missing ? 409 : 500 },
    );
  }
  if (!data) return NextResponse.json({ error: "No such person." }, { status: 404 });

  return NextResponse.json({ ok: true, userId, sheetName: sheetName || null });
}
