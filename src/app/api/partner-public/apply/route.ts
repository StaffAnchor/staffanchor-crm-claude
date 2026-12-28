import { NextRequest, NextResponse } from "next/server";
import { adminDb } from "@/lib/pro-sessions/core";
import { currentRegistration } from "@/lib/partner-public";

export const dynamic = "force-dynamic";

// A registered visitor asks to work on a role. Only roles shown on the public page (open to all approved partners and still
// open) can be asked for. The admin decides; nothing is assigned here.
export async function POST(req: NextRequest) {
  const reg = await currentRegistration();
  if (!reg || !reg.completed_at || !reg.vendor_application_id) return NextResponse.json({ ok: false, error: "Please finish registering first." }, { status: 401 });
  const { mandateId, pitch } = (await req.json().catch(() => ({}))) as { mandateId?: string; pitch?: string };
  const text = (pitch ?? "").trim();
  if (!mandateId) return NextResponse.json({ ok: false, error: "Pick a role." }, { status: 400 });
  if (text.length < 40) return NextResponse.json({ ok: false, error: "Tell us a little more about why you are the right partner for this role (at least 40 characters)." }, { status: 400 });
  if (text.length > 2000) return NextResponse.json({ ok: false, error: "That is too long. Keep it under 2000 characters." }, { status: 400 });
  const db = adminDb();
  if (!db) return NextResponse.json({ ok: false, error: "Not available right now." }, { status: 503 });

  const { data: open } = await db.rpc("get_public_partner_roles", { p_include_payout: false });
  if (!((open ?? []) as { mandate_id: string }[]).some((r) => r.mandate_id === mandateId)) {
    return NextResponse.json({ ok: false, error: "This role is no longer open for partners." }, { status: 410 });
  }
  const { error } = await db.from("partner_role_interests").insert({ application_id: reg.vendor_application_id, mandate_id: mandateId, pitch: text });
  if (error) {
    if (error.code === "23505") return NextResponse.json({ ok: false, error: "You have already applied for this role." }, { status: 409 });
    return NextResponse.json({ ok: false, error: "Couldn't send your application. Please try again." }, { status: 500 });
  }
  return NextResponse.json({ ok: true });
}
