import type { SupabaseClient } from "@supabase/supabase-js";
import { buildPlan, type CallPlan } from "@/lib/voice/plan";
import { buildRoleBrief, renderBrief } from "@/lib/voice/role-brief";
import { loadMandate } from "@/lib/voice/campaign";
import { loadContactInfo } from "@/lib/voice/source";
import { loadSettings } from "@/lib/voice/budget";
import type { VoiceOutcome } from "@/lib/voice/read";

// AI Recruiter calls outside a reviewed campaign. "manual": someone clicked Call with AI recruiter on a person in a role.
// "paid": the person paid for the AI Recruiter call on the jobs site. Both use the general profile agent, the same
// dialer, budget and calling hours as everything else, and both leave a call record a recruiter can see.

export type AiKind = "paid" | "manual";
const NONE = "00000000-0000-0000-0000-000000000000";

const provider = () => (process.env.VOICE_PROVIDER === "mock" ? "mock" : "sarvam");

/** The call records need an owner; the first admin stands in for the system. */
async function systemOwner(admin: SupabaseClient, prefer?: string): Promise<string | null> {
  if (prefer) return prefer;
  const { data } = await admin.from("profiles").select("id").eq("role", "admin").limit(1);
  return ((data ?? []) as { id: string }[])[0]?.id ?? null;
}

async function ensureCampaign(admin: SupabaseClient, mandateId: string, kind: AiKind, owner: string): Promise<string | null> {
  const find = async () => {
    const { data } = await admin.from("voice_campaigns").select("id").eq("mandate_id", mandateId).eq("kind", kind).maybeSingle();
    return (data as { id: string } | null)?.id ?? null;
  };
  const have = await find();
  if (have) return have;
  const brief = await buildRoleBrief(admin, mandateId);
  const now = new Date().toISOString();
  const { data } = await admin
    .from("voice_campaigns")
    .insert({
      mandate_id: mandateId, kind, status: "running", provider: provider(), created_by: owner, approved_by: owner, approved_at: now,
      name: kind === "paid" ? "AI Recruiter calls (paid)" : "Calls started from the CRM",
      // A recruiter choosing to call someone about a role may name the company once the person is open. A paid profile call never does.
      name_company: kind === "manual",
      role_brief: brief.questions.length ? renderBrief(brief.questions) : null, role_brief_ai: brief.byAi,
    })
    .select("id")
    .single();
  return (data as { id: string } | null)?.id ?? (await find());
}

export type QueueResult = { ok: true; callId: string; already?: boolean } | { ok: false; error: string };

/** Puts one person in the queue for an AI call, due now. The dispatcher places it as soon as the rules allow. */
export async function queueAiCall(admin: SupabaseClient, input: { kind: AiKind; candidateId: string; mandateId: string; userId?: string; linkId?: string | null; when?: Date }): Promise<QueueResult> {
  const owner = await systemOwner(admin, input.userId);
  if (!owner) return { ok: false, error: "No admin account to own the call record." };
  const mandate = await loadMandate(admin, input.mandateId);
  if (!mandate) return { ok: false, error: "Role not found." };
  const { data: c } = await admin
    .from("candidates")
    .select("id, full_name, phone, phone_hold, voice_opt_out_at, current_fixed_ctc, expected_fixed_ctc, notice_period, open_to_relocation, current_location, work_mode")
    .eq("id", input.candidateId)
    .maybeSingle();
  const cand = c as { id: string; full_name: string | null; phone: string | null; phone_hold: boolean | null; voice_opt_out_at: string | null; current_fixed_ctc: number | null; expected_fixed_ctc: number | null; notice_period: string | null; open_to_relocation: string | null; current_location: string | null; work_mode: string | null } | null;
  if (!cand) return { ok: false, error: "Person not found." };
  if (cand.voice_opt_out_at) return { ok: false, error: "They asked not to be called by the AI recruiter." };
  if (!cand.phone || cand.phone_hold) return { ok: false, error: "There is no usable phone number for them." };

  const campaignId = await ensureCampaign(admin, input.mandateId, input.kind, owner);
  if (!campaignId) return { ok: false, error: "Couldn't set up the call." };
  // Paid calls are always people who applied and chose the call. For a call started from the CRM, work out whether this person applied or was brought in.
  const contact = input.kind === "paid" ? { applied: true, foundVia: "" } : (await loadContactInfo(admin, input.mandateId, [input.candidateId])).get(input.candidateId) ?? { applied: false, foundVia: "on a job portal" };
  const plan: CallPlan = buildPlan(cand, { role_title: mandate.role_title, cities: mandate.cities, work_mode: mandate.work_mode, client_name: mandate.client_name }, input.kind === "manual", contact);
  const { data: ex } = await admin.from("voice_calls").select("id, status").eq("campaign_id", campaignId).eq("candidate_id", input.candidateId).maybeSingle();
  const existing = ex as { id: string; status: string } | null;
  if (existing && existing.status === "dialing") return { ok: true, callId: existing.id, already: true };
  const when = (input.when ?? new Date()).toISOString();
  if (existing) {
    await admin.from("voice_calls").update({ status: "queued", skip_reason: null, attempts: 0, next_attempt_at: when, is_callback: false, applied_at: null, outcome: null, link_id: input.linkId ?? null, plan }).eq("id", existing.id);
    return { ok: true, callId: existing.id };
  }
  const { data: row, error } = await admin.from("voice_calls").insert({ campaign_id: campaignId, candidate_id: input.candidateId, mandate_id: input.mandateId, status: "queued", next_attempt_at: when, plan, link_id: input.linkId ?? null }).select("id").single();
  if (error || !row) return { ok: false, error: "Couldn't queue the call." };
  return { ok: true, callId: (row as { id: string }).id };
}

