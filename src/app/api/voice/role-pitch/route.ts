import { NextResponse } from "next/server";
import { requireVoiceStaff } from "@/lib/voice/auth";
import { buildRolePitch } from "@/lib/voice/role-brief";

export const runtime = "nodejs";
export const maxDuration = 30;
const UUID = /^[0-9a-f-]{36}$/i;

// The short spoken pitch for a role, and whether calls may name the company. "generate" writes a fresh pitch from the role's
// own description (it is returned, not saved, until a person presses Save).
export async function POST(req: Request) {
  const who = await requireVoiceStaff();
  if (who instanceof NextResponse) return who;
  if (who.role === "partner") return NextResponse.json({ error: "Not permitted" }, { status: 403 });
  const b = (await req.json().catch(() => ({}))) as { mandateId?: string; pitch?: string; nameCompany?: boolean; generate?: boolean };
  if (!UUID.test(b.mandateId ?? "")) return NextResponse.json({ error: "Pick a role." }, { status: 400 });
  if (b.generate) {
    const pitch = await buildRolePitch(who.admin, b.mandateId!);
    if (!pitch) return NextResponse.json({ error: "The role has too little written about it to make a pitch. Type one in." }, { status: 422 });
    return NextResponse.json({ ok: true, pitch });
  }
  const patch: Record<string, unknown> = {};
  if (typeof b.pitch === "string") patch.call_pitch = b.pitch.replace(/\s+/g, " ").trim().slice(0, 500) || null;
  if (typeof b.nameCompany === "boolean") patch.call_name_company = b.nameCompany;
  if (!Object.keys(patch).length) return NextResponse.json({ error: "Nothing to save." }, { status: 400 });
  const { error } = await who.admin.from("mandates").update(patch).eq("id", b.mandateId!);
  if (error) return NextResponse.json({ error: "Could not save." }, { status: 500 });
  return NextResponse.json({ ok: true });
}
