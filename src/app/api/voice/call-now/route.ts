import { NextResponse } from "next/server";
import { requireVoiceStaff } from "@/lib/voice/auth";
import { queueAiCall } from "@/lib/voice/ai-calls";
import { runVoiceDispatch } from "@/lib/voice/dispatch";
import { phoneKey } from "@/lib/whatsapp-bot/engine";
import { loadContactInfo } from "@/lib/voice/source";

export const runtime = "nodejs";
export const maxDuration = 60;
const UUID = /^[0-9a-f-]{36}$/i;
const MAX_PEOPLE = 20;

// "Call with AI recruiter" on one person, or on several people picked in one role. Everyone chosen is queued; the calls
// then go out a couple at a time, inside calling hours (11am to 7:30pm, Monday to Saturday), while the budget lasts, and
// each next call starts as soon as one ends. With dryRun it only reports who would be called.
export async function POST(req: Request) {
  const who = await requireVoiceStaff();
  if (who instanceof NextResponse) return who;
  const b = (await req.json().catch(() => ({}))) as { candidateId?: string; candidateIds?: string[]; mandateId?: string; dryRun?: boolean };
  const ids = Array.from(new Set(Array.isArray(b.candidateIds) ? b.candidateIds : b.candidateId ? [b.candidateId] : []));
  if (!UUID.test(b.mandateId ?? "") || ids.length === 0 || !ids.every((i) => UUID.test(i))) return NextResponse.json({ error: "Pick a role and at least one person." }, { status: 400 });
  if (ids.length > MAX_PEOPLE) return NextResponse.json({ error: `Pick up to ${MAX_PEOPLE} people at a time.` }, { status: 400 });

  const { data: people } = await who.admin.from("candidates").select("id, phone, phone_hold, voice_opt_out_at").in("id", ids);
  const rows = (people ?? []) as { id: string; phone: string | null; phone_hold: boolean | null; voice_opt_out_at: string | null }[];
  const optedOut = rows.filter((r) => r.voice_opt_out_at).length;
  const noPhone = rows.filter((r) => !r.voice_opt_out_at && (!phoneKey(r.phone) || r.phone_hold)).length;
  const callable = rows.filter((r) => !r.voice_opt_out_at && phoneKey(r.phone) && !r.phone_hold).map((r) => r.id);
  const skipped = { noPhone, optedOut };
  // Who applied for this role and who a recruiter brought in. People who did not apply get a short interest check first.
  const contact = await loadContactInfo(who.admin, b.mandateId!, callable);
  const sourced = callable.filter((id) => !contact.get(id)?.applied).length;

  // People who are not in this role's pipeline yet (for example from Matches or Smart). Calling them adds them, so the result has a home.
  const { data: existing } = await who.admin.from("candidate_mandate_links").select("candidate_id").eq("mandate_id", b.mandateId!).in("candidate_id", callable.length ? callable : [ids[0]]);
  const inRole = new Set(((existing ?? []) as { candidate_id: string }[]).map((l) => l.candidate_id));
  const toAdd = callable.filter((id) => !inRole.has(id));

  if (b.dryRun) return NextResponse.json({ ok: true, willCall: callable.length, applied: callable.length - sourced, sourced, notInPipeline: toAdd.length, skipped });
  if (callable.length === 0) return NextResponse.json({ error: "Nobody here can be called: no usable phone number or they asked not to be called." }, { status: 400 });

  // Put them in the pipeline first, as the person who pressed Call, so the call result shows up on the role.
  for (const id of toAdd) {
    const { error } = await who.admin.from("candidate_mandate_links").insert({ candidate_id: id, mandate_id: b.mandateId!, added_by: who.userId, match_source: "ai_call", matched_at: new Date().toISOString() });
    if (error && !/duplicate|unique/i.test(error.message)) console.error("Could not add to pipeline before the AI call", error.message);
  }

  let failed = 0;
  let first: string | null = null;
  for (const id of callable) {
    const q = await queueAiCall(who.admin, { kind: "manual", candidateId: id, mandateId: b.mandateId!, userId: who.userId });
    if (!q.ok) failed++;
    else first ??= q.callId;
  }
  const run = await runVoiceDispatch(who.admin, new URL(req.url).origin);
  const { count: ringing } = await who.admin.from("voice_calls").select("id", { count: "exact", head: true }).eq("status", "dialing");
  const reason = run.notes.find((n) => !n.startsWith("Automatic calling is switched off"));
  const outside = reason?.startsWith("Outside calling hours");
  const n = callable.length - failed;
  const message =
    run.placed > 0
      ? n === 1 ? "Calling them now. The result will show on their profile when the call ends." : `Calling ${run.placed} now. The other ${n - run.placed} start as each call ends, a couple at a time. Results show on each profile.`
      : outside ? `Queued ${n}. They go out when calling hours open (11am to 7:30pm, Monday to Saturday).` : reason ?? `Queued ${n}. They go out as soon as they can.`;
  return NextResponse.json({ ok: true, state: run.placed > 0 ? "calling" : "queued", calling: run.placed, queued: Math.max(0, n - run.placed), ringing: ringing ?? 0, failed, skipped, message });
}
