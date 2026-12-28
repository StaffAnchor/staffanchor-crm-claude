import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { adminDb } from "@/lib/pro-sessions/core";
import { currentRegistration } from "@/lib/partner-public";
import { storeResume } from "@/lib/store-resume";
import { sendEmail, renderEmailShell } from "@/lib/mail";

export const dynamic = "force-dynamic";
const MAX_RESUME_BYTES = 8 * 1024 * 1024;

// Step 3: the CV (required) and a few facts about their recruiting. This is what unlocks payout details, and it puts them in
// the "Want to join" list for the admin. Only reachable with a verified email.
export async function POST(req: NextRequest) {
  const reg = await currentRegistration();
  if (!reg || !reg.email_verified_at) return NextResponse.json({ ok: false, error: "Please verify your email first." }, { status: 401 });
  const db = adminDb();
  if (!db) return NextResponse.json({ ok: false, error: "Registration isn't available right now." }, { status: 503 });
  if (reg.completed_at && reg.vendor_application_id) return NextResponse.json({ ok: true });

  const form = await req.formData();
  const resume = form.get("resume");
  const linkedin = String(form.get("linkedinUrl") ?? "").trim().slice(0, 300);
  const city = String(form.get("city") ?? "").trim().slice(0, 80);
  const years = Number(form.get("years"));
  const focus = String(form.get("focus") ?? "").trim().slice(0, 300);
  const consent = form.get("consent") === "true";

  if (!consent) return NextResponse.json({ ok: false, error: "Please tick the box to continue." }, { status: 400 });
  if (!(resume instanceof File) || resume.size === 0) return NextResponse.json({ ok: false, error: "Please attach your CV." }, { status: 400 });
  if (resume.size > MAX_RESUME_BYTES) return NextResponse.json({ ok: false, error: "The CV is too large (8 MB at most)." }, { status: 400 });
  if (resume.type !== "application/pdf" && !resume.name.toLowerCase().endsWith(".pdf")) return NextResponse.json({ ok: false, error: "Please upload your CV as a PDF." }, { status: 400 });
  if (!linkedin) return NextResponse.json({ ok: false, error: "Please add your LinkedIn profile link." }, { status: 400 });

  const safe = reg.full_name.toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 40) || "partner";
  const path = `vendor-applications/${Date.now()}-${crypto.randomBytes(4).toString("hex")}-${safe}.pdf`;
  const bytes = new Uint8Array(await resume.arrayBuffer());
  const stored = await storeResume(db, path, bytes, { contentType: "application/pdf", upsert: false });
  if (stored.error) return NextResponse.json({ ok: false, error: "Couldn't save your CV. Please try again." }, { status: 500 });

  // If this email already applied through the old form, link to that application instead of making a second one.
  const { data: earlier } = await db.from("vendor_applications").select("id").ilike("email", reg.email).order("created_at", { ascending: false }).limit(1).maybeSingle();
  let applicationId = earlier?.id as string | undefined;
  if (!applicationId) {
    const { data: created, error } = await db
      .from("vendor_applications")
      .insert({
        full_name: reg.full_name,
        email: reg.email,
        phone: reg.phone,
        linkedin_url: linkedin,
        current_location: city || null,
        total_experience_years: Number.isFinite(years) && years >= 0 ? years : null,
        roles_hired_for: focus ? focus.split(/[,;\n]/).map((s) => s.trim()).filter(Boolean).slice(0, 12) : [],
        resume_file_path: stored.path,
        additional_notes: "Registered on the public partner page (email verified).",
      })
      .select("id")
      .single();
    if (error || !created) return NextResponse.json({ ok: false, error: "Couldn't save your details. Please try again." }, { status: 500 });
    applicationId = created.id;
  }
  await db.from("partner_registrations").update({ linkedin_url: linkedin, resume_file_path: stored.path, completed_at: new Date().toISOString(), vendor_application_id: applicationId }).eq("id", reg.id);

  // A short note to the owner so a new registration is not missed. Failing to send never blocks the visitor.
  try {
    await sendEmail({
      to: process.env.PRO_EMAIL_CC || "gagan@staffanchor.com",
      subject: `New partner registration: ${reg.full_name}`,
      text: `${reg.full_name} (${reg.email}) registered on the partner page. Review them under Partners in the CRM.`,
      html: renderEmailShell({ preheader: "New partner registration", bodyHtml: `<p><strong>${reg.full_name.replace(/</g, "&lt;")}</strong> registered on the partner page.</p><p>Review them under Partners in the CRM: https://clients.staffanchor.com/partners</p>` }),
    });
  } catch (e) {
    console.error("partner registration note failed", e);
  }
  return NextResponse.json({ ok: true });
}
