import { NextResponse } from "next/server";
import { createClient as createAdmin } from "@supabase/supabase-js";
import { getProvider } from "@/lib/voice/provider";
import { MAX_ATTEMPTS, RECORDING_DAYS, clampToWindow } from "@/lib/voice/policy";
import { callCost, loadSettings } from "@/lib/voice/budget";
import { readVoiceCall } from "@/lib/voice/read";
import { applyVoiceOutcome } from "@/lib/voice/apply";
import { callbackFromText, outcomeFromVars, type SarvamVars } from "@/lib/voice/sarvam";
import { recordAiCall } from "@/lib/voice/ai-calls";
import { runVoiceDispatch } from "@/lib/voice/dispatch";
import { sendAutoMissedCall } from "@/lib/voice/missed-call";

export const runtime = "nodejs";
export const maxDuration = 60;

// Where the voice provider reports a call: started, finished, not answered or failed, with the transcript. Protected by a
// shared secret. A finished call is read and applied only when its campaign is approved and running.
export async function POST(req: Request) {
  const secret = process.env.VOICE_WEBHOOK_SECRET;
  if (!secret) return NextResponse.json({ error: "Not configured" }, { status: 503 });
  // Sarvam's one-call API cannot send a custom header, so the secret travels in the address we gave it (header also accepted).
  const given = req.headers.get("x-voice-secret") ?? new URL(req.url).searchParams.get("s");
  if (given !== secret) return NextResponse.json({ error: "Not allowed" }, { status: 401 });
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

  const sel = "id, candidate_id, mandate_id, attempts, applied_at, cost_inr, is_callback, last_result_id, voice_campaigns(status, name_company, created_by, kind)";
  let { data } = await admin.from("voice_calls").select(sel).eq("provider_call_id", ev.providerCallId).maybeSingle();
  // Sarvam dials from a list we exported, so the result finds its call by the identifier we put in that list.
  if (!data && ev.callId) ({ data } = await admin.from("voice_calls").select(sel).eq("id", ev.callId).maybeSingle());
  const call = data as unknown as { id: string; candidate_id: string; mandate_id: string; attempts: number; applied_at: string | null; cost_inr: number | null; is_callback: boolean; last_result_id: string | null; voice_campaigns: { status: string; name_company: boolean; created_by: string | null; kind: string } | null } | null;
  if (!call) {
    await log("No matching call");
    return NextResponse.json({ error: "Unknown call" }, { status: 404 });
  }
  // The vendor may deliver the same result twice: count its cost and act on it once.
  if (call.last_result_id === ev.providerCallId) {
    await log("Repeat delivery, ignored", call.id);
    return NextResponse.json({ ok: true, repeat: true });
  }
  await log("Matched", call.id);
  // Picked up and hung up straight away (or only the agent spoke): that is a missed call, not a conversation. It gets the same
  // retry and the same WhatsApp as a call nobody answered.
  if (ev.status === "completed" && !ev.vars && !/(^|\n)Candidate:/.test(ev.transcript ?? "") && (ev.durationS ?? 0) < 30) {
    ev.status = "no_answer";
    await log("Treated as a missed call: they hung up before speaking", call.id);
  }
  const settings = await loadSettings(admin);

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
  const retryAt = () => clampToWindow(new Date(Date.now() + 3 * 3_600_000)).toISOString();
  if (ev.status === "no_answer" && call.attempts < MAX_ATTEMPTS) {
    patch.status = "queued";
    patch.next_attempt_at = retryAt();
  }
  if (ev.status === "failed") patch.skip_reason = (ev.failure ?? "The call could not be placed").slice(0, 200);
  patch.cost_inr = Number(call.cost_inr ?? 0) + callCost(ev.status === "in_progress" ? "completed" : ev.status, ev.durationS, settings.rate_per_min_inr);
  patch.last_result_id = ev.providerCallId;
  await admin.from("voice_calls").update(patch).eq("id", call.id);

  let applied = false;
  let scheduled: string | null = null;
  const aiKind = call.voice_campaigns?.kind === "paid" || call.voice_campaigns?.kind === "manual" ? call.voice_campaigns.kind : null;
  // A call nobody answered still counts as an attempt: leave the record the team and the refund check look for.
  if (aiKind && ev.status === "no_answer") {
    await recordAiCall(admin, { candidateId: call.candidate_id, mandateId: call.mandate_id, owner: call.voice_campaigns?.created_by ?? null, status: "no_answer", outcome: null, startedAt: ev.startedAt, endedAt: ev.endedAt }).catch(() => undefined);
  }
  // The unanswered-call ladder. First miss: a WhatsApp saying we tried. Last miss: a call-back task for the recruiter, so the person
  // is not simply dropped after three tries.
  if (ev.status === "no_answer") {
    const first = call.attempts <= 1
      ? await sendAutoMissedCall(admin, { candidateId: call.candidate_id, mandateId: call.mandate_id }).catch((e) => ({ sent: false, why: e instanceof Error ? e.message : "failed" }))
      : { sent: false, why: "Only sent after the first missed call" };
    await log(`No answer: WhatsApp ${first.sent ? "sent" : "not sent"} (${first.why})`, call.id);
    const owner = call.voice_campaigns?.created_by;
    if (owner && call.attempts >= MAX_ATTEMPTS) {
      const when = clampToWindow(new Date(Date.now() + 24 * 3_600_000));
      await admin.from("call_logs").insert({
        candidate_id: call.candidate_id, mandate_id: call.mandate_id, recruiter_id: owner,
        started_at: ev.startedAt ?? new Date().toISOString(), finished_at: ev.endedAt ?? new Date().toISOString(),
        outcome: "no_answer", next_step: "callback", callback_at: when.toISOString(), callback_done: false,
        note: `AI recruiter tried ${call.attempts} times and nobody answered${first.sent ? ", and a WhatsApp was sent earlier" : ""}. Please call them yourself.`, source: "voice_agent",
      }).then(undefined, () => undefined);
    }
  }
  const running = call.voice_campaigns && ["approved", "running"].includes(call.voice_campaigns.status);
  // Structured result from the agent itself: no transcript reading needed.
  if (ev.status === "completed" && ev.vars && running && !call.applied_at) {
    const vars = ev.vars as SarvamVars;
    const { data: link } = await admin.from("candidate_mandate_links").select("match_assessment").eq("candidate_id", call.candidate_id).eq("mandate_id", call.mandate_id).maybeSingle();
    const recommendation = (link as { match_assessment: { recommendation?: string } | null } | null)?.match_assessment?.recommendation ?? null;
    const outcome = outcomeFromVars(vars, { recommendation });
    await applyVoiceOutcome(admin, call, ev.transcript ?? outcome.proposal.summary, outcome);
    applied = true;
    const owner = call.voice_campaigns?.created_by;
    const when = clampToWindow(callbackFromText(outcome.extra.callbackTime));
    if (aiKind) {
      await recordAiCall(admin, { candidateId: call.candidate_id, mandateId: call.mandate_id, owner: owner ?? null, status: "completed", outcome, startedAt: ev.startedAt, endedAt: ev.endedAt, callBackAt: when.toISOString() }).catch(() => undefined);
    }
    if (outcome.extra.answered === "not_now") {
      // They asked to be called later: book that time (moved into calling hours) and let the scheduler place the call.
      let logId: string | null = null;
      if (owner) {
        // A safety net for the recruiter: if the agent has not called by half an hour after the time, it shows on the Chaser list.
        const { data: lg } = await admin.from("call_logs").insert({
          candidate_id: call.candidate_id, mandate_id: call.mandate_id, recruiter_id: owner,
          started_at: ev.startedAt ?? new Date().toISOString(), finished_at: ev.endedAt ?? new Date().toISOString(),
          outcome: aiKind === "paid" ? "no_answer" : "spoke", next_step: "callback", callback_at: new Date(when.getTime() + 30 * 60_000).toISOString(), callback_done: false,
          note: `Voice agent: asked to be called ${outcome.extra.callbackTime ?? "later"}. The agent will call again at ${when.toLocaleString("en-IN", { timeZone: "Asia/Kolkata", weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })}.`, source: "voice_agent",
        }).select("id").single();
        logId = (lg as { id: string } | null)?.id ?? null;
      }
      await admin.from("voice_calls").update({ status: "queued", next_attempt_at: when.toISOString(), is_callback: true, applied_at: null, callback_log_id: logId }).eq("id", call.id);
      scheduled = when.toISOString();
    } else if (outcome.verdict?.decision === "agent_retry" && call.attempts < MAX_ATTEMPTS) {
      // Voicemail or a poor line: try again in the next calling window.
      await admin.from("voice_calls").update({ status: "queued", next_attempt_at: retryAt(), applied_at: null }).eq("id", call.id);
      scheduled = "retry";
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
  // A call has ended, so a slot is free: start the next waiting call now instead of waiting for the next scheduled run.
  if (ev.status !== "in_progress") await runVoiceDispatch(admin, new URL(req.url).origin).catch(() => undefined);
  return NextResponse.json({ ok: true, applied, scheduled });
}
