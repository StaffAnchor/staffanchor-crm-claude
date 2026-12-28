import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { emailPartnerAgreement } from "@/lib/partner-mail";
import { AGREEMENT_TITLE, AGREEMENT_VERSION, buildAgreementBody } from "@/lib/partner-agreement";
import { DEFAULT_COMMISSION, DEFAULT_GUARANTEE } from "@/lib/partner-network";

// Admin only: send a partner their agreement (or send it again), or take back one that is still waiting.
export async function POST(req: NextRequest) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  const { data: me } = await supabase.from("profiles").select("role").eq("id", user.id).single();
  if (me?.role !== "admin") return NextResponse.json({ error: "Only admins can do this" }, { status: 403 });

  const body = await req.json().catch(() => ({}));

  if (body.action === "withdraw") {
    if (typeof body.id !== "string") return NextResponse.json({ error: "Missing agreement" }, { status: 400 });
    const { error } = await supabase.rpc("admin_withdraw_partner_agreement", { p_id: body.id });
    if (error) return NextResponse.json({ error: error.message }, { status: 400 });
    return NextResponse.json({ ok: true });
  }

  if (body.action !== "send" || typeof body.agencyId !== "string") return NextResponse.json({ error: "Missing partner" }, { status: 400 });
  const commission = body.commission == null ? DEFAULT_COMMISSION : Number(body.commission);
  const guarantee = body.guarantee == null ? DEFAULT_GUARANTEE : Number(body.guarantee);
  // The dropdown lists are the normal choices; any sensible value is accepted.
  if (!Number.isFinite(commission) || commission <= 0 || commission > 20) return NextResponse.json({ error: "Choose a commission between 0 and 20%" }, { status: 400 });
  if (!Number.isInteger(guarantee) || guarantee < 1 || guarantee > 365) return NextResponse.json({ error: "Choose a guarantee period between 1 and 365 days" }, { status: 400 });

  const { data, error } = await supabase.rpc("admin_send_partner_agreement", {
    p_agency_id: body.agencyId, p_version: AGREEMENT_VERSION, p_title: AGREEMENT_TITLE,
    p_body: buildAgreementBody(commission, guarantee), p_commission: commission, p_guarantee: guarantee,
  });
  if (error) return NextResponse.json({ error: error.message }, { status: 400 });
  const sent = data as { contact_name: string | null; contact_email: string | null; agency_name: string };

  // If they have not signed up yet, the same email carries their sign-up link.
  const { data: agency } = await supabase.from("vendor_agencies").select("status, invite_token, invite_token_expires_at").eq("id", body.agencyId).single();
  const signupUrl = agency?.status === "invited" && agency.invite_token && agency.invite_token_expires_at && new Date(agency.invite_token_expires_at) > new Date()
    ? `https://clients.staffanchor.com/vendor-signup/${agency.invite_token}` : null;

  let emailSent = false;
  if (sent.contact_email && process.env.GMAIL_USER && process.env.GMAIL_APP_PASSWORD) {
    try { await emailPartnerAgreement({ email: sent.contact_email, name: sent.contact_name }, commission, guarantee, signupUrl); emailSent = true; }
    catch (err) { console.error("Partner agreement email failed", err); }
  }
  return NextResponse.json({ ok: true, emailSent });
}
