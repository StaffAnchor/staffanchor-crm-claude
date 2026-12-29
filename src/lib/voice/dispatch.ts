import type { SupabaseClient } from "@supabase/supabase-js";
import { getProvider } from "@/lib/voice/provider";
import { CALL_MINUTES, MAX_ATTEMPTS, inWindow } from "@/lib/voice/policy";
import { budgetState, callCost, loadSettings } from "@/lib/voice/budget";
import { buildProfileVariables } from "@/lib/voice/sarvam";
import { queuePaidCalls } from "@/lib/voice/ai-calls";
import { ensureRolePitch } from "@/lib/voice/role-brief";
import { phoneKey } from "@/lib/whatsapp-bot/engine";
import type { CallPlan } from "@/lib/voice/plan";

// Places the calls that are due. Run every few minutes by the scheduler. A call is placed only when automatic calling is
// switched on, inside the calling window, the campaign is approved, the day's budget has room, and the person is still
// reachable (no opt-out, not already spoken to by a recruiter). Callbacks come first, because someone asked for them.

const PER_RUN = 3;
/** At most this many calls ring at the same time (env VOICE_MAX_PARALLEL). The rest wait, and the next one starts as soon as a call ends. */
const MAX_PARALLEL = Math.max(1, Math.min(10, Number(process.env.VOICE_MAX_PARALLEL) || 2));
/** A call whose result never arrived is closed after this long, so it stops holding budget. */
const STALE_MIN = 30;
/** A callback may be tried a few more times than a first call. */
const CALLBACK_EXTRA_TRIES = 3;

type Row = {
  id: string; candidate_id: string; attempts: number; plan: CallPlan; is_callback: boolean; callback_log_id: string | null;
  candidates: { phone: string | null; phone_hold: boolean | null; voice_opt_out_at: string | null; current_job_title: string | null; current_employer: string | null; total_experience_years: number | null; current_location: string | null } | null;
};

