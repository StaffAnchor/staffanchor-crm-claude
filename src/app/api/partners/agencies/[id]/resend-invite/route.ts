import { NextRequest, NextResponse } from "next/server";
import crypto from "crypto";
import { createClient } from "@/lib/supabase/server";
import { emailPartnerSignup } from "@/lib/partner-mail";

const INVITE_TTL_MS = 14 * 24 * 60 * 60 * 1000;

// Admin only: a partner who has not set up their account yet gets a fresh sign-up link (the old one may have expired).
export async function POST(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  const { data: me } = await supabase.from("profiles").select("role").eq("id", user.id).single();
  if (me?.role !== "admin") return NextResponse.json({ error: "Only admins can do this" }, { status: 403 });

  const { data: agency } = await supabase.from("vendor_agencies").select("id, name, contact_name, contact_email, status").eq("id", id).single();
  if (!agency) return NextResponse.json({ error: "Partner not found" }, { status: 404 });
  if (agency.status !== "invited") return NextResponse.json({ error: "This partner has already set up their account" }, { status: 409 });

  const token = crypto.randomBytes(24).toString("hex");
  const { error } = await supabase.from("vendor_agencies").update({ invite_token: token, invite_token_expires_at: new Date(Date.now() + INVITE_TTL_MS).toISOString() }).eq("id", id);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  const signupUrl = `https://clients.staffanchor.com/vendor-signup/${token}`;
  let emailSent = false;
  if (agency.contact_email && process.env.GMAIL_USER && process.env.GMAIL_APP_PASSWORD) {
    try { await emailPartnerSignup({ email: agency.contact_email, name: agency.contact_name }, signupUrl); emailSent = true; }
    catch (err) { console.error("Partner sign-up email failed", err); }
  }
  return NextResponse.json({ ok: true, signupUrl, emailSent });
}
