import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { adminDb } from "@/lib/pro-sessions/core";
import { emailPartnerDecision } from "@/lib/partner-mail";

export const dynamic = "force-dynamic";

// Admin decision on a role someone asked for from the public partner page. Approving marks it approved; if that person is
// already a partner with an account, the role is given to them straight away (with the terms set on the role). If they are
// not yet, the role is given the moment they finish setting up their account.
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  const { data: me } = await supabase.from("profiles").select("role").eq("id", user.id).single();
  if (me?.role !== "admin") return NextResponse.json({ error: "Only admins can decide this" }, { status: 403 });

  const { action } = (await req.json().catch(() => ({}))) as { action?: string };
  if (action !== "approve" && action !== "decline") return NextResponse.json({ error: "Unknown action" }, { status: 400 });
  const db = adminDb();
  if (!db) return NextResponse.json({ error: "Not configured" }, { status: 503 });

  const { data: interest } = await db.from("partner_role_interests").select("id, status, mandate_id, application_id").eq("id", id).maybeSingle();
  if (!interest) return NextResponse.json({ error: "Not found" }, { status: 404 });
  if (interest.status !== "interested") return NextResponse.json({ error: "This was already decided." }, { status: 409 });

  if (action === "decline") {
    await db.from("partner_role_interests").update({ status: "rejected" }).eq("id", id);
    return NextResponse.json({ ok: true });
  }

  const { data: app } = await db.from("vendor_applications").select("status, vendor_agency_id, email, full_name").eq("id", interest.application_id).maybeSingle();
  if (!app || app.status !== "approved" || !app.vendor_agency_id) {
    return NextResponse.json({ error: "Approve this person as a partner first (under Want to join), then approve the role." }, { status: 409 });
  }
  await db.from("partner_role_interests").update({ status: "approved" }).eq("id", id);

  let assigned = false;
  const { data: account } = await db.from("profiles").select("id").eq("vendor_agency_id", app.vendor_agency_id).eq("role", "freelancer").limit(1).maybeSingle();
  if (account) {
    const { data: n } = await db.rpc("claim_partner_interests", { p_agency_id: app.vendor_agency_id, p_profile_id: account.id });
    assigned = Number(n ?? 0) > 0;
    if (assigned) {
      const { data: m } = await db.from("mandates").select("role_title, client_name, private_terms").eq("id", interest.mandate_id).maybeSingle();
      const { data: safe } = m ? await db.rpc("public_text", { p_text: m.role_title, p_name: m.client_name, p_terms: m.private_terms }) : { data: null };
      try {
        await emailPartnerDecision({ email: app.email, name: app.full_name }, (safe as string | null) || "a role", true, null);
      } catch (e) {
        console.error("partner role decision email failed", e);
      }
    }
  }
  return NextResponse.json({ ok: true, assigned });
}
