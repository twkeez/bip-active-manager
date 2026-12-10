import { NextResponse } from "next/server";
import { requireAdminRole } from "@/lib/auth/guard";
import { checkOnePractice } from "@/lib/reviews/competitors";
import { createAdminClient } from "@/lib/supabase/admin";

// "Check again" on a practice's Review Pulse page: one Google Maps search,
// about 0.2¢. Admins only, like Review Pulse.
export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireAdminRole();
  if ("response" in auth) return auth.response;
  const clientId = Number((await params).id);
  if (!Number.isInteger(clientId) || clientId <= 0) return NextResponse.json({ error: "Bad client id." }, { status: 400 });
  const result = await checkOnePractice(createAdminClient(), clientId);
  return NextResponse.json(result, { status: result.ok ? 200 : 502 });
}