/** Everyone who paid for the AI Recruiter call since the AI took over and has not been spoken to: queue them. */
export async function queuePaidCalls(admin: SupabaseClient): Promise<number> {
  const settings = await loadSettings(admin);
  if (!settings.paid_ai_from) return 0;
  const { data } = await admin
    .from("candidate_mandate_links")
    .select("id, candidate_id, mandate_id, call_paid_at")
    .not("call_paid_at", "is", null)
    .is("call_refunded_at", null)
    .gte("call_paid_at", settings.paid_ai_from)
    .order("call_paid_at", { ascending: true })
    .limit(50);
  const links = (data ?? []) as { id: string; candidate_id: string; mandate_id: string; call_paid_at: string }[];
  if (!links.length) return 0;
  const [queued, form, sheet] = await Promise.all([
    admin.from("voice_calls").select("link_id").in("link_id", links.map((l) => l.id)),
    admin.from("call_log").select("candidate_id, created_at").in("candidate_id", links.map((l) => l.candidate_id) || [NONE]).in("outcome", ["reached", "not_interested"]),
    admin.from("call_logs").select("candidate_id, started_at").in("candidate_id", links.map((l) => l.candidate_id)).eq("outcome", "spoke"),
  ]);
  const have = new Set(((queued.data ?? []) as { link_id: string }[]).map((r) => r.link_id));
  const spoke = (cid: string, since: string) =>
    ((form.data ?? []) as { candidate_id: string; created_at: string }[]).some((r) => r.candidate_id === cid && r.created_at >= since) ||
    ((sheet.data ?? []) as { candidate_id: string; started_at: string }[]).some((r) => r.candidate_id === cid && r.started_at >= since);
  let n = 0;
  for (const l of links) {
    if (have.has(l.id) || spoke(l.candidate_id, l.call_paid_at)) continue;
    const r = await queueAiCall(admin, { kind: "paid", candidateId: l.candidate_id, mandateId: l.mandate_id, linkId: l.id });
    if (r.ok) n++;
  }
  return n;
}

/**
 * Leaves the trace a recruiter and the refund check look for. The refund check counts any logged call attempt since the
 * person paid as the promise kept; the CRM counts the call as done only when someone actually spoke to them.
 */
export async function recordAiCall(
  admin: SupabaseClient,
  input: { candidateId: string; mandateId: string; owner: string | null; status: "completed" | "no_answer" | "failed"; outcome: VoiceOutcome | null; startedAt?: string | null; endedAt?: string | null; callBackAt?: string | null }
): Promise<void> {
  if (input.status === "failed") return;
  const answered = input.outcome?.extra.answered;
  const spoke = input.status === "completed" && answered === "spoke";
  const callLater = input.status === "completed" && answered === "not_now";
  const wrong = input.status === "completed" && answered === "wrong_person";
  const summary = (input.outcome?.proposal.summary ?? "").slice(0, 600);
  const note = `AI Recruiter call${summary ? `: ${summary}` : spoke ? "" : input.status === "no_answer" ? ": not answered" : ""}`;
  const formOutcome = wrong ? "wrong_number" : callLater ? "call_later" : spoke ? "reached" : "no_answer";
  await admin.from("call_log").insert({ candidate_id: input.candidateId, caller_id: input.owner, outcome: formOutcome, note, call_back_at: callLater ? input.callBackAt ?? null : null });
  if (input.owner && !callLater) {
    const now = new Date().toISOString();
    await admin.from("call_logs").insert({
      candidate_id: input.candidateId, mandate_id: input.mandateId, recruiter_id: input.owner,
      started_at: input.startedAt ?? now, finished_at: input.endedAt ?? now,
      outcome: spoke ? "spoke" : wrong ? "wrong_number" : "no_answer", next_step: "none", note, source: "voice_agent",
    });
  }
}
