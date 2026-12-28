import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { adminDb, EMAIL_RE } from "@/lib/pro-sessions/core";
import { hashCode, sessionCookie } from "@/lib/partner-public";

export const dynamic = "force-dynamic";

// Step 2: the emailed code. Five wrong tries and the code is dead; it also dies after 10 minutes or one use.
export async function POST(req: NextRequest) {
  const { email: rawEmail, code: rawCode } = (await req.json().catch(() => ({}))) as { email?: string; code?: string };
  const email = (rawEmail ?? "").trim().toLowerCase();
  const code = (rawCode ?? "").replace(/\D/g, "");
  if (!EMAIL_RE.test(email) || code.length !== 6) return NextResponse.json({ ok: false, error: "Enter the 6-digit code from your email." }, { status: 400 });
  const db = adminDb();
  if (!db) return NextResponse.json({ ok: false, error: "Registration isn't available right now." }, { status: 503 });

  const { data: reg } = await db.from("partner_registrations").select("id, code_hash, code_expires_at, code_attempts, email_verified_at").ilike("email", email).maybeSingle();
  const bad = NextResponse.json({ ok: false, error: "That code isn't right or has expired. Ask for a new one." }, { status: 400 });
  if (!reg || !reg.code_hash || !reg.code_expires_at || new Date(reg.code_expires_at).getTime() < Date.now() || reg.code_attempts >= 5) return bad;

  const a = Buffer.from(hashCode(email, code));
  const b = Buffer.from(reg.code_hash);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    await db.from("partner_registrations").update({ code_attempts: reg.code_attempts + 1 }).eq("id", reg.id);
    return bad;
  }
  await db.from("partner_registrations").update({ code_hash: null, code_expires_at: null, code_attempts: 0, email_verified_at: reg.email_verified_at ?? new Date().toISOString() }).eq("id", reg.id);
  const res = NextResponse.json({ ok: true });
  res.cookies.set(sessionCookie(reg.id));
  return res;
}