export async function runVoiceDispatch(admin: SupabaseClient, origin: string, now = new Date()): Promise<{ placed: number; notes: string[] }> {
  const notes: string[] = [];
  const settings = await loadSettings(admin);

  // Close calls that never reported back, counting one minute so the budget stays honest.
  const stale = new Date(now.getTime() - STALE_MIN * 60_000).toISOString();
  const { data: stuck } = await admin.from("voice_calls").select("id, cost_inr").eq("status", "dialing").lt("last_attempt_at", stale).limit(50);
  for (const s of (stuck ?? []) as { id: string; cost_inr: number | null }[]) {
    await admin.from("voice_calls").update({ status: "failed", skip_reason: "No result came back from the voice provider", cost_inr: Number(s.cost_inr ?? 0) + settings.rate_per_min_inr }).eq("id", s.id);
  }

  if (!settings.enabled) notes.push("Automatic calling is switched off: only calls someone asked for, or a customer paid for, are placed.");
  // People who paid for the AI Recruiter call join the queue whether or not automatic calling is on; they are placed below.
  await queuePaidCalls(admin).catch(() => 0);
  if (!inWindow(new Date(now.getTime() + CALL_MINUTES * 60_000))) return { placed: 0, notes: ["Outside calling hours (11am to 7:30pm India time, Monday to Saturday)."] };
  const secret = process.env.VOICE_WEBHOOK_SECRET;
  if (!secret) return { placed: 0, notes: ["The webhook secret is not set, so results could not be received. Nothing was placed."] };

  const budget = await budgetState(admin, now);
  let available = budget.available;
  let placed = 0;
  const { count: ringing } = await admin.from("voice_calls").select("id", { count: "exact", head: true }).eq("status", "dialing");
  const slots = MAX_PARALLEL - (ringing ?? 0);
  if (slots <= 0) return { placed: 0, notes: [`${ringing} call${ringing === 1 ? " is" : "s are"} already ringing or in progress. The next one starts when it ends.`] };

  const { data: camps } = await admin.from("voice_campaigns").select("id, provider, name_company, role_brief, kind, mandate_id").in("status", ["approved", "running"]);
  // Paid calls first (a promise to a customer), then calls someone clicked, then the reviewed campaigns.
  const rank: Record<string, number> = { paid: 0, manual: 1, screening: 2 };
  const ordered = ((camps ?? []) as { id: string; provider: string; name_company: boolean; role_brief: string | null; kind: string; mandate_id: string }[]).sort((a, b) => (rank[a.kind] ?? 2) - (rank[b.kind] ?? 2));
  for (const camp of ordered) {
    if (placed >= PER_RUN || placed >= slots) break;
    // The on/off switch is for automatic campaigns. A call someone asked for, or one a customer paid for, is not switched off by it.
    if (!settings.enabled && camp.kind === "screening") continue;
    // One agent now speaks every call. The older Team Lead screener is no longer used.
    const agent = "profile";
    const provider = getProvider(camp.provider);
    if (!provider.configured(agent)) {
      notes.push(`${camp.provider} is not connected, so nothing was placed.`);
      continue;
    }
    // The role decides whether the company may be named on calls, and holds the short spoken pitch (written now if missing).
    const { data: mrow } = await admin.from("mandates").select("call_name_company").eq("id", camp.mandate_id).maybeSingle();
    const mayName = (mrow as { call_name_company: boolean | null } | null)?.call_name_company !== false;
    const effective = { name_company: camp.kind !== "paid" && camp.name_company && mayName, role_brief: camp.role_brief };
    const pitch = camp.kind === "paid" ? "" : await ensureRolePitch(admin, camp.mandate_id).catch(() => "");
    const { data: rows } = await admin
      .from("voice_calls")
      .select("id, candidate_id, attempts, plan, is_callback, callback_log_id, candidates(phone, phone_hold, voice_opt_out_at, current_job_title, current_employer, total_experience_years, current_location)")
      .eq("campaign_id", camp.id)
      .eq("status", "queued")
      .or(`next_attempt_at.is.null,next_attempt_at.lte.${now.toISOString()}`)
      .order("is_callback", { ascending: false })
      .order("next_attempt_at", { ascending: true, nullsFirst: true })
      .limit(PER_RUN * 3);

    for (const r of (rows ?? []) as unknown as Row[]) {
      if (placed >= PER_RUN || placed >= slots) break;
      if (available < budget.reservePerCall) {
        notes.push("Today's calling budget is used up; the rest wait for tomorrow's share.");
        return { placed, notes };
      }
      const c = r.candidates;
      const key = phoneKey(c?.phone);
      if (!c || c.voice_opt_out_at) {
        await admin.from("voice_calls").update({ status: "opted_out", skip_reason: "Asked not to be called" }).eq("id", r.id);
        continue;
      }
      if (!key || c.phone_hold) {
        await admin.from("voice_calls").update({ status: "skipped", skip_reason: "No usable phone number" }).eq("id", r.id);
        continue;
      }
      if (r.attempts >= MAX_ATTEMPTS + (r.is_callback ? CALLBACK_EXTRA_TRIES : 0)) {
        await admin.from("voice_calls").update({ status: "no_answer", skip_reason: "No answer after the allowed tries" }).eq("id", r.id);
        continue;
      }
      // A recruiter who has already spoken to them makes the agent's call unnecessary (not when someone just asked for this call).
      const since = new Date(now.getTime() - 3 * 86_400_000).toISOString();
      const { data: human } = camp.kind === "manual" ? { data: [] } : await admin.from("call_logs").select("id").eq("candidate_id", r.candidate_id).eq("outcome", "spoke").neq("source", "voice_agent").gte("started_at", since).limit(1);
      if (camp.kind !== "manual" && (human ?? []).length) {
        await admin.from("voice_calls").update({ status: "skipped", skip_reason: "A recruiter already spoke to them" }).eq("id", r.id);
        if (r.callback_log_id) await admin.from("call_logs").update({ callback_done: true }).eq("id", r.callback_log_id);
        continue;
      }
      try {
        const webhookUrl = `${origin}/api/voice/webhook?p=${provider.name}&s=${encodeURIComponent(secret)}`;
        const res = await provider.placeCall({ callId: r.id, phone: `+91${key}`, plan: r.plan, webhookUrl, agent, variables: buildProfileVariables(r.plan, c, effective, camp.kind === "paid" ? "paid_profile" : "role_screening", { pitch, city: c.current_location }) });
        await admin.from("voice_calls").update({ status: "dialing", attempts: r.attempts + 1, last_attempt_at: now.toISOString(), next_attempt_at: null, provider_call_id: res.providerCallId }).eq("id", r.id);
        if (r.callback_log_id) await admin.from("call_logs").update({ callback_done: true }).eq("id", r.callback_log_id);
        available -= budget.reservePerCall;
        placed++;
      } catch (e) {
        notes.push(e instanceof Error ? e.message : "A call could not be placed.");
        // Do not hammer the vendor every few minutes if it is refusing.
        await admin.from("voice_calls").update({ next_attempt_at: new Date(now.getTime() + 30 * 60_000).toISOString() }).eq("id", r.id);
      }
    }
    await admin.from("voice_campaigns").update({ status: "running" }).eq("id", camp.id).eq("status", "approved");
  }
  return { placed, notes };
}

export { callCost };
