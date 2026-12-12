import type { SupabaseClient } from "@supabase/supabase-js";
import { claimState, roleIsLive, MAX_FAILED_TRIES } from "./claim-rules";

export { CLAIM_DAYS, MAX_FAILED_TRIES } from "./claim-rules";

// "I'll reach out" claims, so two recruiters do not contact the same person. A claim belongs to one person on one role,
// but is shown wherever the person appears. Nothing here is stored beyond the claim itself: whether a claim still stands
// is worked out when it is read, from what the claimer has done since and whether the person is still in play on the role.
export type Claim = { mandateId: string; role: string; byId: string; byName: string; since: string; expiresAt: string; mine: boolean };

export type ClaimInfo = {
  // Claims that still stand (any role). "mine" is for the signed-in recruiter.
  claims: Claim[];
  // The most recent contact by any recruiter, from WhatsApp sent in the CRM, emails and logged calls.
  lastTouch: { byId: string; byName: string; at: string; channel: string; kind: string } | null;
  touchedByMe: boolean;
  touchedByOthers: boolean;
  touchedByAnyone: boolean;
  // Called several times with no answer, or a wrong number.
  unreachable: { tries: number; wrongNumber: boolean; last: string } | null;
};

export const emptyClaimInfo = (): ClaimInfo => ({ claims: [], lastTouch: null, touchedByMe: false, touchedByOthers: false, touchedByAnyone: false, unreachable: null });

type Touch = { candidate_id: string; sent_by: string; at: string; channel: string; kind: string };
type ClaimRow = { candidate_id: string; mandate_id: string; claimed_by: string; claimed_at: string };
type LinkRow = { candidate_id: string; mandate_id: string; stage: string; mandates: { role_title: string; client_name: string; status: string } | null };

export async function loadClaimInfo(supabase: SupabaseClient, candidateIds: string[], userId: string | null | undefined, nameOf: (id: string) => string): Promise<Record<string, ClaimInfo>> {
  const out: Record<string, ClaimInfo> = {};
  const ids = Array.from(new Set(candidateIds));
  if (!ids.length) return out;
  const touches: Touch[] = [];
  const claims: ClaimRow[] = [];
  // 200 at a time keeps each request small.
  for (let i = 0; i < ids.length; i += 200) {
    const slice = ids.slice(i, i + 200);
    const [t, c] = await Promise.all([
      supabase.rpc("recruiter_touches", { p_ids: slice }),
      supabase.from("candidate_claims").select("candidate_id, mandate_id, claimed_by, claimed_at").in("candidate_id", slice).is("released_at", null),
    ]);
    touches.push(...((t.data ?? []) as Touch[]));
    claims.push(...((c.data ?? []) as ClaimRow[]));
  }

  // The role behind each claim: its name, and whether the person is still in play on it.
  const links = new Map<string, LinkRow>();
  const claimed = Array.from(new Set(claims.map((c) => c.candidate_id)));
  for (let i = 0; i < claimed.length; i += 200) {
    const { data } = await supabase.from("candidate_mandate_links").select("candidate_id, mandate_id, stage, mandates(role_title, client_name, status)").in("candidate_id", claimed.slice(i, i + 200));
    for (const l of (data ?? []) as unknown as LinkRow[]) links.set(`${l.candidate_id}:${l.mandate_id}`, l);
  }

  const now = Date.now();
  const byCand = new Map<string, Touch[]>();
  for (const t of touches) byCand.set(t.candidate_id, [...(byCand.get(t.candidate_id) ?? []), t]);
  for (const id of ids) out[id] = emptyClaimInfo();

  for (const [cid, list] of byCand) {
    const info = out[cid];
    if (!info) continue;
    list.sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
    const last = list[0];
    info.touchedByAnyone = true;
    info.touchedByMe = !!userId && list.some((t) => t.sent_by === userId);
    info.touchedByOthers = list.some((t) => t.sent_by !== userId);
    info.lastTouch = { byId: last.sent_by, byName: nameOf(last.sent_by), at: last.at, channel: last.channel, kind: last.kind };
    // Unreachable: no-answer calls since the last time anyone got through, or a wrong number.
    const calls = list.filter((t) => t.channel === "call");
    const lastReached = calls.find((t) => t.kind === "reached");
    const since = lastReached ? Date.parse(lastReached.at) : 0;
    const misses = calls.filter((t) => t.kind === "no_answer" && Date.parse(t.at) > since);
    const wrong = calls.find((t) => t.kind === "wrong_number" && Date.parse(t.at) > since);
    if (wrong) info.unreachable = { tries: misses.length, wrongNumber: true, last: wrong.at };
    else if (misses.length >= MAX_FAILED_TRIES) info.unreachable = { tries: misses.length, wrongNumber: false, last: misses[0].at };
  }

  for (const c of claims) {
    const info = out[c.candidate_id];
    const link = links.get(`${c.candidate_id}:${c.mandate_id}`);
    if (!info || !link || !roleIsLive(link.mandates?.status, link.stage)) continue;
    const state = claimState(c, byCand.get(c.candidate_id) ?? [], now);
    if (!state.stands) continue; // lapsed: no longer shown as taken
    info.claims.push({ mandateId: c.mandate_id, role: `${link.mandates!.role_title} (${link.mandates!.client_name})`, byId: c.claimed_by, byName: nameOf(c.claimed_by), since: c.claimed_at, expiresAt: state.expiresAt, mine: c.claimed_by === userId });
  }
  return out;
}

export async function staffNames(supabase: SupabaseClient): Promise<(id: string) => string> {
  const { data } = await supabase.from("profiles").select("id, full_name, email");
  const names = new Map(((data ?? []) as { id: string; full_name: string | null; email: string }[]).map((p) => [p.id, p.full_name || p.email]));
  return (id) => names.get(id) ?? "A teammate";
}

// Everyone the signed-in recruiter is still down to reach out to, the ones lapsing soonest first.
export async function myClaims(supabase: SupabaseClient, userId: string | null | undefined): Promise<{ id: string; expiresAt: string }[]> {
  if (!userId) return [];
  const { data } = await supabase.from("candidate_claims").select("candidate_id").eq("claimed_by", userId).is("released_at", null).limit(1000);
  const ids = Array.from(new Set(((data ?? []) as { candidate_id: string }[]).map((r) => r.candidate_id)));
  if (!ids.length) return [];
  const info = await loadClaimInfo(supabase, ids, userId, () => "");
  return ids
    .flatMap((id) => {
      const mine = (info[id]?.claims ?? []).filter((c) => c.mine).map((c) => c.expiresAt);
      return mine.length ? [{ id, expiresAt: mine.sort()[0] }] : [];
    })
    .sort((a, b) => (a.expiresAt < b.expiresAt ? -1 : 1));
}

export async function myClaimedIds(supabase: SupabaseClient, userId: string | null | undefined): Promise<string[]> {
  return (await myClaims(supabase, userId)).map((c) => c.id);
}
