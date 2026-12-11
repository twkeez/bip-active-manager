import { ACCOUNT_STATUS_MIGRATION, isAccountStatus } from "@/lib/clients/account-status";
import { profilePatch } from "@/lib/clients/practice-profile";
import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { syncOnboardingItemsToServices } from "@/lib/clients/onboarding";
import { changedPlanFields, PLAN_FIELDS } from "@/lib/clients/plan-fields";
import { isAdmin } from "@/lib/auth/require-admin";

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const params = await context.params;
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const clientId = Number(params.id);
  if (!Number.isInteger(clientId) || clientId <= 0) {
    return NextResponse.json({ error: "Invalid client ID" }, { status: 400 });
  }

  const { data: clientRow, error: fetchError } = await supabase
    .from("clients")
    .select("id,account_name")
    .eq("id", clientId)
    .maybeSingle();

  if (fetchError) {
    return NextResponse.json({ error: fetchError.message }, { status: 500 });
  }
  if (!clientRow) {
    return NextResponse.json({ error: "Client not found" }, { status: 404 });
  }

  const { error: deleteError } = await supabase.from("clients").delete().eq("id", clientId);
  if (deleteError) {
    return NextResponse.json({ error: deleteError.message }, { status: 500 });
  }

  return NextResponse.json({
    ok: true,
    id: clientId,
    accountName: clientRow.account_name,
  });
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const params = await context.params;
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const clientId = Number(params.id);
  if (!Number.isInteger(clientId) || clientId <= 0) {
    return NextResponse.json({ error: "Invalid client ID" }, { status: 400 });
  }

  let body: Record<string, string | number | boolean | null>;
  try {
    body = (await request.json()) as Record<string, string | number | boolean | null>;
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const allowed = [
    "ads_customer_id",
    "meta_ad_account_id",
    "sc_url",
    "ga4_property_id",
    "ga4_id",
    "gtm_container_id",
    "google_place_id",
    "basecamp_project_id",
    "harvest_project_id",
    "harvest_client_id",
    "website",
    "public_name",
    "contact_name",
    "contact_email",
    "shared_drive_url",
    "city",
    "state",
    // The full address, for research (2026-10-09).
    "street_address",
    "zip",
    // marketing_strategist is not editable here: the Master Sheet's Strategist
    // column decides it and the morning refresh rewrites it (2026-12-11).
    "tier",
    "seo",
    "ppc",
    "smm",
    "blog",
    "orm",
    // The strategist's note on the expectations document. Team members write
    // it, so this route stays open to them; only plan changes are admin-only.
    "expectations_note",
  ] as const;
  const numericAllowed = ["total_package_hours", "hours_for_strategist"] as const;
  // is_low_contact: a deliberately quiet account. The Response Report gives it
  // 30 days, not 15, before saying the client has not heard from us.
  const booleanAllowed = ["awaiting_website_launch", "is_low_contact"] as const;

  const patch: Record<string, string | string[] | number | boolean | null> = {};
  for (const key of allowed) {
    if (Object.prototype.hasOwnProperty.call(body, key)) {
      const value = body[key];
      patch[key] = typeof value === "string" ? value.trim() || null : null;
    }
  }
  for (const key of numericAllowed) {
    if (Object.prototype.hasOwnProperty.call(body, key)) {
      const value = body[key];
      if (value == null || (typeof value === "string" && value.trim() === "")) {
        patch[key] = null;
      } else {
        const n = Number(value);
        patch[key] = Number.isFinite(n) ? n : null;
      }
    }
  }

  for (const key of booleanAllowed) {
    if (Object.prototype.hasOwnProperty.call(body, key)) {
      // Accept a real boolean, or the strings a form might send.
      const value = body[key] as unknown;
      patch[key] = value === true || value === "true";
    }
  }

  // Former / cancelling: drops the client off the Response Report's roster.
  // Stamped with who and when, because it hides a client from a report.
  if (Object.prototype.hasOwnProperty.call(body, "account_status")) {
    if (!isAccountStatus(body.account_status)) {
      return NextResponse.json({ error: "account_status must be active, cancelling or former." }, { status: 400 });
    }
    patch.account_status = body.account_status;
    patch.account_status_changed_at = new Date().toISOString();
    patch.account_status_changed_by = user.email ?? null;
  }

  // Practice type, website stage, ad budget, opening date and conversion
  // types: checked against their allowed values before anything is written.
  const profile = profilePatch(body as Record<string, unknown>);
  if ("error" in profile) return NextResponse.json({ error: profile.error }, { status: 400 });
  Object.assign(patch, profile.patch);

  if (!Object.keys(patch).length) {
    return NextResponse.json({ error: "No valid fields to update." }, { status: 400 });
  }

  // Services and tiers are admin-only. Checked against the stored row so a
  // form that resends an unchanged value is not turned away.
  if (PLAN_FIELDS.some((k) => k in patch) && !(await isAdmin(supabase))) {
    const { data: current, error: currentError } = await supabase
      .from("clients")
      .select(PLAN_FIELDS.join(","))
      .eq("id", clientId)
      .maybeSingle();
    if (currentError) {
      return NextResponse.json({ error: currentError.message }, { status: 500 });
    }
    if (!current) {
      return NextResponse.json({ error: "Client not found" }, { status: 404 });
    }
    const changed = changedPlanFields(patch as Record<string, string | number | boolean | null>, current as unknown as Record<string, string | null>);
    if (changed.length) {
      return NextResponse.json(
        { error: "Only admins can change a client's services or tiers.", fields: changed },
        { status: 403 },
      );
    }
  }

  const { data, error } = await supabase
    .from("clients")
    .update(patch)
    .eq("id", clientId)
    .select("*")
    .single();

  if (error) {
    if ("account_status" in patch && /account_status/.test(error.message)) {
      return NextResponse.json(
        { error: `Former and cancelling are not set up yet. Run ${ACCOUNT_STATUS_MIGRATION} in Supabase, then try again.` },
        { status: 500 },
      );
    }
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  // If services changed, reconcile the onboarding steps to match immediately.
  if (["seo", "ppc", "smm", "blog", "orm"].some((k) => k in patch)) {
    try {
      await syncOnboardingItemsToServices(supabase, clientId);
    } catch {
      // best-effort — the client update already succeeded
    }
  }

  return NextResponse.json({ ok: true, client: data });
}
