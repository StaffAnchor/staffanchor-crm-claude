import type { SupabaseClient } from "@supabase/supabase-js";

// "I'll reach out" claims, so two recruiters do not contact the same person. A claim belongs to one person on one role,
// but is shown wherever the person appears. Nothing here is stored beyond the claim itself: whether a claim still stands
// is worked out when it is read, from what the claimer has done since.
export const CLAIM_DAYS = 3;
export const MAX_FAILED_TRIES = 3;

export type ClaimInfo = {
  // Claims that still stand (any role). "mine" is for the signed-in recruiter.
  claims: { mandateId: string; byId: string; byName: string; since: string; expiresAt: string; mine: boolean }[];
  // The most recent contact by any recruiter, from WhatsApp sent in the CRM, emails and logged calls.
  lastTouch: { byId: string; byName: string; at: string; channel: string; kind: string } | null;
  touchedByMe: boolean;
  touchedByOthers: boolean;
  touchedByAnyone: boolean;
  // Called several times with no answer, or a wrong number.
  unreachable: { tries: number; wrongNumber: boolean; last: string } | null;
};

const EMPTY: ClaimInfo = { claims: [], lastTouch: null, touchedByMe: false, touchedByOthers: false, touchedByAnyone: false, unreachable: null };
export const emptyClaimInfo = (): ClaimInfo => ({ ...EMPTY, claims: [] });

type Touch = { candidate_id: string; sent_by: string; at: string; channel: string; kind: string };
type ClaimRow = { candidate_id: string; mandate_id: string; claimed_by: string; claimed_at: string };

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
  const now = Date.now();
  const byCand = new Map<string, Touch[]>();
  for (const t of touches) byCand.set(t.candidate_id, [...(byCand.get(t.candidate_id) ?? []), t]);
  for (const id of ids) out[id] = emptyClaimInfo();

  for (const [cid, list] of byCand) {
    const info = out[cid];
    list.sort((a, b) => (a.at < b.at ? 1 : -1));
    const last = list[0];
    info.touchedByAnyone = true;
    info.touchedByMe = !!userId && list.some((t) => t.sent_by === userId);
    info.touchedByOthers = list.some((t) => t.sent_by !== userId);
    info.lastTouch = { byId: last.sent_by, byName: nameOf(last.sent_by), at: last.at, channel: last.channel, kind: last.kind };
    // Unreachable: no-answer calls since the last time anyone got through, or a wrong number.
    const calls = list.filter((t) => t.channel === "call");
    const lastReached = calls.find((t) => t.kind === "reached");
    const since = lastReached ? lastReached.at : "";
    const misses = calls.filter((t) => t.kind === "no_answer" && t.at > since);
    const wrong = calls.find((t) => t.kind === "wrong_number" && t.at > since);
    if (wrong) info.unreachable = { tries: misses.length, wrongNumber: true, last: wrong.at };
    else if (misses.length >= MAX_FAILED_TRIES) info.unreachable = { tries: misses.length, wrongNumber: false, last: misses[0].at };
  }

  for (const c of claims) {
    const info = out[c.candidate_id];
    if (!info) continue;
    const mine = (byCand.get(c.candidate_id) ?? []).filter((t) => t.sent_by === c.claimed_by && t.at >= c.claimed_at);
    const lastActive = mine.reduce((m, t) => (t.at > m ? t.at : m), c.claimed_at);
    const expiresAt = new Date(new Date(lastActive).getTime() + CLAIM_DAYS * 86_400_000).toISOString();
    const missed = mine.filter((t) => t.channel === "call" && t.kind === "no_answer").length;
    const wrong = mine.some((t) => t.channel === "call" && t.kind === "wrong_number");
    if (Date.parse(expiresAt) <= now || missed >= MAX_FAILED_TRIES || wrong) continue; // lapsed: no longer shown as taken
    info.claims.push({ mandateId: c.mandate_id, byId: c.claimed_by, byName: nameOf(c.claimed_by), since: c.claimed_at, expiresAt, mine: c.claimed_by === userId });
  }
  return out;
}
