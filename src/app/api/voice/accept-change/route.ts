import { NextResponse } from "next/server";
import { requireVoiceStaff } from "@/lib/voice/auth";
import type { VoiceOutcome } from "@/lib/voice/read";

export const runtime = "nodejs";
const UUID = /^[0-9a-f-]{36}$/i;
const ALLOWED = new Set(["current_fixed_ctc", "current_variable_ctc", "expected_fixed_ctc", "total_experience_years", "notice_period", "current_location", "open_to_relocation", "current_employer", "current_job_title"]);

// A recruiter accepts (or keeps the old value for) one detail a call found different from the profile.
export async function POST(req: Request) {
  const who = await requireVoiceStaff();
  if (who instanceof NextResponse) return who;
  if (who.role === "partner") return NextResponse.json({ error: "Not permitted" }, { status: 403 });
  const b = (await req.json().catch(() => ({}))) as { callId?: string; field?: string; accept?: boolean };
  if (!UUID.test(b.callId ?? "") || !ALLOWED.has(b.field ?? "") || typeof b.accept !== "boolean") return NextResponse.json({ error: "Bad request." }, { status: 400 });

  const { data } = await who.admin.from("voice_calls").select("id, candidate_id, outcome").eq("id", b.callId!).maybeSingle();
  const call = data as { id: string; candidate_id: string; outcome: VoiceOutcome | null } | null;
  const change = call?.outcome?.changes?.find((c) => c.field === b.field);
  if (!call || !call.outcome || !change) return NextResponse.json({ error: "That change is no longer there." }, { status: 404 });
  if (change.status !== "pending") return NextResponse.json({ ok: true, status: change.status });

  if (b.accept) {
    const { error } = await who.admin.from("candidates").update({ [change.field]: change.value }).eq("id", call.candidate_id);
    if (error) return NextResponse.json({ error: "Could not update the profile." }, { status: 500 });
  }
  const status = b.accept ? "accepted" : "kept";
  const outcome = { ...call.outcome, changes: (call.outcome.changes ?? []).map((c) => (c.field === change.field ? { ...c, status } : c)) };
  await who.admin.from("voice_calls").update({ outcome }).eq("id", call.id);
  return NextResponse.json({ ok: true, status });
}
