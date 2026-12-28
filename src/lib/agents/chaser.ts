import type { SupabaseClient } from "@supabase/supabase-js";
import type { ChaseKind } from "./labels";

// The Chaser finds people and clients that went quiet and says what to do next. It is worked out fresh each time the page
// opens, from the CRM's own records, so it is never out of date. It only points: a message goes out only when a person
// presses Send, through the same route the call sheet uses.

export type ChaseItem = {
  key: string;
  kind: ChaseKind;
  who: string;
  role: string | null;
  text: string;
  /** Days overdue or waiting, used to order the list. */
  days: number;
  href: string;
  /** For a missed call: the call the message follows up (only the person who made it can send). */
  callId?: string;
  mine?: boolean;
};

const DAY = 86_400_000;
const daysSince = (iso: string) => Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / DAY));

type Cand = { full_name: string | null } | null;
type Mand = { role_title: string | null; status: string | null } | null;

export async function chaserQueue(supabase: SupabaseClient, userId: string): Promise<{ items: ChaseItem[]; snoozed: number }> {
  const now = new Date();
  const [{ data: callbacks }, { data: missed }, { data: early }, { data: interviews }, { data: snoozes }, { data: voice }] = await Promise.all([
    supabase.from("call_logs").select("id, candidate_id, mandate_id, recruiter_id, callback_at, candidates(full_name), mandates(role_title, status)").eq("callback_done", false).not("callback_at", "is", null).lte("callback_at", now.toISOString()).order("callback_at", { ascending: true }).limit(60),
    supabase.from("call_logs").select("id, candidate_id, mandate_id, recruiter_id, started_at, outcome, candidates(full_name), mandates(role_title, status)").in("outcome", ["no_answer", "busy"]).gte("started_at", new Date(now.getTime() - 5 * DAY).toISOString()).order("started_at", { ascending: false }).limit(80),
    supabase.from("candidate_mandate_links").select("id, candidate_id, mandate_id, created_at, candidates(full_name), mandates!inner(role_title, status)").in("stage", ["sourced", "screened"]).eq("mandates.status", "open").eq("match_source", "auto_on_link").lte("created_at", new Date(now.getTime() - 2 * DAY).toISOString()).gte("created_at", new Date(now.getTime() - 21 * DAY).toISOString()).order("created_at", { ascending: true }).limit(80),
    supabase.from("candidate_mandate_links").select("id, mandate_id, confirmed_interview_at, candidates(full_name), mandates!inner(role_title, status)").eq("stage", "client_interview").eq("mandates.status", "open").is("client_decision_at", null).not("confirmed_interview_at", "is", null).lte("confirmed_interview_at", new Date(now.getTime() - 2 * DAY).toISOString()).order("confirmed_interview_at", { ascending: true }).limit(40),
    supabase.from("agent_snoozes").select("key, until").eq("user_id", userId).gt("until", now.toISOString()),
    supabase.from("voice_calls").select("id, candidate_id, mandate_id, applied_at, outcome, candidates(full_name), mandates(role_title, status)").not("applied_at", "is", null).in("outcome->verdict->>decision", ["call_now", "review"]).gte("applied_at", new Date(now.getTime() - 14 * DAY).toISOString()).order("applied_at", { ascending: false }).limit(60),
  ]);

  const items: ChaseItem[] = [];
  const open = (m: Mand) => !!m && m.status === "open";

  // People who were called with no answer and have a callback booked are covered by "callback due", not repeated here.
  const calledBack = new Set<string>();
  for (const c of (callbacks ?? []) as unknown as { id: string; candidate_id: string; mandate_id: string | null; recruiter_id: string | null; callback_at: string; candidates: Cand; mandates: Mand }[]) {
    calledBack.add(c.candidate_id);
    items.push({ key: `callback:${c.id}`, kind: "callback_due", who: c.candidates?.full_name ?? "Candidate", role: c.mandates?.role_title ?? null, text: `Callback was due ${new Date(c.callback_at).toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short" })}`, days: daysSince(c.callback_at), href: c.mandate_id ? `/mandates/${c.mandate_id}` : `/candidates/${c.candidate_id}`, mine: c.recruiter_id === userId });
  }

  const missedRows = ((missed ?? []) as unknown as { id: string; candidate_id: string; mandate_id: string | null; recruiter_id: string | null; started_at: string; candidates: Cand; mandates: Mand }[]).filter((c) => !calledBack.has(c.candidate_id));
  if (missedRows.length) {
    // Skip anyone already messaged since the call, or who has since been spoken to.
    const ids = Array.from(new Set(missedRows.map((m) => m.candidate_id)));
    const [{ data: sent }, { data: spoke }] = await Promise.all([
      supabase.from("whatsapp_messages").select("candidate_id, created_at").eq("direction", "outbound").in("candidate_id", ids).gte("created_at", new Date(now.getTime() - 5 * DAY).toISOString()),
      supabase.from("call_logs").select("candidate_id, started_at").eq("outcome", "spoke").in("candidate_id", ids).gte("started_at", new Date(now.getTime() - 5 * DAY).toISOString()),
    ]);
    const msgAt = new Map<string, string>();
    for (const s of (sent ?? []) as { candidate_id: string; created_at: string }[]) if (!msgAt.has(s.candidate_id) || s.created_at > msgAt.get(s.candidate_id)!) msgAt.set(s.candidate_id, s.created_at);
    const spokeAt = new Map<string, string>();
    for (const s of (spoke ?? []) as { candidate_id: string; started_at: string }[]) if (!spokeAt.has(s.candidate_id) || s.started_at > spokeAt.get(s.candidate_id)!) spokeAt.set(s.candidate_id, s.started_at);
    const seen = new Set<string>();
    for (const c of missedRows) {
      if (seen.has(c.candidate_id)) continue;
      seen.add(c.candidate_id);
      if ((msgAt.get(c.candidate_id) ?? "") > c.started_at || (spokeAt.get(c.candidate_id) ?? "") > c.started_at) continue;
      if (c.mandates && !open(c.mandates)) continue;
      items.push({ key: `missed:${c.id}`, kind: "missed_call", who: c.candidates?.full_name ?? "Candidate", role: c.mandates?.role_title ?? null, text: `No answer ${daysSince(c.started_at) === 0 ? "today" : `${daysSince(c.started_at)}d ago`}, nothing sent since`, days: daysSince(c.started_at), href: c.mandate_id ? `/mandates/${c.mandate_id}` : `/candidates/${c.candidate_id}`, callId: c.recruiter_id === userId ? c.id : undefined, mine: c.recruiter_id === userId });
    }
  }

  const earlyRows = (early ?? []) as unknown as { id: string; candidate_id: string; mandate_id: string; created_at: string; candidates: Cand; mandates: Mand }[];
  if (earlyRows.length) {
    const ids = Array.from(new Set(earlyRows.map((r) => r.candidate_id)));
    const { data: calls } = await supabase.from("call_logs").select("candidate_id").in("candidate_id", ids);
    const called = new Set(((calls ?? []) as { candidate_id: string }[]).map((c) => c.candidate_id));
    for (const r of earlyRows) {
      if (called.has(r.candidate_id)) continue;
      items.push({ key: `nocall:${r.id}`, kind: "no_call_yet", who: r.candidates?.full_name ?? "Candidate", role: r.mandates?.role_title ?? null, text: `Applied ${daysSince(r.created_at)} days ago, nobody has called`, days: daysSince(r.created_at), href: `/mandates/${r.mandate_id}?person=${r.id}` });
    }
  }

  for (const r of (interviews ?? []) as unknown as { id: string; mandate_id: string; confirmed_interview_at: string; candidates: Cand; mandates: Mand }[]) {
    items.push({ key: `client:${r.id}`, kind: "client_feedback", who: r.candidates?.full_name ?? "Candidate", role: r.mandates?.role_title ?? null, text: `Interview was ${daysSince(r.confirmed_interview_at)} days ago, no feedback from the client`, days: daysSince(r.confirmed_interview_at), href: `/mandates/${r.mandate_id}?person=${r.id}` });
  }

  // Results from the voice agent that need a human. Gone once anyone has spoken to the person since the call.
  const voiceRows = (voice ?? []) as unknown as { id: string; candidate_id: string; mandate_id: string; applied_at: string; outcome: { verdict?: { decision: string; headline: string; why: string[] } } | null; candidates: Cand; mandates: Mand }[];
  if (voiceRows.length) {
    const ids = Array.from(new Set(voiceRows.map((r) => r.candidate_id)));
    const { data: human } = await supabase.from("call_logs").select("candidate_id, started_at").eq("outcome", "spoke").neq("source", "voice_agent").in("candidate_id", ids).gte("started_at", new Date(now.getTime() - 14 * DAY).toISOString());
    const spokeAt = new Map<string, string>();
    for (const h of (human ?? []) as { candidate_id: string; started_at: string }[]) if (!spokeAt.has(h.candidate_id) || h.started_at > spokeAt.get(h.candidate_id)!) spokeAt.set(h.candidate_id, h.started_at);
    const seenV = new Set<string>();
    for (const r of voiceRows) {
      const v = r.outcome?.verdict;
      if (!v || seenV.has(`${r.candidate_id}:${r.mandate_id}`)) continue;
      seenV.add(`${r.candidate_id}:${r.mandate_id}`);
      if ((spokeAt.get(r.candidate_id) ?? "") > r.applied_at) continue;
      if (r.mandates && !open(r.mandates)) continue;
      items.push({ key: `voice:${r.id}`, kind: v.decision === "call_now" ? "voice_call_now" : "voice_review", who: r.candidates?.full_name ?? "Candidate", role: r.mandates?.role_title ?? null, text: [v.headline, ...v.why.slice(0, 3)].join(" · "), days: daysSince(r.applied_at), href: `/mandates/${r.mandate_id}` });
    }
  }

  const hidden = new Set(((snoozes ?? []) as { key: string }[]).map((s) => s.key));
  const shown = items.filter((i) => !hidden.has(i.key)).sort((a, b) => b.days - a.days);
  return { items: shown, snoozed: items.length - shown.length };
}
