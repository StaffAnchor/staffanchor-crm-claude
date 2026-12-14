import type { SupabaseClient } from "@supabase/supabase-js";

// People who paid for a recruiter call. One rule for the People list, role pages, Calls desk and Reports: the call is
// done once someone actually spoke to them after they paid. A missed call, "call later" or a wrong number leaves it owed.
// A refunded payment is not shown.
export type PaidCall = { state: "waiting" | "overdue" | "called"; role: string; due: string | null };

type Row = { candidate_id: string; call_paid_at: string; call_due_at: string | null; mandates: { role_title: string | null } | { role_title: string | null }[] | null };

// When each of these people was last spoken to, from the call form (call_log) and the quick call sheet (call_logs).
export async function loadSpokenAt(supabase: SupabaseClient, candidateIds: string[]): Promise<(candidateId: string, since: string) => boolean> {
  const times = new Map<string, number>();
  if (candidateIds.length) {
    const [form, sheet] = await Promise.all([
      supabase.from("call_log").select("candidate_id, created_at").in("candidate_id", candidateIds).in("outcome", ["reached", "not_interested"]),
      supabase.from("call_logs").select("candidate_id, finished_at").in("candidate_id", candidateIds).eq("outcome", "spoke"),
    ]);
    const add = (id: string, at: string | null) => at && times.set(id, Math.max(times.get(id) ?? 0, Date.parse(at)));
    for (const r of (form.data ?? []) as { candidate_id: string; created_at: string }[]) add(r.candidate_id, r.created_at);
    for (const r of (sheet.data ?? []) as { candidate_id: string; finished_at: string | null }[]) add(r.candidate_id, r.finished_at);
  }
  return (id, since) => (times.get(id) ?? 0) >= Date.parse(since);
}

// Everyone still waiting for the call they paid for, the one due soonest first. These go to the top of the lists.
export async function loadOwedCallIds(supabase: SupabaseClient): Promise<string[]> {
  const { data } = await supabase.from("candidate_mandate_links").select("candidate_id, call_paid_at").not("call_paid_at", "is", null).is("call_refunded_at", null).order("call_due_at", { ascending: true }).limit(200);
  const rows = (data ?? []) as { candidate_id: string; call_paid_at: string }[];
  const spoken = await loadSpokenAt(supabase, rows.map((r) => r.candidate_id));
  return Array.from(new Set(rows.filter((r) => !spoken(r.candidate_id, r.call_paid_at)).map((r) => r.candidate_id)));
}

export const owedFirst = (ids: string[], owed: string[]) => {
  const inList = new Set(ids);
  const top = owed.filter((id) => inList.has(id));
  const isTop = new Set(top);
  return [...top, ...ids.filter((id) => !isTop.has(id))];
};

export async function loadPaidCalls(supabase: SupabaseClient, candidateIds: string[]): Promise<Record<string, PaidCall>> {
  const out: Record<string, PaidCall> = {};
  if (candidateIds.length === 0) return out;
  const { data } = await supabase
    .from("candidate_mandate_links")
    .select("candidate_id, call_paid_at, call_due_at, mandates(role_title)")
    .in("candidate_id", candidateIds)
    .not("call_paid_at", "is", null)
    .is("call_refunded_at", null)
    .order("call_paid_at", { ascending: true });
  const rows = (data ?? []) as unknown as Row[];
  if (rows.length === 0) return out;
  const spoken = await loadSpokenAt(supabase, rows.map((r) => r.candidate_id));
  const now = Date.now();
  for (const r of rows) {
    const called = spoken(r.candidate_id, r.call_paid_at);
    const state = called ? "called" : r.call_due_at && new Date(r.call_due_at).getTime() < now ? "overdue" : "waiting";
    // Rows run oldest first: an unanswered payment is never hidden behind one already handled.
    if (out[r.candidate_id] && out[r.candidate_id].state !== "called") continue;
    const m = Array.isArray(r.mandates) ? r.mandates[0] : r.mandates;
    out[r.candidate_id] = { state, role: m?.role_title ?? "a role", due: r.call_due_at };
  }
  return out;
}
