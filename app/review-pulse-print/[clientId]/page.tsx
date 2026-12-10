import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import QRCode from "qrcode";
import { getProfile } from "@/lib/auth/profile";
import { isReputationClient } from "@/lib/gbp/reputation-only";
import { reviewLinkForPlace } from "@/lib/reviews/pace";
import { createClient } from "@/lib/supabase/server";
import { PrintSheets } from "@/components/review-pulse/print-sheets";
import { printName } from "@/lib/reviews/print-name";
import p from "@/components/review-pulse/print.module.css";

// Printable review cards and a table tent for one ORM practice. Lives outside
// the (app) route group so it prints without the sidebar. The printed pieces
// carry the practice's name, not Beyond Indigo's: they sit on its front desk.

export const dynamic = "force-dynamic";

type Layout = "cards" | "tent";

export default async function ReviewPrintPage({
  params,
  searchParams,
}: {
  params: Promise<{ clientId: string }>;
  searchParams: Promise<{ layout?: string }>;
}) {
  const clientId = Number((await params).clientId);
  if (!Number.isInteger(clientId) || clientId <= 0) notFound();
  const layout: Layout = (await searchParams).layout === "tent" ? "tent" : "cards";

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");
  const profile = await getProfile(supabase);
  if (profile?.role !== "admin") redirect("/");

  const { data: c, error } = await supabase
    .from("clients")
    .select("id,account_name,public_name,orm,google_place_id")
    .eq("id", clientId)
    .maybeSingle();
  if (error) throw new Error(`Could not load the practice: ${error.message}`);
  if (!c || !isReputationClient(c.orm)) notFound();

  const publicName = ((c.public_name as string | null) ?? "").trim();
  const name = publicName || (c.account_name as string);
  const placeId = ((c.google_place_id as string | null) ?? "").trim();
  const back = `/review-pulse/${c.id}`;

  if (!placeId) {
    return (
      <div className={p.page}>
        <div className={p.missing}>
          <p>
            {name} has no Google Place ID, so there is no review link to print. Add it on the client page, then come back.
          </p>
          <Link href={back}>Back to Review Pulse</Link>
        </div>
      </div>
    );
  }

  const qr = await QRCode.toString(reviewLinkForPlace(placeId), {
    type: "svg",
    margin: 0,
    errorCorrectionLevel: "M",
    color: { dark: "#264F91", light: "#ffffff" },
  });
  return (
    <div className={p.page}>
      <PrintSheets layout={layout} defaultName={publicName || printName(name)} qrSvg={qr} backHref={back} />
    </div>
  );
}
