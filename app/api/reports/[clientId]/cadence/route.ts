import { NextResponse } from "next/server";
import { requireSignedIn } from "@/lib/auth/guard";
import { rejectUnlessClientVisible } from "@/lib/reporting/client-access";
import { REPORT_CADENCES, type ReportCadence } from "@/lib/reporting/periods/report-period";

type Params = Promise<{ clientId: string }>;

/**
 * Sets whether a client is reported monthly or quarterly.
 *
 * Body: { cadence: "month" | "quarter" }
 *
 * Saved with the caller's own session, so the clients table's rule applies on
 * top of the check here: admins, and the client's own strategists.
 */
export async function POST(req: Request, context: { params: Params }) {
  const { clientId } = await context.params;
  const id = Number(clientId);
  if (!Number.isInteger(id) || id <= 0) {
    return NextResponse.json({ error: "Invalid client ID" }, { status: 400 });
  }

  const auth = await requireSignedIn();
  if ("response" in auth) return auth.response;
  const { supabase } = auth;

  const denied = await rejectUnlessClientVisible(supabase, id);
  if (denied) return denied;

  let body: { cadence?: unknown };
  try {
    body = (await req.json()) as typeof body;
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }
  if (!REPORT_CADENCES.includes(body.cadence as ReportCadence)) {
    return NextResponse.json({ error: "cadence must be month or quarter." }, { status: 400 });
  }

  const { data, error } = await supabase
    .from("clients")
    .update({ report_cadence: body.cadence })
    .eq("id", id)
    .select("id, report_cadence");
  if (error) {
    const notSetUp = /report_cadence/.test(error.message);
    return NextResponse.json(
      {
        error: notSetUp
          ? "Monthly or quarterly reporting isn't set up in the database yet (bip-control/database-step-reports-step2.sql)."
          : `Could not save: ${error.message}`,
      },
      { status: notSetUp ? 409 : 500 },
    );
  }
  // An update the table's rule refused changes no row and returns none.
  if (!data?.length) {
    return NextResponse.json({ error: "You can't change this client's reporting." }, { status: 403 });
  }
  return NextResponse.json({ cadence: data[0].report_cadence });
}
