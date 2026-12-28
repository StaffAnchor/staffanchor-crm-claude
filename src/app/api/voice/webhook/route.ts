import { NextResponse } from "next/server";
import { createClient as createAdmin } from "@supabase/supabase-js";
import { getProvider } from "@/lib/voice/provider";
import { RECORDING_DAYS } from "@/lib/voice/policy";
import { readVoiceCall } from "@/lib/voice/read";
import { applyVoiceOutcome } from "@/lib/voice/apply";
import { callbackFromText, outcomeFromVars, type SarvamVars } from "@/lib/voice/sarvam";

export const runtime = "nodejs";
export const maxDuration = 60;

// Where the voice provider reports a call: started, finished, not answered or failed, with the transcript. Protected by a
// shared secret. A finished call is read and applied only when its campaign is approved and running.
export async function POST(req: Request) {
  const secret = process.env.VOICE_WEBHOOK_SECRET;
  if (!secret) return NextResponse.json({ error: "Not configured" }, { status: 503 });
  if (req.headers.get("x-voice-secret") !== secret) return NextResponse.json({ error: "Not allowed" }, { status: 401 });
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!key) return NextResponse.json({ error: "Not configured" }, { status: 503 });
  const admin = createAdmin(process.env.NEXT_PUBLIC_SUPABASE_URL!, key, { auth: { persistSession: false } });

  const body = await req.json().catch(() => null);
  const providerName = new URL(req.url).searchParams.get("p") ?? process.env.VOICE_PROVIDER ?? "sarvam";
  const provider = getProvider(providerName);
  const ev = provider.parseWebhook(body);
  // Every payload is kept as it arrived, so the provider's real format can be checked and nothing is lost if we misread one.
  const log = async (note: string, callId?: string) => {
    await admin.from("voice_webhook_events").insert({ provider: providerName, payload: body ?? {}, matched_call_id: callId ?? null, note });
  };
  if (!ev) {
    await log("Not a call event we understand");
    return NextResponse.json({ error: "Not a call event" }, { status: 400 });
  }

  const sel = "id, candidate_id, mandate_id, attempts, applied_at, voice_campaigns(status, name_company, created_by)";
  let { data } = await admin.from("voice_calls").select(sel).eq("provider_call_id", ev.providerCallId).maybeSingle();
  // Sarvam dials from a list we exported, so the result finds its call by the identifier we put in that list.
  if (!data && ev.callId) ({ data } = await admin.from("voice_calls").select(sel).eq("id", ev.callId).maybeSingle());
  const call = data as unknown as { id: string; candidate_id: string; mandate_id: string; attempts: number; applied_at: string | null; voice_campaigns: { status: string; name_company: boolean; created_by: string | null } | null } | null;
  if (!call) {
    await log("No matching call");
    return NextResponse.json({ error: "Unknown call" }, { status: 404 });
  }
  await log("Matched", call.id);

  const patch: Record<string, unknown> = { status: ev.status === "completed" ? "completed" : ev.status, provider_call_id: ev.providerCallId };
  if (ev.durationS != null) patch.duration_s = Math.round(ev.durationS);
  if (ev.startedAt) patch.started_at = ev.startedAt;
  if (ev.endedAt) patch.ended_at = ev.endedAt;
  if (ev.transcript) patch.transcript = ev.transcript.slice(0, 20000);
  if (ev.recordingUrl) {
    patch.recording_path = ev.recordingUrl;
    patch.recording_expires_at = new Date(Date.now() + RECORDING_DAYS * 86_400_000).toISOString();
  }
  // Not answered: try again in the next calling window, up to three attempts in all.
  if (ev.status === "no_answer") {
    if (call.attempts < 3) {
      patch.status = "queued";
      patch.next_attempt_at = new Date(Date.now() + 4 * 3_600_000).toISOString();
    }
  }
  await admin.from("voice_calls").update(patch).eq("id", call.id);

  let applied = false;
  const running = call.voice_campaigns && ["approved", "running"].includes(call.voice_campaigns.status);
  // Structured result from the agent itself: no transcript reading needed.
  if (ev.status === "completed" && ev.vars && running && !call.applied_at) {
    const vars = ev.vars as SarvamVars;
    const { data: link } = await admin.from("candidate_mandate_links").select("match_assessment").eq("candidate_id", call.candidate_id).eq("mandate_id", call.mandate_id).maybeSingle();
    const recommendation = (link as { match_assessment: { recommendation?: string } | null } | null)?.match_assessment?.recommendation ?? null;
    const outcome = outcomeFromVars(vars, { recommendation });
    await applyVoiceOutcome(admin, call, ev.transcript ?? outcome.proposal.summary, outcome);
    applied = true;
    // A callback the person asked for goes onto the Chaser list of whoever made the campaign.
    const owner = call.voice_campaigns?.created_by;
    if (outcome.extra.answered === "not_now" && owner) {
      await admin.from("call_logs").insert({
        candidate_id: call.candidate_id, mandate_id: call.mandate_id, recruiter_id: owner,
        started_at: ev.startedAt ?? new Date().toISOString(), finished_at: ev.endedAt ?? new Date().toISOString(),
        outcome: "spoke", next_step: "callback", callback_at: callbackFromText(outcome.extra.callbackTime).toISOString(), callback_done: false,
        note: `Voice agent: asked to be called ${outcome.extra.callbackTime ?? "later"}.`, source: "voice_agent",
      });
    }
  } else if (ev.status === "completed" && ev.transcript && running && !call.applied_at) {
    let clientName: string | null = null;
    if (call.voice_campaigns?.name_company) {
      const { data: m } = await admin.from("mandates").select("client_name").eq("id", call.mandate_id).maybeSingle();
      clientName = (m as { client_name: string | null } | null)?.client_name ?? null;
    }
    const r = await readVoiceCall(admin, { candidateId: call.candidate_id, mandateId: call.mandate_id, transcript: ev.transcript, clientName });
    if (r.ok) {
      await applyVoiceOutcome(admin, call, ev.transcript, r.outcome);
      applied = true;
    }
  }
  return NextResponse.json({ ok: true, applied });
}
