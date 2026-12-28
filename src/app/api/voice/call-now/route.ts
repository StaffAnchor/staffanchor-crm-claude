import { NextResponse } from "next/server";
import { requireVoiceStaff } from "@/lib/voice/auth";
import { queueAiCall } from "@/lib/voice/ai-calls";
import { runVoiceDispatch } from "@/lib/voice/dispatch";

export const runtime = "nodejs";
export const maxDuration = 60;
const UUID = /^[0-9a-f-]{36}$/i;

// "Call with AI recruiter" on one person in one role: puts them first in the queue and places the call right away when
// that is allowed (inside calling hours 11am to 7:30pm Monday to Saturday, budget left, voice agent connected).
export async function POST(req: Request) {
  const who = await requireVoiceStaff();
  if (who instanceof NextResponse) return who;
  const b = (await req.json().catch(() => ({}))) as { candidateId?: string; mandateId?: string };
  if (!UUID.test(b.candidateId ?? "") || !UUID.test(b.mandateId ?? "")) return NextResponse.json({ error: "Pick a person and a role." }, { status: 400 });

  const q = await queueAiCall(who.admin, { kind: "manual", candidateId: b.candidateId!, mandateId: b.mandateId!, userId: who.userId });
  if (!q.ok) return NextResponse.json({ error: q.error }, { status: 400 });
  if (q.already) return NextResponse.json({ ok: true, state: "calling", message: "The AI recruiter is already on a call with them." });

  const run = await runVoiceDispatch(who.admin, new URL(req.url).origin);
  const { data } = await who.admin.from("voice_calls").select("status, next_attempt_at").eq("id", q.callId).maybeSingle();
  const row = data as { status: string; next_attempt_at: string | null } | null;
  if (row?.status === "dialing") return NextResponse.json({ ok: true, state: "calling", message: "Calling them now. The result will show on their profile when the call ends." });
  const why = run.notes.find((n) => !n.startsWith("Automatic calling is switched off")) ?? "The call is queued and will go out as soon as it can.";
  return NextResponse.json({ ok: true, state: "queued", message: why.startsWith("Outside calling hours") ? "Queued. It will go out when calling hours open (11am to 7:30pm, Monday to Saturday)." : why });
}
