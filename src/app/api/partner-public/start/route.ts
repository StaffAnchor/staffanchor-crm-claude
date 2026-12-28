import { NextRequest, NextResponse } from "next/server";
import { adminDb, EMAIL_RE, PRO_FROM } from "@/lib/pro-sessions/core";
import { hashCode, newCode } from "@/lib/partner-public";
import { sendEmail, renderEmailShell } from "@/lib/mail";

export const dynamic = "force-dynamic";

// Step 1 of joining (or signing back in): name, email, phone, then a 6-digit code goes to the email. Nothing is shown or
// stored beyond this until the code is entered. At most 5 codes an hour per address.
export async function POST(req: NextRequest) {
  const body = (await req.json().catch(() => ({}))) as { name?: string; email?: string; phone?: string };
  const email = (body.email ?? "").trim().toLowerCase();
  const name = (body.name ?? "").trim().slice(0, 120);
  const phone = (body.phone ?? "").replace(/[^\d+]/g, "").slice(0, 16);
  if (!EMAIL_RE.test(email)) return NextResponse.json({ ok: false, error: "Enter a valid email address." }, { status: 400 });
  const db = adminDb();
  if (!db) return NextResponse.json({ ok: false, error: "Registration isn't available right now." }, { status: 503 });

  // A partner who already has a portal account signs in there; this page is for joining.
  const { data: account } = await db.from("profiles").select("id").ilike("email", email).maybeSingle();
  if (account) return NextResponse.json({ ok: false, error: "You already have a partner account. Sign in at clients.staffanchor.com/login.", signIn: true }, { status: 409 });

  const { data: existing } = await db.from("partner_registrations").select("id, full_name, phone, code_window_start, code_window_count").ilike("email", email).maybeSingle();
  if (!existing && (name.length < 2 || phone.replace(/\D/g, "").length < 8)) {
    return NextResponse.json({ ok: false, error: "Please enter your name and a phone number." }, { status: 400 });
  }

  const now = Date.now();
  const windowStart = existing?.code_window_start ? new Date(existing.code_window_start).getTime() : 0;
  const inWindow = now - windowStart < 3600000;
  const count = inWindow ? (existing?.code_window_count ?? 0) : 0;
  if (count >= 5) return NextResponse.json({ ok: false, error: "Too many codes requested. Please try again in an hour." }, { status: 429 });

  const code = newCode();
  const patch = {
    code_hash: hashCode(email, code),
    code_expires_at: new Date(now + 10 * 60000).toISOString(),
    code_attempts: 0,
    code_window_start: inWindow ? existing?.code_window_start : new Date(now).toISOString(),
    code_window_count: count + 1,
  };
  if (existing) {
    // A returning visitor keeps what they gave before; new details only fill gaps.
    await db.from("partner_registrations").update({ ...patch, ...(name.length >= 2 && !existing.full_name ? { full_name: name } : {}), ...(phone.length >= 8 && !existing.phone ? { phone } : {}) }).eq("id", existing.id);
  } else {
    const { error } = await db.from("partner_registrations").insert({ full_name: name, email, phone, ...patch });
    if (error) return NextResponse.json({ ok: false, error: "Couldn't start your registration. Please try again." }, { status: 500 });
  }

  try {
    await sendEmail({
      to: email,
      subject: "Your StaffAnchor partner code",
      text: `Your code is ${code}. It expires in 10 minutes.\n\nIf you didn't ask for it, you can ignore this email.`,
      html: renderEmailShell({
        preheader: `Your code is ${code}.`,
        bodyHtml: `<p>Your StaffAnchor partner network code is <strong style="font-size:20px;letter-spacing:2px;">${code}</strong>.</p><p>It expires in 10 minutes.</p><p style="color:#94a3b8;font-size:12px;">If you didn't ask for it, you can ignore this email.</p>`,
      }),
      fromName: "StaffAnchor Partner Network",
      fromEmail: PRO_FROM,
      replyTo: PRO_FROM,
    });
  } catch (e) {
    console.error("partner code email failed", e);
    return NextResponse.json({ ok: false, error: "Couldn't send the code. Please check the email address and try again." }, { status: 500 });
  }
  return NextResponse.json({ ok: true });
}
