import type { SupabaseClient } from "@supabase/supabase-js";

// Everyone the AI recruiter has called in an open role, sorted by what a person should do about them. It only reads: the
// verdict was made when each call was read, and a person who has since spoken to them drops out of the first two groups.

export type AiDecision = "call_now" | "review" | "callback" | "agent_retry" | "check_number" | "drop" | "never";
export type AiGroupKey = "call" | "review" | "wait" | "skip";
export type AiCallItem = { key: string; group: AiGroupKey; who: string; role: string | null; headline: string; why: string[]; days: number; href: string; snoozeKey: string };

const DAY = 86_400_000;
const GROUP_OF: Record<AiDecision, AiGroupKey> = { call_now: "call", review: "review", callback: "wait", agent_retry: "wait", check_number: "wait", drop: "skip", never: "skip" };
const daysSince = (iso: string) => Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / DAY));

type Row = {
  id: string;
  candidate_id: string;
  mandate_id: string;
  created_at: string;
  applied_at: string | null;
  outcome: { verdict?: { decision: AiDecision; headline: string; why: string[] } } | null;
  candidates: { full_name: string | null } | { full_name: string | null }[] | null;
  mandates: { role_title: string | null; status: string | null } | { role_title: string | null; status: string | null }[] | null;
};
const one = <T,>(v: T | T[] | null): T | null => (Array.isArray(v) ? v[0] ?? null : v);

export async function aiCallList(supabase: SupabaseClient, snoozed: Set<string>): Promise<{ items: AiCallItem[]; hidden: number }> {
  try {
    const { data } = await supabase
      .from("voice_calls")
      .select("id, candidate_id, mandate_id, created_at, applied_at, outcome, candidates(full_name), mandates!inner(role_title, status)")
      .eq("mandates.status", "open")
      .not("outcome", "is", null)
      .gte("created_at", new Date(Date.now() - 30 * DAY).toISOString())
      .order("created_at", { ascending: false })
      .limit(300);
    const latest: Row[] = [];
    const seen = new Set<string>();
    for (const r of (data ?? []) as unknown as Row[]) {
      const k = `${r.candidate_id}:${r.mandate_id}`;
      if (!r.outcome?.verdict || seen.has(k)) continue;
      seen.add(k);
      latest.push(r);
    }
    if (latest.length === 0) return { items: [], hidden: 0 };
    const candIds = Array.from(new Set(latest.map((r) => r.candidate_id)));
    const mandIds = Array.from(new Set(latest.map((r) => r.mandate_id)));
    const [{ data: links }, { data: human }] = await Promise.all([
      supabase.from("candidate_mandate_links").select("id, candidate_id, mandate_id").in("mandate_id", mandIds).in("candidate_id", candIds),
      supabase.from("call_logs").select("candidate_id, started_at").eq("outcome", "spoke").neq("source", "voice_agent").in("candidate_id", candIds).gte("started_at", new Date(Date.now() - 30 * DAY).toISOString()),
    ]);
    const linkOf = new Map(((links ?? []) as { id: string; candidate_id: string; mandate_id: string }[]).map((l) => [`${l.candidate_id}:${l.mandate_id}`, l.id]));
    const spokeAt = new Map<string, string>();
    for (const h of (human ?? []) as { candidate_id: string; started_at: string }[]) if (!spokeAt.has(h.candidate_id) || h.started_at > spokeAt.get(h.candidate_id)!) spokeAt.set(h.candidate_id, h.started_at);

    const items: AiCallItem[] = [];
    let hidden = 0;
    for (const r of latest) {
      const v = r.outcome!.verdict!;
      const group = GROUP_OF[v.decision];
      if (!group) continue;
      // A person has already talked to them since the AI call: no need to say "call now".
      if ((group === "call" || group === "review") && (spokeAt.get(r.candidate_id) ?? "") > (r.applied_at ?? r.created_at)) continue;
      const snoozeKey = `voice:${r.id}`;
      if (snoozed.has(snoozeKey)) {
        hidden++;
        continue;
      }
      const lid = linkOf.get(`${r.candidate_id}:${r.mandate_id}`);
      items.push({ key: r.id, group, who: one(r.candidates)?.full_name ?? "Candidate", role: one(r.mandates)?.role_title ?? null, headline: v.headline, why: (v.why ?? []).slice(0, 3), days: daysSince(r.applied_at ?? r.created_at), href: lid ? `/mandates/${r.mandate_id}?person=${lid}` : `/mandates/${r.mandate_id}`, snoozeKey });
    }
    return { items, hidden };
  } catch (e) {
    console.error("AI call list failed", e);
    return { items: [], hidden: 0 };
  }
}
